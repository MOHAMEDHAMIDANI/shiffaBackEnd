import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ConversationType,
  ParticipantRole,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { ConversationEntity } from 'src/chat_message/entity/conversation.entity';
import { ConversationParticipantEntity } from 'src/chat_message/entity/conversation_participant.entity';

/**
 * Support chat: one conversation per facility between its owner / admins and
 * the Shiffa team. It is a normal group conversation, so messages, read
 * receipts and live updates use the existing chat endpoints; every platform
 * admin is a participant.
 */
@Injectable()
export class AdminSupportService {
  private readonly logger = new Logger(AdminSupportService.name);

  constructor(private readonly dataSource: DataSource) {}

  private convRepo() {
    return this.dataSource.getRepository(ConversationEntity);
  }
  private partRepo() {
    return this.dataSource.getRepository(ConversationParticipantEntity);
  }

  private async platformAdminIds(): Promise<string[]> {
    const rows = await this.dataSource.query(
      `SELECT id FROM "user" WHERE role IN ('ADMIN','SUPER_ADMIN') AND suspended_at IS NULL`,
    );
    return rows.map((r: any) => r.id);
  }

  private async ensureParticipant(
    conversationId: string,
    userId: string,
    type: ParticipantType,
    role: ParticipantRole = ParticipantRole.MEMBER,
  ) {
    const repo = this.partRepo();
    const existing = await repo.findOne({
      where: { conversationId, participantId: userId },
    });
    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        existing.leftAt = null as any;
        await repo.save(existing);
      }
      return false;
    }
    await repo.save(
      repo.create({
        conversationId,
        participantId: userId,
        participantType: type,
        role,
        isActive: true,
        isAutoAdded: true,
        canLeave: false,
        notificationsEnabled: true,
        unreadCount: 0,
      } as any),
    );
    return true;
  }

  private async refreshCount(conversationId: string) {
    await this.dataSource.query(
      `UPDATE conversation SET "participantCount" =
         (SELECT COUNT(*) FROM conversation_participant WHERE conversation_id = $1 AND "isActive")
       WHERE id = $1`,
      [conversationId],
    );
  }

  /**
   * One support conversation per facility: a transaction-scoped advisory lock
   * on the facility id serialises concurrent first opens.
   */
  private async findOrCreate(clinicId: string, requesterId: string) {
    return this.dataSource.transaction(async (m) => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `support:${clinicId}`,
      ]);
      const repo = m.getRepository(ConversationEntity);
      const existing = await repo.findOne({
        where: { type: ConversationType.SUPPORT, clinicId },
      });
      if (existing) return existing;
      const [clinic] = await m.query(`SELECT name FROM clinic WHERE id = $1`, [
        clinicId,
      ]);
      return repo.save(
        repo.create({
          type: ConversationType.SUPPORT,
          clinicId,
          name: `Support Shiffa · ${clinic?.name ?? ''}`.trim(),
          description: 'Conversation with the Shiffa team',
          isGroup: true,
          isClinicStaffOnly: false,
          isPermanent: true,
          isPinnedByDefault: true,
          allowVoiceMessages: true,
          allowFileSharing: true,
          createdBy: requesterId,
        }),
      );
    });
  }

  /** The facility's support conversation (created on first use), with the requester and all admins in it. */
  async forFacility(clinicId: string, requesterId: string) {
    const conv = await this.findOrCreate(clinicId, requesterId);
    await this.ensureParticipant(
      conv.id,
      requesterId,
      ParticipantType.CLINIC_MANAGER,
      ParticipantRole.OWNER,
    );
    for (const adminId of await this.platformAdminIds()) {
      await this.ensureParticipant(
        conv.id,
        adminId,
        ParticipantType.ADMIN,
        ParticipantRole.ADMIN,
      );
    }
    await this.refreshCount(conv.id);
    return conv;
  }

  /** Make sure this admin sits in every support conversation (new admins, new facilities). */
  async joinAll(adminId: string) {
    const convs: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM conversation WHERE type::text = 'SUPPORT' AND NOT "isArchived"`,
    );
    let added = 0;
    for (const c of convs) {
      if (
        await this.ensureParticipant(
          c.id,
          adminId,
          ParticipantType.ADMIN,
          ParticipantRole.ADMIN,
        )
      ) {
        added++;
        await this.refreshCount(c.id);
      }
    }
    return { conversations: convs.length, added };
  }

  /** Admin starts a support conversation with a facility (its owner is added). */
  async startWithFacility(clinicId: string, adminId: string) {
    const [owner] = await this.dataSource.query(
      `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1`,
      [clinicId],
    );
    const conv = await this.forFacility(clinicId, owner?.user_id ?? adminId);
    await this.ensureParticipant(
      conv.id,
      adminId,
      ParticipantType.ADMIN,
      ParticipantRole.ADMIN,
    );
    await this.refreshCount(conv.id);
    return conv;
  }

  /** Unread support messages for the admin nav badge. */
  async unreadFor(adminId: string): Promise<number> {
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(SUM(p."unreadCount"), 0)::int AS n
         FROM conversation_participant p JOIN conversation c ON c.id = p.conversation_id
        WHERE p."participantId" = $1 AND p."isActive" AND c.type::text = 'SUPPORT'`,
      [adminId],
    );
    return Number(row?.n || 0);
  }
}
