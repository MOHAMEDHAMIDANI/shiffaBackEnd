import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunityRequestEntity } from './entity/community-request.entity';
import { CommunityResponseEntity } from './entity/community-response.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  community_request_status,
  community_request_urgency,
  notification_category,
  NotificationChannel,
  notification_priority,
} from 'src/common/enum/all.enum';
import { NotificationEvent } from 'src/notification/events/notification-events';

@Injectable()
export class CommunityRequestService {
  constructor(
    @InjectRepository(CommunityRequestEntity)
    private readonly requestRepo: Repository<CommunityRequestEntity>,
    @InjectRepository(CommunityResponseEntity)
    private readonly responseRepo: Repository<CommunityResponseEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async createRequest(userId: string, data: any) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const request = this.requestRepo.create({
      requester_id: userId,
      category: data.category,
      urgency: data.urgency || community_request_urgency.NORMAL,
      title: data.title,
      description: data.description,
      latitude: data.latitude || user.latitude,
      longitude: data.longitude || user.longitude,
      locationLabel: data.locationLabel,
      wilaya: data.wilaya,
      metadata: data.metadata,
      peopleNeeded: data.peopleNeeded,
    });

    // Handle Controlled Substances
    const isControlled = this.checkRequiresModeration(data.category, data.metadata);
    if (isControlled) {
      throw new ForbiddenException('Les substances contrôlées (ex: morphine) ne sont pas autorisées sur la plateforme.');
    }

    // Set Expiration
    request.expiresAt = this.calculateExpiration(request.category, request.urgency);

    const savedRequest = await this.requestRepo.save(request);

    // Broadcast to nearby users asynchronously
    this.broadcastNearby(savedRequest).catch((err) =>
      console.error('Broadcast error:', err),
    );

    return savedRequest;
  }

  async searchRequests(query: any) {
    const { category, urgency, lat, lng, radius, wilaya, limit = 20, offset = 0 } = query;

    const qb = this.requestRepo
      .createQueryBuilder('req')
      .where('req.status = :status', { status: community_request_status.ACTIVE })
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

      // Haversine formula
      qb.addSelect(
        `( 6371 * acos( cos( radians(${parsedLat}) ) * cos( radians( req.latitude ) ) * cos( radians( req.longitude ) - radians(${parsedLng}) ) + sin( radians(${parsedLat}) ) * sin( radians( req.latitude ) ) ) )`,
        'distance',
      )
        .having(`( 6371 * acos( cos( radians(${parsedLat}) ) * cos( radians( req.latitude ) ) * cos( radians( req.longitude ) - radians(${parsedLng}) ) + sin( radians(${parsedLat}) ) * sin( radians( req.latitude ) ) ) ) < :radius`, { radius: r })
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
    this.eventEmitter.emit(
      'notification.dispatch',
      {
        type: 'community.request.response',
        category: notification_category.COMMUNITY_REQUEST_RESPONSE,
        recipientIds: [request.requester_id],
        title: `Nouvelle réponse: ${request.title}`,
        message: `${responder?.firstName || 'Quelqu\'un'} a répondu à votre demande.`,
        data: { requestId: request.id },
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      } as NotificationEvent
    );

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
    if (category === 'MEDICINE_GIVEAWAY' || category === 'RARE_MEDICINE_SEARCH') {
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

  private async broadcastNearby(request: CommunityRequestEntity) {
    if (!request.latitude || !request.longitude) return;

    let radius = 10; // Normal
    let priority = notification_priority.NORMAL;
    let channels = [NotificationChannel.IN_APP];

    if (request.urgency === community_request_urgency.HIGH) {
      radius = 25;
      priority = notification_priority.HIGH;
    } else if (request.urgency === community_request_urgency.CRITICAL) {
      radius = 50;
      priority = notification_priority.URGENT;
      channels = [NotificationChannel.IN_APP, NotificationChannel.SMS];
    }

    // Find nearby active users
    const nearbyUsers = await this.userRepo
      .createQueryBuilder('u')
      .where('u.isActive = :isActive', { isActive: true })
      .andWhere('u.id != :requesterId', { requesterId: request.requester_id })
      .andWhere('u.latitude IS NOT NULL AND u.longitude IS NOT NULL')
      .addSelect(
        `( 6371 * acos( cos( radians(${request.latitude}) ) * cos( radians( u.latitude ) ) * cos( radians( u.longitude ) - radians(${request.longitude}) ) + sin( radians(${request.latitude}) ) * sin( radians( u.latitude ) ) ) )`,
        'distance',
      )
      .having(`( 6371 * acos( cos( radians(${request.latitude}) ) * cos( radians( u.latitude ) ) * cos( radians( u.longitude ) - radians(${request.longitude}) ) + sin( radians(${request.latitude}) ) * sin( radians( u.latitude ) ) ) ) < :radius`, { radius })
      .getMany();

    const recipientIds = nearbyUsers.map((u) => u.id);

    if (recipientIds.length > 0) {
      this.eventEmitter.emit(
        'notification.dispatch',
        {
          type: 'community.request.nearby',
          category: notification_category.COMMUNITY_REQUEST_NEARBY,
          recipientIds,
          title: `Appel à l'aide: ${request.title}`,
          message: request.description ? request.description.substring(0, 100) : 'Besoin urgent dans votre région.',
          data: { requestId: request.id },
          channels,
          priority,
        } as NotificationEvent
      );
    }
  }
}
