import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConversationType, ParticipantRole, ParticipantType } from 'src/common/enum/all.enum';
import { ConversationEntity } from 'src/chat_message/entity/conversation.entity';
import { ConversationService } from 'src/chat_message/conversation.service';
import { MessageService } from 'src/chat_message/message.service';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { DispensingService } from '../dispensing/dispensing.service';

export const RX_SHARED_ACTION = 'PRESCRIPTION_SHARED';

/**
 * Plan step 11 — pharmacist ↔ prescriber thread about one prescription.
 * One conversation per (pharmacy, prescription). Pharmacy users join as
 * CLINIC_MANAGER, the same participant type the shared facility chat panel uses.
 */
@Injectable()
export class PharmacyChatService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
    private readonly dispensing: DispensingService,
  ) {}

  async contactPrescriber(ctx: PharmacyContext, prescriptionId: string, message?: string) {
    await this.dispensing.assertAccess(ctx, prescriptionId);

    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({
      where: { id: prescriptionId },
      relations: { items: true, doctor: { user: true } },
    });
    if (!rx) throw new NotFoundException('Prescription not found');
    const doctorUserId: string | null = (rx.doctor as any)?.userId ?? (rx.doctor as any)?.user?.id ?? null;
    if (!doctorUserId) throw new BadRequestException('The prescriber has no Shiffa account');
    if (doctorUserId === ctx.userId) throw new BadRequestException('You are the prescriber of this prescription');

    const pharmacy = await this.dataSource.getRepository(ClinicEntity).findOne({
      where: { id: ctx.clinicId },
      relations: { owner: true },
    });
    if (!pharmacy) throw new NotFoundException('Pharmacy not found');

    const repo = this.dataSource.getRepository(ConversationEntity);
    let conversation = await repo.findOne({
      where: { type: ConversationType.PHARMACY_DOCTOR, clinicId: ctx.clinicId, prescriptionId },
    });
    const created = !conversation;
    if (!conversation) {
      conversation = await repo.save(
        repo.create({
          type: ConversationType.PHARMACY_DOCTOR,
          clinicId: ctx.clinicId,
          prescriptionId,
          doctorId: doctorUserId,
          name: `${pharmacy.name} · ${rx.prescriptionNumber ?? 'Ordonnance'}`.slice(0, 100),
          isGroup: true,
          isClinicStaffOnly: false,
          isPermanent: false,
          isPinnedByDefault: false,
          allowVoiceMessages: true,
          allowFileSharing: true,
          createdBy: ctx.userId,
        }),
      );
      await this.conversations.addParticipant({
        conversationId: conversation.id,
        participantId: doctorUserId,
        participantType: ParticipantType.DOCTOR,
        role: ParticipantRole.MEMBER,
        canLeave: false,
      });
      const ownerUserId = (pharmacy.owner as any)?.userId as string | undefined;
      if (ownerUserId && ownerUserId !== ctx.userId) {
        await this.conversations.addParticipant({
          conversationId: conversation.id,
          participantId: ownerUserId,
          participantType: ParticipantType.CLINIC_MANAGER,
          role: ParticipantRole.ADMIN,
          canLeave: false,
        });
      }
    }
    // Any pharmacist who opens the thread joins it (idempotent).
    await this.conversations.addParticipant({
      conversationId: conversation.id,
      participantId: ctx.userId,
      participantType: ParticipantType.CLINIC_MANAGER,
      role: created ? ParticipantRole.OWNER : ParticipantRole.MEMBER,
      canLeave: false,
    });

    if (created) {
      const items = (rx.items ?? [])
        .slice()
        .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0))
        .map((i) => ({ name: i.medicationName, dosage: i.dosage ?? null, frequency: i.frequency ?? null, quantity: i.quantity ?? null }));
      await this.messages.sendSystemMessage({
        conversationId: conversation.id,
        action: RX_SHARED_ACTION,
        metadata: {
          prescriptionId,
          prescriptionNumber: rx.prescriptionNumber,
          prescriptionDate: rx.prescriptionDate,
          pharmacyName: pharmacy.name,
          items,
        },
        triggeredBy: ctx.userId,
        triggeredByType: ParticipantType.CLINIC_MANAGER,
      });
    }
    const text = message?.trim();
    if (text) {
      await this.messages.sendTextMessage({
        conversationId: conversation.id,
        senderId: ctx.userId,
        senderType: ParticipantType.CLINIC_MANAGER,
        content: text,
      });
    }
    return { conversationId: conversation.id, created };
  }

  /**
   * Pharmacy ↔ patient thread (orders, pickup, delivery). One conversation per
   * (pharmacy, patient), reused for every order; opened by either side.
   */
  async openPatientThread(args: {
    clinicId: string;
    patientUserId: string;
    actorUserId: string;
    actorType: ParticipantType;
    requestNumber?: string | null;
    message?: string;
  }) {
    const pharmacy = await this.dataSource.getRepository(ClinicEntity).findOne({ where: { id: args.clinicId }, relations: { owner: true } });
    if (!pharmacy) throw new NotFoundException('Pharmacy not found');
    const repo = this.dataSource.getRepository(ConversationEntity);
    let conversation = await repo.findOne({ where: { type: ConversationType.PHARMACY_PATIENT, clinicId: args.clinicId, patientId: args.patientUserId } });
    const created = !conversation;
    if (!conversation) {
      conversation = await repo.save(
        repo.create({
          type: ConversationType.PHARMACY_PATIENT,
          clinicId: args.clinicId,
          patientId: args.patientUserId,
          name: pharmacy.name.slice(0, 100),
          isGroup: true,
          isClinicStaffOnly: false,
          isPermanent: false,
          isPinnedByDefault: false,
          allowVoiceMessages: true,
          allowFileSharing: true,
          createdBy: args.actorUserId,
        }),
      );
      await this.conversations.addParticipant({
        conversationId: conversation.id,
        participantId: args.patientUserId,
        participantType: ParticipantType.PATIENT,
        role: ParticipantRole.MEMBER,
        canLeave: false,
      });
      const ownerUserId = (pharmacy.owner as any)?.userId as string | undefined;
      if (ownerUserId) {
        await this.conversations.addParticipant({
          conversationId: conversation.id,
          participantId: ownerUserId,
          participantType: ParticipantType.CLINIC_MANAGER,
          role: ParticipantRole.ADMIN,
          canLeave: false,
        });
      }
    }
    // The pharmacist who answers joins the thread (idempotent)
    if (args.actorType !== ParticipantType.PATIENT) {
      await this.conversations.addParticipant({
        conversationId: conversation.id,
        participantId: args.actorUserId,
        participantType: ParticipantType.CLINIC_MANAGER,
        role: created ? ParticipantRole.OWNER : ParticipantRole.MEMBER,
        canLeave: false,
      });
    }
    const text = [args.requestNumber ? `[${args.requestNumber}]` : null, args.message?.trim() || null].filter(Boolean).join(' ');
    if (args.message?.trim()) {
      await this.messages.sendTextMessage({
        conversationId: conversation.id,
        senderId: args.actorUserId,
        senderType: args.actorType,
        content: text,
      });
    }
    return { conversationId: conversation.id, created };
  }
}
