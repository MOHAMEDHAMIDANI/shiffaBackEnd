import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunityRequestEntity } from './entity/community-request.entity';
import { CommunityResponseEntity } from './entity/community-response.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  blood_type,
  community_request_category,
  community_request_status,
  community_request_urgency,
  notification_category,
  NotificationChannel,
  notification_priority,
} from 'src/common/enum/all.enum';
import {
  getWilayaByCode,
  getWilayaByName,
  findClosestWilaya,
} from 'src/common/wilayas';
import { NotificationEvent } from 'src/notification/events/notification-events';

@Injectable()
export class CommunityRequestService {
  constructor(
    @InjectRepository(CommunityRequestEntity)
    private readonly requestRepo: Repository<CommunityRequestEntity>,
    @InjectRepository(CommunityResponseEntity)
    private readonly responseRepo: Repository<CommunityResponseEntity>,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async createRequest(userId: string, data: any) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    // Auto-resolve wilaya from coordinates; silently override mismatches
    let resolvedWilaya: string | null = data.wilaya ?? null;
    if (data.latitude != null && data.longitude != null) {
      const closest = findClosestWilaya(
        Number(data.latitude),
        Number(data.longitude),
      );
      if (closest) {
        resolvedWilaya = closest.code;
      }
    }

    const request = this.requestRepo.create({
      requester_id: userId,
      category: data.category,
      urgency: data.urgency || community_request_urgency.NORMAL,
      title: data.title,
      description: data.description,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      locationLabel: data.locationLabel ?? null,
      wilaya: resolvedWilaya,
      metadata: data.metadata,
      peopleNeeded: data.peopleNeeded,
    });

    // Handle Controlled Substances
    const isControlled = this.checkRequiresModeration(
      data.category,
      data.metadata,
    );
    if (isControlled) {
      throw new ForbiddenException(
        'Les substances contrôlées (ex: morphine) ne sont pas autorisées sur la plateforme.',
      );
    }

    // Set Expiration
    request.expiresAt = this.calculateExpiration(
      request.category,
      request.urgency,
    );

    const savedRequest = await this.requestRepo.save(request);

    // Unified broadcast: location-based first, wilaya fallback — all categories
    this.broadcastByLocationThenWilaya(savedRequest).catch((err) =>
      console.error('Broadcast error:', err),
    );

    return savedRequest;
  }

  async searchRequests(query: any) {
    const {
      category,
      urgency,
      lat,
      lng,
      radius,
      wilaya,
      limit = 20,
      offset = 0,
    } = query;

    const qb = this.requestRepo
      .createQueryBuilder('req')
      .where('req.status = :status', {
        status: community_request_status.ACTIVE,
      })
      .andWhere('req.expiresAt > NOW()');

    if (category) {
      qb.andWhere('req.category = :category', { category });
    }
    if (urgency) {
      qb.andWhere('req.urgency = :urgency', { urgency });
    }
    if (wilaya) {
      qb.andWhere('req.wilaya = :wilaya', { wilaya });
    }

    if (lat && lng) {
      const parsedLat = parseFloat(lat);
      const parsedLng = parseFloat(lng);
      const r = radius ? parseFloat(radius) : 50; // Default 50km
      const distanceExpr = `( 6371 * acos( cos( radians(:lat) ) * cos( radians( req.latitude ) ) * cos( radians( req.longitude ) - radians(:lng) ) + sin( radians(:lat) ) * sin( radians( req.latitude ) ) ) )`;

      // Haversine formula
      qb.addSelect(distanceExpr, 'distance')
        .andWhere(`${distanceExpr} < :radius`, {
          lat: parsedLat,
          lng: parsedLng,
          radius: r,
        })
        .orderBy('distance', 'ASC');
    } else {
      qb.orderBy('req.createdAt', 'DESC');
    }

    qb.limit(limit).offset(offset);

    const [items, total] = await qb.getManyAndCount();

    return { data: items, total };
  }

  async getMyRequests(userId: string) {
    return this.requestRepo.find({
      where: { requester_id: userId },
      order: { createdAt: 'DESC' },
    });
  }

  async getRequestDetails(id: string) {
    const request = await this.requestRepo.findOne({
      where: { id },
      relations: ['requester'],
    });
    if (!request) throw new NotFoundException('Request not found');

    // Remove sensitive requester info if public
    const publicRequester = {
      id: request.requester.id,
      firstName: request.requester.firstName,
      lastName: request.requester.lastName,
      profileImageUrl: request.requester.profileImageUrl,
    };

    return { ...request, requester: publicRequester };
  }

  async updateStatus(userId: string, id: string, status: string) {
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.requester_id !== userId) throw new ForbiddenException();

    request.status = status as community_request_status;
    return this.requestRepo.save(request);
  }

  async respondToRequest(userId: string, id: string, data: any) {
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== community_request_status.ACTIVE) {
      throw new ForbiddenException('Request is no longer active');
    }

    const response = this.responseRepo.create({
      request_id: id,
      responder_id: userId,
      message: data.message,
      contactPhone: data.contactPhone,
    });

    await this.responseRepo.save(response);

    // Update count
    await this.requestRepo.increment({ id }, 'responseCount', 1);

    // Notify Requester
    const responder = await this.userRepo.findOne({ where: { id: userId } });
    const responderName = responder
      ? `${responder.firstName} ${responder.lastName}`.trim()
      : 'Someone';
    this.eventEmitter.emit('notification.dispatch', {
      type: 'community.request.response',
      category: notification_category.COMMUNITY_REQUEST_RESPONSE,
      recipientIds: [request.requester_id],
      title: `Nouvelle réponse: ${request.title}`,
      message: `${responderName} a répondu à votre demande.`,
      data: {
        requestId: request.id,
        responderName,
        requestTitle: request.title,
      },
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
    } as NotificationEvent);

    return response;
  }

  async getRequestResponses(userId: string, id: string) {
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.requester_id !== userId) throw new ForbiddenException();

    return this.responseRepo.find({
      where: { request_id: id },
      relations: ['responder'],
      order: { createdAt: 'DESC' },
    });
  }

  private checkRequiresModeration(category: string, metadata: any): boolean {
    if (
      category === 'MEDICINE_GIVEAWAY' ||
      category === 'RARE_MEDICINE_SEARCH'
    ) {
      // Simulate checking against a list of controlled substances
      const medName = metadata?.medicineName?.toLowerCase() || '';
      const controlled = ['morphine', 'tramadol', 'clonazepam', 'pregabalin'];
      return controlled.some((c) => medName.includes(c));
    }
    return false;
  }

  private calculateExpiration(category: string, urgency: string): Date {
    const date = new Date();
    if (urgency === community_request_urgency.CRITICAL) {
      date.setDate(date.getDate() + 3); // 3 days for critical
    } else if (urgency === community_request_urgency.HIGH) {
      date.setDate(date.getDate() + 7); // 7 days for high
    } else {
      date.setDate(date.getDate() + 14); // 14 days default
    }
    return date;
  }

  private resolveRequestBloodType(
    request: CommunityRequestEntity,
  ): string | null {
    const bloodType =
      request.metadata?.bloodType || request.metadata?.blood_type;
    if (!bloodType || typeof bloodType !== 'string') return null;

    const normalized = bloodType.trim().toUpperCase();
    return Object.values(blood_type).includes(normalized as blood_type)
      ? normalized
      : null;
  }

  /**
   * Unified broadcast: location-based first, wilaya fallback.
   * Applies to ALL categories. Blood donation gets blood-type-specific messaging.
   * Users are notified only once — either by location or by wilaya, never both.
   */
  private async broadcastByLocationThenWilaya(request: CommunityRequestEntity) {
    const isBloodDonation =
      request.category === community_request_category.BLOOD_DONATION;
    const bloodType = isBloodDonation
      ? this.resolveRequestBloodType(request)
      : null;

    // Determine radius, priority, and channels based on urgency
    let radius = 10;
    let priority = notification_priority.NORMAL;
    let channels: NotificationChannel[] = [NotificationChannel.IN_APP];

    if (request.urgency === community_request_urgency.HIGH) {
      radius = 25;
      priority = notification_priority.HIGH;
    } else if (request.urgency === community_request_urgency.CRITICAL) {
      radius = 50;
      priority = notification_priority.URGENT;
      channels = [NotificationChannel.IN_APP, NotificationChannel.SMS];
    }

    // Build notification content
    const title = isBloodDonation
      ? `Besoin de sang: ${request.title}`
      : `Appel à l'aide: ${request.title}`;
    const fallbackMessage = isBloodDonation
      ? 'Besoin de sang dans votre région.'
      : 'Besoin urgent dans votre région.';
    const message = request.description
      ? request.description.substring(0, 100)
      : fallbackMessage;
    const notifData: Record<string, any> = {
      requestId: request.id,
      requestTitle: request.title,
      requestDescription: message,
      category: request.category,
    };
    if (bloodType) notifData.bloodType = bloodType;

    // ── STEP 1: Try location-based notification ──
    if (request.latitude != null && request.longitude != null) {
      const distanceExpr = `( 6371 * acos( cos( radians(:lat) ) * cos( radians( p.latitude ) ) * cos( radians( p.longitude ) - radians(:lng) ) + sin( radians(:lat) ) * sin( radians( p.latitude ) ) ) )`;

      const nearbyPatients = await this.patientRepo
        .createQueryBuilder('p')
        .innerJoin('p.user', 'user')
        .select('user.id', 'userId')
        .where('user.isActive = :isActive', { isActive: true })
        .andWhere('user.id != :requesterId', {
          requesterId: request.requester_id,
        })
        .andWhere('p.latitude IS NOT NULL AND p.longitude IS NOT NULL')
        .addSelect(distanceExpr, 'distance')
        .andWhere(`${distanceExpr} < :radius`, {
          lat: request.latitude,
          lng: request.longitude,
          radius,
        })
        .getRawMany<{ userId: string }>();

      const recipientIds = nearbyPatients.map((r) => r.userId).filter(Boolean);

      if (recipientIds.length > 0) {
        this.eventEmitter.emit('notification.dispatch', {
          type: 'community.request.nearby',
          category: notification_category.COMMUNITY_REQUEST_NEARBY,
          recipientIds,
          title,
          message,
          data: notifData,
          channels,
          priority,
        } as NotificationEvent);
        return; // Notified by location — done, no wilaya fallback needed
      }
    }

    // ── STEP 2: Wilaya fallback (no nearby recipients or no coordinates) ──
    if (!request.wilaya) return; // No wilaya either — nothing to notify

    // Normalize wilaya to canonical code/name
    let wilayaCode: string | undefined;
    let wilayaName: string | undefined;
    const byCode = getWilayaByCode(request.wilaya);
    if (byCode) {
      wilayaCode = byCode.code;
      wilayaName = byCode.name;
    } else {
      const byName = getWilayaByName(request.wilaya);
      if (byName) {
        wilayaCode = byName.code;
        wilayaName = byName.name;
      } else {
        wilayaName = String(request.wilaya);
      }
    }

    // Find patients in the same wilaya
    const wilayaRecipients = await this.patientRepo
      .createQueryBuilder('p')
      .innerJoin('p.user', 'user')
      .leftJoin('p.branch', 'br')
      .select('user.id', 'userId')
      .where(
        '(' +
          (wilayaCode
            ? 'p.wilaya = :wilayaCode OR br.wilaya = :wilayaCode'
            : '1=0') +
          (wilayaName
            ? ' OR br.wilaya ILIKE :wilayaName OR p.wilaya ILIKE :wilayaName'
            : '') +
          ')',
        {
          ...(wilayaCode ? { wilayaCode } : {}),
          ...(wilayaName ? { wilayaName: `%${wilayaName}%` } : {}),
        },
      )
      .andWhere('user.isActive = :isActive', { isActive: true })
      .andWhere('user.id != :requesterId', {
        requesterId: request.requester_id,
      })
      .getRawMany<{ userId: string }>();

    const recipientIds = wilayaRecipients.map((r) => r.userId).filter(Boolean);

    if (recipientIds.length > 0) {
      const wilayaFallbackMessage = isBloodDonation
        ? 'Besoin de sang dans votre wilaya.'
        : "Besoin d'aide dans votre wilaya.";

      this.eventEmitter.emit('notification.dispatch', {
        type: 'community.request.nearby',
        category: notification_category.COMMUNITY_REQUEST_NEARBY,
        recipientIds,
        title,
        message: request.description
          ? request.description.substring(0, 100)
          : wilayaFallbackMessage,
        data: notifData,
        channels,
        priority,
      } as NotificationEvent);
    }
  }
}
