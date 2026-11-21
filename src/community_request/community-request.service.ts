import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { CommunityRequestEntity } from './entity/community-request.entity';
import { CommunityResponseEntity } from './entity/community-response.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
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
import { StorageService } from 'src/storage/storage.service';
import { ALLOWED_CATEGORIES } from './dto/create-community-request.dto';
import { RespondCommunityRequestDto } from './dto/respond-community-request.dto';

/** Max users per email batch to protect the SMTP server */
const BLOOD_DONOR_BATCH_SIZE = 50;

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
  ) {}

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
      for (const file of uploadedFiles) {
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
      },
      channels,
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
    const bloodType =
      request.metadata?.bloodType || request.metadata?.blood_type;
    if (!bloodType || typeof bloodType !== 'string') return null;

    const normalized = bloodType.trim().toUpperCase();
    return Object.values(blood_type).includes(normalized as blood_type)
      ? normalized
      : null;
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
   * Broadcast notification for new community requests.
   *
   * Blood donation:
   *   - Filters patients by matching blood type (from their patient profile).
   *   - Sends IN_APP + EMAIL notifications in batches of BLOOD_DONOR_BATCH_SIZE
   *     with a 200 ms pause between batches to protect the SMTP server.
   *
   * Other categories:
   *   - IN_APP only, sent in a single dispatch (no email, no batching needed).
   *
   * Location logic:
   *   Step 1 — Haversine radius query on patient coordinates.
   *   Step 2 — Wilaya fallback (always added for CRITICAL urgency, otherwise
   *             only when step 1 yields zero results).
   *   Recipients are deduplicated via a Set before dispatch.
   */
  private async broadcastByLocationThenWilaya(
    request: CommunityRequestEntity,
  ): Promise<void> {
    const isBloodDonation =
      request.category === community_request_category.BLOOD_DONATION;
    const requestedBloodType = isBloodDonation
      ? this.resolveRequestBloodType(request)
      : null;

    let priority = notification_priority.NORMAL;
    let radius = 10; // km

    if (request.urgency === community_request_urgency.HIGH) {
      radius = 25;
      priority = notification_priority.HIGH;
    } else if (request.urgency === community_request_urgency.CRITICAL) {
      radius = 50;
      priority = notification_priority.URGENT;
    }

    const title = isBloodDonation
      ? `Besoin de sang${requestedBloodType ? ` (${requestedBloodType})` : ''}: ${request.title}`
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
    if (requestedBloodType) notifData.bloodType = requestedBloodType;

    const recipientSet = new Set<string>();

    // ── Step 1: Location-based Haversine query ──────────────────────────────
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
        .andWhere('user.id != :requesterId', {
          requesterId: request.requester_id,
        })
        .andWhere('p.latitude IS NOT NULL AND p.longitude IS NOT NULL')
        .addSelect(distanceExpr, 'distance')
        .andWhere(`${distanceExpr} < :radius`, {
          lat: request.latitude,
          lng: request.longitude,
          radius,
        });

      // For blood donations, restrict to patients whose blood type matches
      if (isBloodDonation && requestedBloodType) {
        locationQb.andWhere('p.bloodType = :bt', { bt: requestedBloodType });
      }

      const nearbyPatients =
        await locationQb.getRawMany<{ userId: string }>();
      for (const r of nearbyPatients) {
        if (r.userId) recipientSet.add(r.userId);
      }
    }

    // ── Step 2: Wilaya query (CRITICAL always + fallback when step 1 empty) ──
    const isCritical = request.urgency === community_request_urgency.CRITICAL;
    if ((isCritical || recipientSet.size === 0) && request.wilaya) {
      const wilayaCode = this.extractWilayaCode(request.wilaya);
      const wilayaInfo = wilayaCode ? getWilayaByCode(wilayaCode) : null;
      const wilayaName = wilayaInfo?.name || request.wilaya;

      const wilayaQb = this.patientRepo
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
        });

      // For blood donations, restrict to patients whose blood type matches
      if (isBloodDonation && requestedBloodType) {
        wilayaQb.andWhere('p.bloodType = :bt', { bt: requestedBloodType });
      }

      const wilayaRecipients =
        await wilayaQb.getRawMany<{ userId: string }>();
      for (const r of wilayaRecipients) {
        if (r.userId) recipientSet.add(r.userId);
      }
    }

    const finalRecipients = Array.from(recipientSet);
    if (finalRecipients.length === 0) {
      this.logger.log(
        `No eligible recipients for community request ${request.id} (bloodType=${requestedBloodType ?? 'N/A'})`,
      );
      return;
    }

    this.logger.log(
      `Broadcasting community request ${request.id} to ${finalRecipients.length} recipient(s)` +
        (requestedBloodType ? ` [blood type: ${requestedBloodType}]` : ''),
    );

    if (isBloodDonation) {
      // ── Batched dispatch for blood donation (EMAIL + IN_APP) ──────────────
      // Split into chunks to prevent SMTP overload for large wilaya broadcasts
      const chunks: string[][] = [];
      for (let i = 0; i < finalRecipients.length; i += BLOOD_DONOR_BATCH_SIZE) {
        chunks.push(finalRecipients.slice(i, i + BLOOD_DONOR_BATCH_SIZE));
      }

      for (let batchIndex = 0; batchIndex < chunks.length; batchIndex++) {
        const batch = chunks[batchIndex];
        this.eventEmitter.emit('notification.dispatch', {
          type: 'community.request.nearby',
          category: notification_category.COMMUNITY_REQUEST_NEARBY,
          recipientIds: batch,
          title,
          message,
          data: notifData,
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          priority,
        } as NotificationEvent);

        this.logger.log(
          `Dispatched blood donor batch ${batchIndex + 1}/${chunks.length}` +
            ` (${batch.length} recipients) for request ${request.id}`,
        );

        // Brief pause between batches to avoid SMTP queue saturation
        if (batchIndex < chunks.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    } else {
      // ── Single dispatch for non-blood requests (IN_APP only) ─────────────
      this.eventEmitter.emit('notification.dispatch', {
        type: 'community.request.nearby',
        category: notification_category.COMMUNITY_REQUEST_NEARBY,
        recipientIds: finalRecipients,
        title,
        message,
        data: notifData,
        channels: [NotificationChannel.IN_APP],
        priority,
      } as NotificationEvent);

      this.logger.log(
        `Dispatched community notification to ${finalRecipients.length} recipient(s) for request ${request.id}`,
      );
    }
  }
}
