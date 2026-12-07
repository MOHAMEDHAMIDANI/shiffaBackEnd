import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, MoreThan, Not } from 'typeorm';
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import { compatibleDonors, normalizeBloodType } from './blood-compatibility';
import { CommunityRequestEntity } from './entity/community-request.entity';
import { CommunityResponseEntity } from './entity/community-response.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import {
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
import { StorageService } from 'src/storage/storage.service';
import { ALLOWED_CATEGORIES } from './dto/create-community-request.dto';
import { RespondCommunityRequestDto } from './dto/respond-community-request.dto';
import { shrinkUpload } from 'src/common/image/shrink-image';

/** Recipients per dispatched event (the listener handles each one in turn). */
const BLOOD_DONOR_BATCH_SIZE = 50;
/** One request reaches at most this many people in-app … */
const MAX_IN_APP_RECIPIENTS = 2000;
/** … and at most this many by email (nearest donors first). */
const MAX_EMAIL_RECIPIENTS = 300;
/** A donor gets at most this many blood-request emails a day (in-app has no cap). */
const MAX_BLOOD_EMAILS_PER_DONOR_PER_DAY = 3;
/** What one account may post. */
const LIMITS = {
  bloodPerDay: 2,
  bloodActive: 3,
  otherPerDay: 5,
};

@Injectable()
export class CommunityRequestService {
  private readonly logger = new Logger(CommunityRequestService.name);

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
    private readonly storageService: StorageService,
    private readonly cache: MemoryCacheService,
  ) {}

  /** Stops one account from flooding the area (each blood request emails many donors). */
  private async assertWithinLimits(userId: string, category: string) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const tooMany = (message: string) =>
      new HttpException({ code: 'COMMUNITY_REQUEST_LIMIT', message }, HttpStatus.TOO_MANY_REQUESTS);
    if (category === community_request_category.BLOOD_DONATION) {
      const lastDay = await this.requestRepo.count({
        where: { requester_id: userId, category: community_request_category.BLOOD_DONATION as any, createdAt: MoreThan(since) },
      });
      if (lastDay >= LIMITS.bloodPerDay) {
        throw tooMany(`You can post at most ${LIMITS.bloodPerDay} blood requests per 24 hours`);
      }
      const active = await this.requestRepo.count({
        where: { requester_id: userId, category: community_request_category.BLOOD_DONATION as any, status: community_request_status.ACTIVE },
      });
      if (active >= LIMITS.bloodActive) {
        throw tooMany(`You already have ${LIMITS.bloodActive} active blood requests: close one first`);
      }
      return;
    }
    const lastDay = await this.requestRepo.count({
      where: {
        requester_id: userId,
        category: Not(community_request_category.BLOOD_DONATION) as any,
        createdAt: MoreThan(since),
      },
    });
    if (lastDay >= LIMITS.otherPerDay) {
      throw tooMany(`You can post at most ${LIMITS.otherPerDay} requests per 24 hours`);
    }
  }

  /**
   * Periodic cron handler triggered by pg-boss via CentralCronWorker
   * Marks expired requests as EXPIRED and deletes their uploaded photos.
   */
  @OnEvent('cron.community-request.expiry')
  async handleExpiryCron(): Promise<void> {
    this.logger.log('Running periodic community request expiry check...');
    try {
      const expiredRequests = await this.requestRepo.find({
        where: {
          status: community_request_status.ACTIVE,
          expiresAt: LessThan(new Date()),
        },
      });

      for (const req of expiredRequests) {
        req.status = community_request_status.EXPIRED;
        if (req.photos && req.photos.length > 0) {
          await this.deleteRequestPhotos(req.photos);
          req.photos = [];
        }
        await this.requestRepo.save(req);
      }
      if (expiredRequests.length > 0) {
        this.logger.log(
          `Expired ${expiredRequests.length} community requests.`,
        );
      }
    } catch (err: any) {
      this.logger.error(
        `Error in community request expiry cron: ${err.message}`,
      );
    }
  }

  async createRequest(
    userId: string,
    data: any,
    files?: Express.Multer.File[],
  ) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    // Reject blocked categories explicitly
    if (!ALLOWED_CATEGORIES.includes(data.category)) {
      throw new BadRequestException(
        `Category '${data.category}' is not allowed. Allowed categories: ${ALLOWED_CATEGORIES.join(', ')}`,
      );
    }

    await this.assertWithinLimits(userId, data.category);

    // Photo validation
    const uploadedFiles = files || [];
    if (
      data.category === community_request_category.BLOOD_DONATION &&
      (uploadedFiles.length > 0 || (data.photos && data.photos.length > 0))
    ) {
      throw new BadRequestException(
        'Photos are not allowed for blood donation requests',
      );
    }

    if (uploadedFiles.length > 4) {
      throw new BadRequestException('A maximum of 4 photos is allowed');
    }

    // Controlled substances check BEFORE entity creation
    const isControlled = this.checkRequiresModeration(
      data.category,
      data.title,
      data.description,
      data.metadata,
    );
    if (isControlled) {
      throw new ForbiddenException(
        'Les substances contrôlées (ex: morphine) ne sont pas autorisées sur la plateforme.',
      );
    }

    // Parse metadata if sent as JSON string in multipart form-data
    let parsedMetadata = data.metadata;
    if (typeof parsedMetadata === 'string') {
      try {
        parsedMetadata = JSON.parse(parsedMetadata);
      } catch {
        parsedMetadata = {};
      }
    }
    const cleanMetadata = this.sanitizeMetadata(data.category, parsedMetadata);

    // Blood requests go to compatible donors only: the blood type is required.
    if (data.category === community_request_category.BLOOD_DONATION) {
      const bt = normalizeBloodType(cleanMetadata.bloodType ?? cleanMetadata.blood_type);
      if (!bt) {
        throw new BadRequestException({ code: 'BLOOD_TYPE_REQUIRED', message: 'Choose the blood type needed' });
      }
      cleanMetadata.bloodType = bt;
      delete cleanMetadata.blood_type;
    }

    // Auto-resolve wilaya from coordinates; silently fallback to input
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

    // Upload photos if present (removed again if anything below fails)
    const photoKeys: string[] = [];
    try {
      for (const original of uploadedFiles) {
        const file = await shrinkUpload(original, 'banner'); // photos ≤ 1920 px, WebP
        const uploaded = await this.storageService.uploadFile(file, {
          bucket: 'profile',
          folder: 'community-requests',
        });
        if (uploaded?.path) {
          photoKeys.push(uploaded.path);
        }
      }
    } catch (e) {
      await this.deleteRequestPhotos(photoKeys);
      throw e;
    }

    // Parse peopleNeeded
    let peopleNeeded = data.peopleNeeded
      ? Number(data.peopleNeeded)
      : undefined;
    if (peopleNeeded !== undefined) {
      if (isNaN(peopleNeeded) || peopleNeeded < 1) peopleNeeded = 1;
      if (peopleNeeded > 100) peopleNeeded = 100;
    }

    const request = this.requestRepo.create({
      requester_id: userId,
      category: data.category,
      urgency: data.urgency || community_request_urgency.NORMAL,
      title: data.title,
      description: data.description,
      latitude: data.latitude != null ? Number(data.latitude) : null,
      longitude: data.longitude != null ? Number(data.longitude) : null,
      locationLabel: data.locationLabel ?? null,
      wilaya: resolvedWilaya,
      metadata: cleanMetadata,
      peopleNeeded,
      photos: photoKeys,
    });

    // Set Expiration
    request.expiresAt = this.calculateExpiration(
      request.category,
      request.urgency,
    );

    let savedRequest: typeof request;
    try {
      savedRequest = await this.requestRepo.save(request);
    } catch (e) {
      await this.deleteRequestPhotos(photoKeys);
      throw e;
    }

    // Broadcast notification (CRITICAL broadcasts to whole wilaya, blood gets email)
    this.broadcastByLocationThenWilaya(savedRequest).catch((err) =>
      this.logger.error(`Broadcast error: ${err.message}`),
    );

    return this.enrichWithPhotoUrls(savedRequest);
  }

  async searchRequests(query: any) {
    const {
      category,
      urgency,
      lat,
      lng,
      radius,
      wilaya,
      q,
      search,
      limit = 20,
      offset = 0,
    } = query;

    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const safeOffset = Math.max(Number(offset) || 0, 0);

    const qb = this.requestRepo
      .createQueryBuilder('req')
      .where('req.status = :status', {
        status: community_request_status.ACTIVE,
      })
      .andWhere('req.expiresAt > NOW()');

    const searchTerm = (q || search)?.trim();
    if (searchTerm) {
      qb.andWhere(
        '(req.title ILIKE :search OR req.description ILIKE :search OR req.locationLabel ILIKE :search OR CAST(req.metadata AS text) ILIKE :search)',
        { search: `%${searchTerm}%` },
      );
    }

    if (category && ALLOWED_CATEGORIES.includes(category)) {
      qb.andWhere('req.category = :category', { category });
    }
    if (urgency) {
      qb.andWhere('req.urgency = :urgency', { urgency });
    }
    if (wilaya) {
      // Normalize wilaya query (could be "16", "Alger", or "16 - Alger")
      const normalizedWilaya = this.extractWilayaCode(wilaya);
      if (normalizedWilaya) {
        qb.andWhere(
          '(req.wilaya = :wilayaCode OR req.wilaya ILIKE :wilayaRaw)',
          {
            wilayaCode: normalizedWilaya,
            wilayaRaw: `%${wilaya}%`,
          },
        );
      } else {
        qb.andWhere('req.wilaya ILIKE :wilaya', { wilaya: `%${wilaya}%` });
      }
    }

    if (
      lat != null &&
      lng != null &&
      !isNaN(parseFloat(lat)) &&
      !isNaN(parseFloat(lng))
    ) {
      const parsedLat = parseFloat(lat);
      const parsedLng = parseFloat(lng);
      const r = radius ? parseFloat(radius) : 50;

      // Safe Haversine formula with clamping to avoid NaN
      const distanceExpr = `( 6371 * acos( LEAST(1.0, GREATEST(-1.0, cos( radians(:lat) ) * cos( radians( req.latitude ) ) * cos( radians( req.longitude ) - radians(:lng) ) + sin( radians(:lat) ) * sin( radians( req.latitude ) ) )) ) )`;

      qb.andWhere('req.latitude IS NOT NULL AND req.longitude IS NOT NULL')
        .addSelect(distanceExpr, 'distance')
        .andWhere(`${distanceExpr} < :radius`, {
          lat: parsedLat,
          lng: parsedLng,
          radius: r,
        })
        .orderBy('distance', 'ASC');
    } else {
      qb.orderBy('req.createdAt', 'DESC');
    }

    qb.take(safeLimit).skip(safeOffset);

    const [items, total] = await qb.getManyAndCount();

    return {
      data: items.map((item) => this.enrichWithPhotoUrls(item)),
      total,
    };
  }

  async getMyRequests(userId: string) {
    const requests = await this.requestRepo.find({
      where: { requester_id: userId },
      order: { createdAt: 'DESC' },
    });
    return requests.map((req) => this.enrichWithPhotoUrls(req));
  }

  async getRequestDetails(id: string) {
    const request = await this.requestRepo.findOne({
      where: { id },
      relations: ['requester'],
    });
    if (!request) throw new NotFoundException('Request not found');

    const publicRequester = {
      id: request.requester.id,
      firstName: request.requester.firstName,
      lastName: request.requester.lastName,
      profileImageUrl: request.requester.profileImageUrl,
    };

    return this.enrichWithPhotoUrls({
      ...request,
      requester: publicRequester,
    } as any);
  }

  async updateStatus(
    userId: string,
    id: string,
    status: community_request_status,
  ) {
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.requester_id !== userId) throw new ForbiddenException();

    // Valid transitions from ACTIVE
    if (
      status === community_request_status.FULFILLED ||
      status === community_request_status.CANCELLED
    ) {
      // If closing/resolving, delete uploaded photos from storage
      if (request.photos && request.photos.length > 0) {
        await this.deleteRequestPhotos(request.photos);
        request.photos = [];
      }
    }

    request.status = status;
    const updated = await this.requestRepo.save(request);
    return this.enrichWithPhotoUrls(updated);
  }

  async respondToRequest(
    userId: string,
    id: string,
    data: RespondCommunityRequestDto,
  ) {
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');

    // Validation: cannot respond to your own request
    if (request.requester_id === userId) {
      throw new BadRequestException('You cannot respond to your own request');
    }

    // Validation: active check
    if (request.status !== community_request_status.ACTIVE) {
      throw new BadRequestException('Request is no longer active');
    }

    // Validation: expiry check
    if (request.expiresAt && new Date() > new Date(request.expiresAt)) {
      throw new BadRequestException('Request has expired');
    }

    // Validation: capacity check
    if (
      request.peopleNeeded != null &&
      request.responseCount >= request.peopleNeeded
    ) {
      throw new BadRequestException(
        'This request has reached the maximum number of needed respondents',
      );
    }

    // Validation: duplicate response check
    const existing = await this.responseRepo.findOne({
      where: { request_id: id, responder_id: userId },
    });
    if (existing) {
      throw new BadRequestException(
        'You have already responded to this request',
      );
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

    // Notify Requester: EMAIL ONLY for blood donation, otherwise IN_APP only
    const responder = await this.userRepo.findOne({ where: { id: userId } });
    const responderName = responder
      ? `${responder.firstName} ${responder.lastName}`.trim()
      : 'Un utilisateur';

    const channels: NotificationChannel[] =
      request.category === community_request_category.BLOOD_DONATION
        ? [NotificationChannel.IN_APP, NotificationChannel.EMAIL]
        : [NotificationChannel.IN_APP];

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
        link: '/User/CommunityRequests?request=' + request.id,
      },
      channels,
      // One notification per response (a shared key would drop a 2nd response within 5 min).
      groupKey: `community-response:${response.id}`,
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

  // ── Private Helpers ────────────────────────────────────────────────────────

  private async deleteRequestPhotos(photos: string[]): Promise<void> {
    if (!Array.isArray(photos) || photos.length === 0) return;
    for (const key of photos) {
      try {
        await this.storageService.deleteExactFile('profile', key);
      } catch (err: any) {
        this.logger.warn(`Failed to delete photo key ${key}: ${err.message}`);
      }
    }
  }

  private enrichWithPhotoUrls(request: CommunityRequestEntity): any {
    const photoUrls = (request.photos || []).map((key) =>
      this.storageService.getPublicUrl('profile', key),
    );
    return {
      ...request,
      photoUrls,
    };
  }

  private checkRequiresModeration(
    category: string,
    title?: string,
    description?: string,
    metadata?: any,
  ): boolean {
    const combined =
      `${title || ''} ${description || ''} ${metadata?.medicineName || ''}`.toLowerCase();
    const controlled = [
      'morphine',
      'tramadol',
      'clonazepam',
      'pregabalin',
      'fentanyl',
      'oxycodone',
      'methadone',
      'codeine',
      'diazepam',
      'alprazolam',
      'lorazepam',
    ];
    return controlled.some((c) => combined.includes(c));
  }

  private sanitizeMetadata(
    category: string,
    rawMeta?: any,
  ): Record<string, any> {
    if (!rawMeta || typeof rawMeta !== 'object') return {};

    const allowedKeysByCategory: Record<string, string[]> = {
      [community_request_category.BLOOD_DONATION]: [
        'bloodType',
        'blood_type',
        'hospitalName',
        'contactPhone',
        'urgencyReason',
        'patientAge',
        'unitsNeeded',
      ],
      [community_request_category.MEDICINE_GIVEAWAY]: [
        'medicineName',
        'dosage',
        'expiryDate',
        'quantity',
        'storageCondition',
      ],
      [community_request_category.RARE_MEDICINE_SEARCH]: [
        'medicineName',
        'dosage',
        'prescriptionRequired',
        'conditionDetails',
      ],
      [community_request_category.EQUIPMENT_LENDING]: [
        'equipmentType',
        'condition',
        'durationWeeks',
        'depositRequired',
      ],
      [community_request_category.CAREGIVER_HELP]: [
        'serviceType',
        'durationHours',
        'patientCondition',
        'specialNeeds',
      ],
      [community_request_category.EXPIRING_MEDICINE]: [
        'medicineName',
        'dosage',
        'expiryDate',
        'quantity',
      ],
    };

    const allowed = allowedKeysByCategory[category] || [];
    const clean: Record<string, any> = {};
    for (const key of allowed) {
      if (rawMeta[key] !== undefined) {
        clean[key] = rawMeta[key];
      }
    }
    return clean;
  }

  private calculateExpiration(category: string, urgency: string): Date {
    const date = new Date();
    if (urgency === community_request_urgency.CRITICAL) {
      date.setDate(date.getDate() + 3);
    } else if (urgency === community_request_urgency.HIGH) {
      date.setDate(date.getDate() + 7);
    } else {
      date.setDate(date.getDate() + 14);
    }
    return date;
  }

  private resolveRequestBloodType(
    request: CommunityRequestEntity,
  ): string | null {
    return normalizeBloodType(request.metadata?.bloodType || request.metadata?.blood_type);
  }

  private extractWilayaCode(input: string): string | null {
    if (!input) return null;
    const trimmed = input.trim();
    const byCode = getWilayaByCode(trimmed);
    if (byCode) return byCode.code;

    // Handle "16 - Alger" format
    const match = trimmed.match(/^(\d{1,2})/);
    if (match) {
      const code = match[1].padStart(2, '0');
      if (getWilayaByCode(code)) return code;
    }

    const byName = getWilayaByName(trimmed);
    return byName ? byName.code : null;
  }

  /**
   * Tells nearby people about a new request.
   *
   * Who: patients within 10 / 25 / 50 km (by urgency), nearest first, then the
   * request's wilaya (always for CRITICAL, otherwise only when nobody is near).
   * Blood requests go to compatible donors only.
   *
   * How much (protects the mail provider and the shared notification queue):
   * - in-app to at most MAX_IN_APP_RECIPIENTS people;
   * - blood requests are also emailed to the MAX_EMAIL_RECIPIENTS nearest
   *   donors, each donor getting at most MAX_BLOOD_EMAILS_PER_DONOR_PER_DAY a day;
   * - emails go through the low-priority bulk queue (`bulk: true`).
   */
  private async broadcastByLocationThenWilaya(
    request: CommunityRequestEntity,
  ): Promise<void> {
    const isBloodDonation =
      request.category === community_request_category.BLOOD_DONATION;
    const requestedBloodType = isBloodDonation
      ? this.resolveRequestBloodType(request)
      : null;
    // Never broadcast a blood request without a blood type (older rows): it would reach everyone.
    if (isBloodDonation && !requestedBloodType) {
      this.logger.warn(`Blood request ${request.id} has no blood type: not broadcast`);
      return;
    }
    const donorTypes = requestedBloodType ? compatibleDonors(requestedBloodType) : [];

    let priority = notification_priority.NORMAL;
    let radius = 10; // km
    if (request.urgency === community_request_urgency.HIGH) {
      radius = 25;
      priority = notification_priority.HIGH;
    } else if (request.urgency === community_request_urgency.CRITICAL) {
      radius = 50;
      priority = notification_priority.URGENT;
    }

    const wilayaCode = request.wilaya ? this.extractWilayaCode(request.wilaya) : null;
    const wilayaName = (wilayaCode ? getWilayaByCode(wilayaCode)?.name : null) || request.wilaya || '';

    const message = request.description
      ? request.description.substring(0, 160)
      : isBloodDonation
        ? 'Besoin de sang dans votre région.'
        : 'Besoin urgent dans votre région.';

    const notifData: Record<string, any> = {
      requestId: request.id,
      requestTitle: request.title,
      requestDescription: message,
      // Not `category`: that key is the notification category on the client side.
      requestCategory: request.category,
      wilaya: wilayaName,
      link: '/entraide?request=' + request.id,
      actionLabel: isBloodDonation ? 'Je peux donner / يمكنني التبرع' : 'Voir la demande / عرض الطلب',
    };
    if (requestedBloodType) notifData.bloodType = requestedBloodType;

    // Ordered, de-duplicated recipients: nearest first.
    const ordered: string[] = [];
    const seen = new Set<string>();
    const add = (id?: string) => {
      if (id && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    };

    // ── Step 1: within the radius, nearest first ──
    if (request.latitude != null && request.longitude != null) {
      const distanceExpr =
        `( 6371 * acos( LEAST(1.0, GREATEST(-1.0,` +
        ` cos( radians(:lat) ) * cos( radians( p.latitude ) )` +
        ` * cos( radians( p.longitude ) - radians(:lng) )` +
        ` + sin( radians(:lat) ) * sin( radians( p.latitude ) )` +
        ` )) ) )`;

      const locationQb = this.patientRepo
        .createQueryBuilder('p')
        .innerJoin('p.user', 'user')
        .select('user.id', 'userId')
        .where('user.isActive = :isActive', { isActive: true })
        .andWhere('user.id != :requesterId', { requesterId: request.requester_id })
        .andWhere('p.latitude IS NOT NULL AND p.longitude IS NOT NULL')
        .addSelect(distanceExpr, 'distance')
        .andWhere(`${distanceExpr} < :radius`, {
          lat: request.latitude,
          lng: request.longitude,
          radius,
        })
        .orderBy('distance', 'ASC')
        .limit(MAX_IN_APP_RECIPIENTS);
      if (donorTypes.length) locationQb.andWhere('p.bloodType IN (:...donorTypes)', { donorTypes });

      for (const r of await locationQb.getRawMany<{ userId: string }>()) add(r.userId);
    }

    // ── Step 2: the wilaya (CRITICAL always, else only when nobody is near) ──
    const isCritical = request.urgency === community_request_urgency.CRITICAL;
    if ((isCritical || ordered.length === 0) && request.wilaya && ordered.length < MAX_IN_APP_RECIPIENTS) {
      const wilayaQb = this.patientRepo
        .createQueryBuilder('p')
        .innerJoin('p.user', 'user')
        .leftJoin('p.branch', 'br')
        .select('DISTINCT user.id', 'userId')
        .where(
          '(' +
            (wilayaCode ? 'p.wilaya = :wilayaCode OR br.wilaya = :wilayaCode' : '1=0') +
            (wilayaName ? ' OR br.wilaya ILIKE :wilayaName OR p.wilaya ILIKE :wilayaName' : '') +
            ')',
          {
            ...(wilayaCode ? { wilayaCode } : {}),
            ...(wilayaName ? { wilayaName: `%${wilayaName}%` } : {}),
          },
        )
        .andWhere('user.isActive = :isActive', { isActive: true })
        .andWhere('user.id != :requesterId', { requesterId: request.requester_id })
        .limit(MAX_IN_APP_RECIPIENTS);
      if (donorTypes.length) wilayaQb.andWhere('p.bloodType IN (:...donorTypes)', { donorTypes });

      for (const r of await wilayaQb.getRawMany<{ userId: string }>()) add(r.userId);
    }

    const recipients = ordered.slice(0, MAX_IN_APP_RECIPIENTS);
    if (recipients.length === 0) {
      this.logger.log(
        `No eligible recipients for community request ${request.id} (bloodType=${requestedBloodType ?? 'N/A'})`,
      );
      return;
    }

    // Emails: nearest donors first, skipping donors who already had their share today.
    const emailRecipients: string[] = [];
    if (isBloodDonation) {
      const day = new Date().toISOString().slice(0, 10);
      for (const id of recipients) {
        if (emailRecipients.length >= MAX_EMAIL_RECIPIENTS) break;
        const key = `blood:donor-emails:${id}:${day}`;
        const count = await this.cache.incr(key);
        if (count === 1) await this.cache.expire(key, 26 * 60 * 60);
        if (count <= MAX_BLOOD_EMAILS_PER_DONOR_PER_DAY) emailRecipients.push(id);
      }
    }

    this.logger.log(
      `Community request ${request.id}: ${recipients.length} in-app` +
        (isBloodDonation ? `, ${emailRecipients.length} email` : '') +
        (ordered.length > recipients.length ? ` (${ordered.length - recipients.length} over the cap)` : '') +
        (requestedBloodType ? ` [needs ${requestedBloodType}, donors ${donorTypes.join(' ')}]` : ''),
    );

    const type = isBloodDonation ? 'community.blood.nearby' : 'community.request.nearby';
    const send = async (ids: string[], channels: NotificationChannel[], groupKey: string, bulk: boolean) => {
      for (let i = 0; i < ids.length; i += BLOOD_DONOR_BATCH_SIZE) {
        this.eventEmitter.emit('notification.dispatch', {
          type,
          category: notification_category.COMMUNITY_REQUEST_NEARBY,
          recipientIds: ids.slice(i, i + BLOOD_DONOR_BATCH_SIZE),
          title: type,
          message,
          data: notifData,
          channels,
          priority,
          groupKey,
          bulk,
        } as NotificationEvent);
        if (i + BLOOD_DONOR_BATCH_SIZE < ids.length) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    };

    await send(recipients, [NotificationChannel.IN_APP], `community:${request.id}`, false);
    if (emailRecipients.length) {
      // Separate key: the in-app dispatch above must not dedup the email away.
      await send(emailRecipients, [NotificationChannel.EMAIL], `community:${request.id}:email`, true);
    }
  }
}
