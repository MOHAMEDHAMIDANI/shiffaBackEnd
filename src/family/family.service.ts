import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientService } from 'src/patient/patient.service';
import { SmsChannel } from 'src/notification/channels/sms.channel';
import { EmailChannel } from 'src/notification/channels/email.channel';
import { gender_type, notification_category, NotificationChannel } from 'src/common/enum/all.enum';
import { phoneKey } from 'src/common/utils/patient-match';
import {
  FAMILY_PERMISSION_RANK,
  FamilyLinkEntity,
  FamilyLinkKind,
  FamilyLinkStatus,
  FamilyPermission,
  FamilyRelation,
} from './entity/family-link.entity';

const MAX_DEPENDENTS = 10;
const INVITE_DAYS = 7;
const CLAIM_DAYS = 7;
const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const targetHash = (t: { phone?: string | null; email?: string | null }) =>
  t.email ? sha(`email:${t.email.trim().toLowerCase()}`) : sha(`phone:${phoneKey(t.phone)}`);

export interface DependentDto {
  firstName: string;
  lastName: string;
  dateOfBirth?: string | null;
  gender?: 'MALE' | 'FEMALE' | null;
  relation?: FamilyRelation;
  bloodType?: string | null;
}

/**
 * Family members (phase A1):
 *  - dependents: a child or an elderly parent without an account, created and
 *    managed by the user (GUARDIAN link, MANAGE);
 *  - delegates: an adult with an account invites the user to follow them with
 *    VIEW / BOOK / MANAGE (DELEGATE link), revocable at any time;
 *  - hand-over: a dependent gets their own account; their record moves to it
 *    and the guardian keeps VIEW until the new owner decides.
 * The acting-patient guard (src/patient/acting-patient) turns these links into
 * access on the patient-facing routes.
 */
@Injectable()
export class FamilyService {
  private readonly logger = new Logger(FamilyService.name);

  constructor(
    @InjectRepository(FamilyLinkEntity) private readonly links: Repository<FamilyLinkEntity>,
    @InjectRepository(PatientEntity) private readonly patients: Repository<PatientEntity>,
    private readonly patientService: PatientService,
    private readonly sms: SmsChannel,
    private readonly email: EmailChannel,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
  ) {}

  private async ownPatient(userId: string) {
    const p = await this.patients.findOne({ where: { userId } });
    if (!p) throw new NotFoundException('Your health profile is not ready yet');
    return p;
  }

  private async audit(actorUserId: string, action: string, patientId: string | null, linkId: string | null, meta?: any) {
    await this.dataSource
      .query(
        `INSERT INTO family_audit_log (actor_user_id, patient_id, link_id, action, meta) VALUES ($1, $2, $3, $4, $5)`,
        [actorUserId, patientId, linkId, action, meta ? JSON.stringify(meta) : null],
      )
      .catch((e) => this.logger.warn(`family audit failed: ${e?.message}`));
  }

  private memberView(p: PatientEntity, extra: Record<string, any>) {
    return {
      patientId: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      dateOfBirth: p.dateOfBirth ?? null,
      gender: p.gender ?? null,
      bloodType: (p as any).bloodType ?? null,
      hasAccount: !!p.userId,
      ...extra,
    };
  }

  /** The link that lets `userId` manage `patientId` (owner of a dependent, or MANAGE). */
  private async managingLink(userId: string, patientId: string) {
    const link = await this.links.findOne({
      where: { patientId, granteeUserId: userId, status: FamilyLinkStatus.ACTIVE, permission: FamilyPermission.MANAGE },
    });
    if (!link) throw new ForbiddenException('You cannot manage this person');
    return link;
  }

  // ─── Members (switcher) ────────────────────────────────────────────────────

  /** Self first, then the people the user follows. */
  async members(userId: string) {
    const own = await this.patients.findOne({ where: { userId } });
    const links = await this.links.find({
      where: { granteeUserId: userId, status: FamilyLinkStatus.ACTIVE },
      order: { createdAt: 'ASC' },
    });
    const ps = links.length ? await this.patients.find({ where: { id: In(links.map((l) => l.patientId)) } }) : [];
    const byId = new Map(ps.map((p) => [p.id, p]));
    const out: any[] = [];
    if (own) out.push(this.memberView(own, { isSelf: true, permission: 'SELF', relation: null, linkId: null, kind: null }));
    for (const l of links) {
      const p = byId.get(l.patientId);
      if (!p || (p as any).isArchived) continue;
      out.push(
        this.memberView(p, { isSelf: false, permission: l.permission, relation: l.relation, linkId: l.id, kind: l.kind, notifyCopy: l.notifyCopy }),
      );
    }
    return out;
  }

  /** Who can see my record (to revoke), and the invitations I sent / received. */
  async overview(userId: string) {
    const own = await this.patients.findOne({ where: { userId } });
    const onMe = own
      ? await this.links.find({
          where: { patientId: own.id, status: In([FamilyLinkStatus.ACTIVE, FamilyLinkStatus.PENDING]) },
          order: { createdAt: 'DESC' },
        })
      : [];
    const granteeIds = onMe.map((l) => l.granteeUserId).filter(Boolean) as string[];
    const users: any[] = granteeIds.length
      ? await this.dataSource.query(`SELECT id, "firstName", "lastName" FROM "user" WHERE id = ANY($1::uuid[])`, [granteeIds])
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));
    const received: any[] = await this.dataSource.query(
      `SELECT l.id, l.relation, l.permission, l.created_at AS "createdAt", l.expires_at AS "expiresAt",
              u."firstName" AS "fromFirstName", u."lastName" AS "fromLastName"
         FROM family_link l LEFT JOIN "user" u ON u.id = l.invited_by_user_id
        WHERE l.status = 'PENDING' AND l.grantee_user_id = $1 AND (l.expires_at IS NULL OR l.expires_at > now())`,
      [userId],
    );
    return {
      members: await this.members(userId),
      grantsOnMe: onMe.map((l) => ({
        id: l.id,
        kind: l.kind,
        status: l.status,
        permission: l.permission,
        relation: l.relation,
        notifyCopy: l.notifyCopy,
        createdAt: l.createdAt,
        expiresAt: l.expiresAt,
        grantee: l.granteeUserId ? userById.get(l.granteeUserId) ?? null : null,
      })),
      invitationsReceived: received,
    };
  }

  // ─── Dependents ────────────────────────────────────────────────────────────

  async addDependent(userId: string, dto: DependentDto) {
    if (!dto.firstName?.trim() || !dto.lastName?.trim()) throw new BadRequestException('First and last name are required');
    const count = await this.links.count({
      where: { granteeUserId: userId, kind: FamilyLinkKind.GUARDIAN, status: FamilyLinkStatus.ACTIVE },
    });
    if (count >= MAX_DEPENDENTS) throw new BadRequestException(`At most ${MAX_DEPENDENTS} dependents`);
    const [guardian] = await this.dataSource.query(`SELECT "phoneNumber" FROM "user" WHERE id = $1`, [userId]);

    // A new record, never matched to an existing one: someone else's record
    // must not be attached to this account without their consent.
    const draft: any = {
        userId: null,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        dateOfBirth: (dto.dateOfBirth || null) as any,
        gender: dto.gender && ['MALE', 'FEMALE'].includes(dto.gender) ? (dto.gender as gender_type) : (null as any),
        bloodType: (dto.bloodType || null) as any,
        phoneNumber: guardian?.phoneNumber ?? null,
    };
    const patient = await this.patients.save(this.patients.create(draft as PatientEntity));
    const link = await this.links.save(
      this.links.create({
        patientId: patient.id,
        granteeUserId: userId,
        kind: FamilyLinkKind.GUARDIAN,
        relation: dto.relation ?? FamilyRelation.CHILD,
        permission: FamilyPermission.MANAGE,
        status: FamilyLinkStatus.ACTIVE,
        invitedByUserId: userId,
        acceptedAt: new Date(),
        notifyCopy: true,
      }),
    );
    await this.audit(userId, 'DEPENDENT_ADDED', patient.id, link.id);
    return this.memberView(patient, { isSelf: false, permission: link.permission, relation: link.relation, linkId: link.id, kind: link.kind });
  }

  async updateDependent(userId: string, patientId: string, dto: Partial<DependentDto>) {
    await this.managingLink(userId, patientId);
    const patient = await this.patients.findOne({ where: { id: patientId } });
    if (!patient) throw new NotFoundException('Person not found');
    if (patient.userId) throw new ForbiddenException('This person manages their own profile');
    if (dto.firstName?.trim()) patient.firstName = dto.firstName.trim();
    if (dto.lastName?.trim()) patient.lastName = dto.lastName.trim();
    if (dto.dateOfBirth !== undefined) (patient as any).dateOfBirth = dto.dateOfBirth || null;
    if (dto.gender !== undefined) patient.gender = (dto.gender && ['MALE', 'FEMALE'].includes(dto.gender) ? dto.gender : null) as any;
    if (dto.bloodType !== undefined) (patient as any).bloodType = dto.bloodType || null;
    await this.patients.save(patient);
    if (dto.relation) await this.links.update({ patientId, granteeUserId: userId }, { relation: dto.relation });
    await this.audit(userId, 'DEPENDENT_UPDATED', patientId, null);
    return { ok: true };
  }

  // ─── Invitations (delegates, co-guardians) ─────────────────────────────────

  /**
   * Invite someone to follow a person: my own record (I keep control), or a
   * dependent I manage (e.g. the other parent). Sent by SMS or email; the
   * invitee accepts while signed in with that phone / email.
   */
  async invite(
    userId: string,
    dto: { patientId?: string; phone?: string; email?: string; relation?: FamilyRelation; permission: FamilyPermission; notifyCopy?: boolean },
  ) {
    if (!dto.phone?.trim() && !dto.email?.trim()) throw new BadRequestException('Give a phone number or an email');
    if (dto.phone && phoneKey(dto.phone).length !== 9) throw new BadRequestException('Give a valid phone number');
    const own = await this.ownPatient(userId);
    const patientId = dto.patientId ?? own.id;
    let kind = FamilyLinkKind.DELEGATE;
    if (patientId !== own.id) {
      await this.managingLink(userId, patientId);
      const p = await this.patients.findOne({ where: { id: patientId } });
      if (!p) throw new NotFoundException('Person not found');
      if (p.userId) throw new ForbiddenException('This person must invite people themselves');
      kind = FamilyLinkKind.GUARDIAN;
    }
    if (!Object.values(FamilyPermission).includes(dto.permission)) throw new BadRequestException('Choose an access level');

    // The invitee, when they already have an account.
    const invitee = await this.findUser({ phone: dto.phone, email: dto.email });
    if (invitee?.id === userId) throw new BadRequestException('You cannot invite yourself');
    if (invitee) {
      const live = await this.links.findOne({
        where: { patientId, granteeUserId: invitee.id, status: In([FamilyLinkStatus.ACTIVE, FamilyLinkStatus.PENDING]) },
      });
      if (live) throw new ConflictException('This person already has access or a pending invitation');
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const link = await this.links.save(
      this.links.create({
        patientId,
        granteeUserId: invitee?.id ?? null,
        kind,
        relation: dto.relation ?? FamilyRelation.OTHER,
        permission: dto.permission,
        status: FamilyLinkStatus.PENDING,
        inviteTokenHash: sha(token),
        inviteTargetHash: targetHash(dto),
        invitedByUserId: userId,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
        notifyCopy: !!dto.notifyCopy,
      }),
    );
    await this.audit(userId, 'INVITE_SENT', patientId, link.id, { permission: dto.permission });

    const [me] = await this.dataSource.query(`SELECT "firstName", "lastName" FROM "user" WHERE id = $1`, [userId]);
    const from = `${me?.firstName ?? ''} ${me?.lastName ?? ''}`.trim() || 'Un proche';
    const url = `${process.env.FRONTEND_URL || 'http://localhost:3001'}/User/Family/accept/${token}`;
    const message = `${from} vous invite à suivre son dossier de santé sur Shiffa : ${url}`;
    if (dto.phone) {
      await this.sms
        .send({ userId: invitee?.id ?? 'system', notificationId: `family-${link.id}`, phoneNumber: dto.phone, title: 'Shiffa', message, category: notification_category.GENERAL_ALERT } as any)
        .catch((e) => this.logger.warn(`invite SMS failed: ${e?.message}`));
    }
    if (dto.email) {
      await this.email
        .send({ userId: invitee?.id ?? 'system', notificationId: `family-${link.id}`, email: dto.email, title: 'Invitation Shiffa', message, category: notification_category.GENERAL_ALERT } as any)
        .catch((e) => this.logger.warn(`invite email failed: ${e?.message}`));
    }
    if (invitee) {
      this.events.emit('notification.dispatch', {
        type: 'family.invitation',
        category: notification_category.GENERAL_ALERT,
        recipientIds: [invitee.id],
        title: 'Invitation familiale',
        message: `${from} vous invite à suivre son dossier de santé.`,
        data: { route: '/User/Family' },
        channels: [NotificationChannel.IN_APP],
      });
    }
    return { id: link.id, status: link.status, expiresAt: link.expiresAt };
  }

  private async findUser(t: { phone?: string | null; email?: string | null }): Promise<{ id: string } | null> {
    if (t.email?.trim()) {
      const [u] = await this.dataSource.query(`SELECT id FROM "user" WHERE lower(email) = lower($1) LIMIT 1`, [t.email.trim()]);
      if (u) return u;
    }
    const key = phoneKey(t.phone);
    if (key.length === 9) {
      const [u] = await this.dataSource.query(
        `SELECT id FROM "user" WHERE right(regexp_replace(COALESCE("phoneNumber", ''), '\\D', '', 'g'), 9) = $1 LIMIT 1`,
        [key],
      );
      if (u) return u;
    }
    return null;
  }

  /** Invitation by link: what it is, before accepting. */
  async invitationByToken(token: string) {
    const link = await this.links.findOne({ where: { inviteTokenHash: sha(token ?? '') } });
    if (!link || link.status !== FamilyLinkStatus.PENDING || (link.expiresAt && link.expiresAt < new Date())) {
      throw new NotFoundException('This invitation is no longer valid');
    }
    const [from] = await this.dataSource.query(`SELECT "firstName", "lastName" FROM "user" WHERE id = $1`, [link.invitedByUserId]);
    const p = await this.patients.findOne({ where: { id: link.patientId } });
    return {
      id: link.id,
      from: from ? `${from.firstName ?? ''} ${from.lastName ?? ''}`.trim() : null,
      person: p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() : null,
      permission: link.permission,
      relation: link.relation,
      expiresAt: link.expiresAt,
    };
  }

  /** Accept with the invitation link (the account must own the invited phone / email). */
  async accept(userId: string, args: { token?: string; linkId?: string }) {
    const link = args.token
      ? await this.links.findOne({ where: { inviteTokenHash: sha(args.token) }, select: this.allColumns() })
      : await this.links.findOne({ where: { id: args.linkId, granteeUserId: userId }, select: this.allColumns() });
    if (!link || link.status !== FamilyLinkStatus.PENDING || (link.expiresAt && link.expiresAt < new Date())) {
      throw new NotFoundException('This invitation is no longer valid');
    }
    if (link.granteeUserId && link.granteeUserId !== userId) throw new ForbiddenException('This invitation is for another account');
    const [me] = await this.dataSource.query(`SELECT email, "phoneNumber" FROM "user" WHERE id = $1`, [userId]);
    const matches =
      link.inviteTargetHash === targetHash({ phone: me?.phoneNumber }) ||
      (me?.email && link.inviteTargetHash === targetHash({ email: me.email }));
    if (!matches) throw new ForbiddenException('Sign in with the phone number or email the invitation was sent to');
    const own = await this.patients.findOne({ where: { userId } });
    if (own?.id === link.patientId) throw new BadRequestException('This is your own record');
    const live = await this.links.findOne({ where: { patientId: link.patientId, granteeUserId: userId, status: FamilyLinkStatus.ACTIVE } });
    if (live) throw new ConflictException('You already follow this person');

    link.granteeUserId = userId;
    link.status = FamilyLinkStatus.ACTIVE;
    link.acceptedAt = new Date();
    link.inviteTokenHash = null;
    link.expiresAt = null;
    await this.links.save(link);
    await this.audit(userId, 'INVITE_ACCEPTED', link.patientId, link.id);
    if (link.invitedByUserId) {
      this.events.emit('notification.dispatch', {
        type: 'family.invitation.accepted',
        category: notification_category.GENERAL_ALERT,
        recipientIds: [link.invitedByUserId],
        title: 'Invitation acceptée',
        message: 'Votre proche a accepté votre invitation sur Shiffa.',
        data: { route: '/User/Family' },
        channels: [NotificationChannel.IN_APP],
      });
    }
    return { ok: true, patientId: link.patientId };
  }

  private allColumns(): (keyof FamilyLinkEntity)[] {
    return [
      'id', 'patientId', 'granteeUserId', 'kind', 'relation', 'permission', 'status', 'inviteTokenHash', 'inviteTargetHash',
      'invitedByUserId', 'expiresAt', 'acceptedAt', 'revokedAt', 'revokedByUserId', 'notifyCopy', 'createdAt', 'updatedAt',
    ];
  }

  async decline(userId: string, linkId: string) {
    const link = await this.links.findOne({ where: { id: linkId, granteeUserId: userId, status: FamilyLinkStatus.PENDING } });
    if (!link) throw new NotFoundException('Invitation not found');
    link.status = FamilyLinkStatus.DECLINED;
    await this.links.save(link);
    await this.audit(userId, 'INVITE_DECLINED', link.patientId, link.id);
    return { ok: true };
  }

  /**
   * End a link: the person whose record it is (or who manages a dependent)
   * revokes it, or the grantee leaves. Takes effect on the next request.
   */
  async revoke(userId: string, linkId: string) {
    const link = await this.links.findOne({ where: { id: linkId } });
    if (!link || ![FamilyLinkStatus.ACTIVE, FamilyLinkStatus.PENDING].includes(link.status)) throw new NotFoundException('Access not found');
    const own = await this.patients.findOne({ where: { userId } });
    const isOwner = own?.id === link.patientId;
    const isGrantee = link.granteeUserId === userId;
    const isCoManager =
      !isOwner && !isGrantee && (await this.links.findOne({
        where: { patientId: link.patientId, granteeUserId: userId, status: FamilyLinkStatus.ACTIVE, permission: FamilyPermission.MANAGE, kind: FamilyLinkKind.GUARDIAN },
      }));
    if (!isOwner && !isGrantee && !isCoManager) throw new ForbiddenException('You cannot change this access');
    if (isGrantee && link.kind === FamilyLinkKind.GUARDIAN) {
      const others = await this.links.count({
        where: { patientId: link.patientId, kind: FamilyLinkKind.GUARDIAN, status: FamilyLinkStatus.ACTIVE, permission: FamilyPermission.MANAGE },
      });
      const p = await this.patients.findOne({ where: { id: link.patientId } });
      if (!p?.userId && others <= 1) {
        throw new BadRequestException('You are the only person managing this record: hand it over or add another guardian first');
      }
    }
    link.status = FamilyLinkStatus.REVOKED;
    link.revokedAt = new Date();
    link.revokedByUserId = userId;
    await this.links.save(link);
    await this.audit(userId, 'ACCESS_REVOKED', link.patientId, link.id);
    return { ok: true };
  }

  /** The record owner (or a manager of a dependent) changes the access level / copies. */
  async updateLink(userId: string, linkId: string, dto: { permission?: FamilyPermission; notifyCopy?: boolean }) {
    const link = await this.links.findOne({ where: { id: linkId } });
    if (!link || link.status === FamilyLinkStatus.REVOKED) throw new NotFoundException('Access not found');
    const own = await this.patients.findOne({ where: { userId } });
    const isOwner = own?.id === link.patientId;
    const isGrantee = link.granteeUserId === userId;
    if (dto.permission) {
      if (!isOwner) {
        await this.managingLink(userId, link.patientId);
        if (isGrantee) throw new ForbiddenException('You cannot change your own access');
      }
      if (!Object.values(FamilyPermission).includes(dto.permission)) throw new BadRequestException('Unknown access level');
      link.permission = dto.permission;
    }
    if (dto.notifyCopy !== undefined) {
      if (!isGrantee && !isOwner) throw new ForbiddenException('You cannot change this access');
      link.notifyCopy = !!dto.notifyCopy;
    }
    await this.links.save(link);
    await this.audit(userId, 'ACCESS_CHANGED', link.patientId, link.id, dto);
    return { ok: true };
  }

  // ─── Hand-over to the dependent's own account ──────────────────────────────

  /** The guardian creates a one-time code (valid 7 days) for the dependent. */
  async createClaimCode(userId: string, patientId: string) {
    await this.managingLink(userId, patientId);
    const p = await this.patients.findOne({ where: { id: patientId } });
    if (!p) throw new NotFoundException('Person not found');
    if (p.userId) throw new BadRequestException('This person already has an account');
    const code = Array.from(crypto.randomBytes(8))
      .map((b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31])
      .join('');
    await this.dataSource.query(
      `INSERT INTO family_claim_code (patient_id, code_hash, created_by_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '${CLAIM_DAYS} days')`,
      [patientId, sha(code), userId],
    );
    await this.audit(userId, 'CLAIM_CODE_CREATED', patientId, null);
    return { code, expiresInDays: CLAIM_DAYS };
  }

  /**
   * The dependent, signed in with their own new account, enters the code:
   * the record (history, documents, results…) moves into their account and
   * the guardians keep VIEW access until the new owner changes it.
   */
  async claim(userId: string, code: string) {
    const clean = String(code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(clean)) throw new BadRequestException('Invalid code');
    const [row] = await this.dataSource.query(
      `SELECT id, patient_id, attempts FROM family_claim_code
        WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() LIMIT 1`,
      [sha(clean)],
    );
    if (!row) throw new NotFoundException('This code is not valid or has expired');
    const dependent = await this.patients.findOne({ where: { id: row.patient_id } });
    if (!dependent || dependent.userId) throw new BadRequestException('This record already belongs to an account');
    const managing = await this.links.findOne({
      where: { patientId: dependent.id, granteeUserId: userId, status: FamilyLinkStatus.ACTIVE },
    });
    if (managing) throw new BadRequestException('Sign in with the account of the person themselves, not the guardian');

    // Merge into this account's record (keeps history), then guardians → VIEW delegates.
    const merged = await this.patientService.linkPatientToUser({ patientId: dependent.id, userId } as any, { familyHandover: true });
    await this.dataSource.query(`UPDATE family_claim_code SET used_at = now(), used_by_user_id = $2 WHERE id = $1`, [row.id, userId]);
    await this.links.update(
      { patientId: merged.id, kind: FamilyLinkKind.GUARDIAN, status: FamilyLinkStatus.ACTIVE },
      { kind: FamilyLinkKind.DELEGATE, permission: FamilyPermission.VIEW, notifyCopy: false },
    );
    // A guardian link pointing at the new owner themself makes no sense.
    await this.links.update({ patientId: merged.id, granteeUserId: userId }, { status: FamilyLinkStatus.REVOKED, revokedAt: new Date() });
    await this.audit(userId, 'RECORD_HANDED_OVER', merged.id, null, { from: dependent.id });
    return { ok: true, patientId: merged.id };
  }

  /** Rank helper for UIs (VIEW < BOOK < MANAGE). */
  static rank(p: FamilyPermission) {
    return FAMILY_PERMISSION_RANK[p];
  }
}
