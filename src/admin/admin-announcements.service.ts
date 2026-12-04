import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  FacilityType,
  NotificationChannel,
  notification_category,
  notification_priority,
} from 'src/common/enum/all.enum';
import { NotificationOrchestrator } from 'src/notification/services/notification-orchestrator.service';
import {
  AnnouncementAudience,
  AnnouncementEntity,
} from './entity/announcement.entity';

const OWNER_ROLES = `('CLINIC_OWNER','PHARMACY_OWNER','LAB_OWNER','RADIOLOGY_OWNER','HOSPITAL_OWNER')`;
const BATCH = 100;

export interface AnnouncementInput {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  facilityType?: string;
  clinicId?: string;
  link?: string;
  channels?: string[];
}

/**
 * Broadcast messages from the Shiffa team. Recipients are resolved from the
 * audience, then notified in batches in the background (user notification
 * preferences still apply). Suspended accounts are skipped.
 */
@Injectable()
export class AdminAnnouncementsService {
  private readonly logger = new Logger(AdminAnnouncementsService.name);

  constructor(
    @InjectRepository(AnnouncementEntity)
    private readonly repo: Repository<AnnouncementEntity>,
    private readonly dataSource: DataSource,
    private readonly orchestrator: NotificationOrchestrator,
  ) {}

  /** SQL returning the ids of the users in an audience. */
  private audienceSql(a: AnnouncementInput): { sql: string; args: any[] } {
    const active = `u.suspended_at IS NULL`;
    // Everyone who works in a set of facilities (owners, staff, linked doctors)
    const teamOf = (clinicFilter: string) => `
      SELECT co.user_id AS id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE ${clinicFilter}
      UNION SELECT fo.user_id FROM facility_ownership fo JOIN clinic c ON c.id = fo.clinic_id WHERE fo.is_active AND ${clinicFilter}
      UNION SELECT cs.user_id FROM clinic_staff cs JOIN clinic c ON c.id = cs.clinic_id WHERE cs.status = 'ACTIVE' AND ${clinicFilter}
      UNION SELECT d.user_id FROM doctor d JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive"
            JOIN clinic_branch b ON b.id = dba.branch_id JOIN clinic c ON c.id = b.clinic_id WHERE ${clinicFilter}`;
    switch (a.audience) {
      case AnnouncementAudience.ALL_USERS:
        return { sql: `SELECT u.id FROM "user" u WHERE ${active}`, args: [] };
      case AnnouncementAudience.PATIENTS:
        return {
          sql: `SELECT u.id FROM "user" u WHERE u.role IN ('PATIENT','USER') AND ${active}`,
          args: [],
        };
      case AnnouncementAudience.OWNERS:
        return {
          sql: `SELECT u.id FROM "user" u WHERE (u.role IN ${OWNER_ROLES}
                   OR EXISTS (SELECT 1 FROM facility_ownership fo WHERE fo.user_id = u.id AND fo.is_active = true)) AND ${active}`,
          args: [],
        };
      case AnnouncementAudience.FACILITY_TEAMS:
        return {
          sql: `SELECT u.id FROM "user" u WHERE ${active} AND u.id IN (${teamOf('c.deleted_at IS NULL')})`,
          args: [],
        };
      case AnnouncementAudience.FACILITY_TYPE:
        if (
          !a.facilityType ||
          !Object.values(FacilityType).includes(a.facilityType as FacilityType)
        ) {
          throw new BadRequestException('Choose a facility type');
        }
        return {
          sql: `SELECT u.id FROM "user" u WHERE ${active} AND u.id IN (${teamOf('c.deleted_at IS NULL AND c.facility_type = $1')})`,
          args: [a.facilityType],
        };
      case AnnouncementAudience.FACILITY:
        if (!a.clinicId) throw new BadRequestException('Choose a facility');
        return {
          sql: `SELECT u.id FROM "user" u WHERE ${active} AND u.id IN (${teamOf('(c.id = $1 OR c.parent_clinic_id = $1)')})`,
          args: [a.clinicId],
        };
      default:
        throw new BadRequestException('Unknown audience');
    }
  }

  async preview(a: AnnouncementInput) {
    const { sql, args } = this.audienceSql(a);
    const [row] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n FROM (${sql}) x`,
      args,
    );
    return { recipients: Number(row?.n || 0) };
  }

  async list(page = 1) {
    const pg = Math.max(1, Number(page) || 1);
    const [items, total] = await this.repo
      .createQueryBuilder('a')
      .orderBy('a.createdAt', 'DESC')
      .skip((pg - 1) * 20)
      .take(20)
      .getManyAndCount();
    const named = await this.dataSource.query(
      `SELECT a.id, u."firstName", u."lastName" FROM announcement a LEFT JOIN "user" u ON u.id = a.created_by_id WHERE a.id = ANY($1)`,
      [items.map((i) => i.id)],
    );
    const byId = new Map(named.map((n: any) => [n.id, n]));
    return {
      items: items.map((i) => ({ ...i, author: byId.get(i.id) ?? null })),
      total,
      page: pg,
    };
  }

  async create(a: AnnouncementInput, adminId: string) {
    const title = a.title?.trim();
    const body = a.body?.trim();
    if (!title || !body)
      throw new BadRequestException('Title and message are required');
    const channels = (
      a.channels?.length ? a.channels : [NotificationChannel.IN_APP]
    ).filter((c) =>
      [NotificationChannel.IN_APP, NotificationChannel.EMAIL].includes(
        c as NotificationChannel,
      ),
    );
    if (!channels.length)
      throw new BadRequestException('Choose at least one channel');
    const link = a.link?.trim();
    if (link && (!link.startsWith('/') || link.startsWith('//'))) {
      throw new BadRequestException(
        'The link must be a path inside Shiffa (starting with /)',
      );
    }

    const { sql, args } = this.audienceSql(a);
    const ids: string[] = (await this.dataSource.query(sql, args)).map(
      (r: any) => r.id,
    );

    const saved = await this.repo.save(
      this.repo.create({
        title: title.slice(0, 200),
        body: body.slice(0, 5000),
        audience: a.audience,
        facilityType:
          a.audience === AnnouncementAudience.FACILITY_TYPE
            ? (a.facilityType ?? null)
            : null,
        clinicId:
          a.audience === AnnouncementAudience.FACILITY
            ? (a.clinicId ?? null)
            : null,
        link: link || null,
        channels,
        status: ids.length ? 'SENDING' : 'SENT',
        recipientCount: ids.length,
        sentCount: 0,
        createdById: adminId,
        completedAt: ids.length ? null : new Date(),
      }),
    );

    if (ids.length) void this.send(saved, ids);
    return saved;
  }

  private async send(a: AnnouncementEntity, ids: string[]) {
    let sent = 0;
    try {
      for (let i = 0; i < ids.length; i += BATCH) {
        const batch = ids.slice(i, i + BATCH);
        await this.orchestrator.dispatch({
          type: 'platform.announcement',
          category: notification_category.SYSTEM_UPDATE,
          recipientIds: batch,
          channels: a.channels as NotificationChannel[],
          title: a.title,
          message: a.body,
          data: { link: a.link ?? undefined, announcementId: a.id },
          groupKey: `announcement:${a.id}`,
          priority: notification_priority.NORMAL,
        });
        sent += batch.length;
        await this.repo.update(a.id, { sentCount: sent });
      }
      await this.repo.update(a.id, {
        status: 'SENT',
        sentCount: sent,
        completedAt: new Date(),
      });
    } catch (e) {
      this.logger.error(
        `Announcement ${a.id} failed after ${sent}: ${(e as Error).message}`,
      );
      await this.repo.update(a.id, {
        status: 'FAILED',
        sentCount: sent,
        error: (e as Error).message.slice(0, 500),
      });
    }
  }
}
