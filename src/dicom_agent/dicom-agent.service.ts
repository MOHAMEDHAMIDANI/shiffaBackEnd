import * as crypto from 'crypto';
import {
  Injectable,
  Logger,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import {
  ancillary_order_status,
  mwl_sync_status,
  FacilityType,
} from 'src/common/enum/all.enum';

@Injectable()
export class DicomAgentService {
  private readonly logger = new Logger(DicomAgentService.name);

  constructor(
    @InjectRepository(AncillaryOrderEntity)
    private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(RadiologyResultEntity)
    private readonly resultRepo: Repository<RadiologyResultEntity>,
    @InjectRepository(ClinicEntity)
    private readonly clinicRepo: Repository<ClinicEntity>,
    @InjectRepository(MedicalDocumentEntity)
    private readonly docRepo: Repository<MedicalDocumentEntity>,
  ) {}

  // ─────────────────────────────────────────────────────────────────────────
  // PROVISIONING
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Generates a one-time activation code for a radiology center.
   * Called by an admin in the fleet dashboard before a new clinic goes live.
   * The activation code is stored temporarily in facilityConfig and consumed
   * on first boot by the sync agent.
   */
  async generateActivationCode(
    clinicId: string,
  ): Promise<{ activationCode: string }> {
    const clinic = await this.clinicRepo.findOneOrFail({
      where: { id: clinicId },
    });
    const activationCode = crypto.randomBytes(16).toString('hex'); // 32-char code
    const webhookSecret = crypto.randomBytes(32).toString('hex'); // 64-char secret

    await this.clinicRepo.update(clinicId, {
      facilityConfig: {
        ...(clinic.facilityConfig ?? {}),
        // Activation code is short-lived — cleared after first bootstrap
        pendingActivationCode: activationCode,
        // Secret is permanent — persists after bootstrap
        dicomWebhookSecret: webhookSecret,
        // Agent is offline until first heartbeat
        agentStatus: 'PENDING',
        agentLastHeartbeatAt: null,
      } as Record<string, any>,
    });

    this.logger.log(`Activation code generated for clinic ${clinicId}`);
    return { activationCode };
  }

  /**
   * Called by the sync agent on first boot with its activation code.
   * Returns the clinic's permanent config (clinicId, secret, AE title).
   * Clears the activation code — it cannot be used again.
   */
  async bootstrapAgent(activationCode: string): Promise<{
    clinicId: string;
    webhookSecret: string;
    aeTitle: string;
    orthancPort: number;
  }> {
    // Find the clinic that has this pending code
    const clinic = await this.clinicRepo
      .createQueryBuilder('c')
      .where("c.facility_config->>'pendingActivationCode' = :code", {
        code: activationCode,
      })
      .getOne();

    if (!clinic) {
      throw new UnauthorizedException(
        'Invalid or already-used activation code',
      );
    }

    const webhookSecret = clinic.facilityConfig?.dicomWebhookSecret;

    // Clear the one-time code — cannot be reused
    await this.clinicRepo.update(clinic.id, {
      facilityConfig: {
        ...(clinic.facilityConfig ?? {}),
        pendingActivationCode: null, // consumed
        agentStatus: 'ACTIVE',
        agentLastHeartbeatAt: new Date().toISOString(),
      } as Record<string, any>,
    });

    this.logger.log(`Agent bootstrapped for clinic ${clinic.id}`);

    return {
      clinicId: clinic.id,
      webhookSecret,
      aeTitle:
        clinic.facilityConfig?.dicomAeTitle ??
        `SHIFFA_${clinic.id.slice(0, 8).toUpperCase()}`,
      orthancPort: 4242, // standard Orthanc DICOM port
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // AGENT RUNTIME ENDPOINTS
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Returns all orders for this clinic that need a worklist entry pushed to Orthanc.
   * The agent polls this every 10 seconds.
   */
  async getPendingWork(clinicId: string): Promise<AncillaryOrderEntity[]> {
    return this.orderRepo.find({
      where: {
        clinicId,
        mwlSyncStatus: mwl_sync_status.PENDING,
      },
      relations: ['patient', 'requester'],
      order: { createdAt: 'ASC' },
      take: 50, // process in batches — do not return thousands at once
    });
  }

  /**
   * Marks a worklist push as synced (or failed) — called by the agent
   * after it writes the worklist entry to local Orthanc.
   */
  async markMwlResult(
    orderId: string,
    clinicId: string,
    success: boolean,
  ): Promise<void> {
    const order = await this.orderRepo.findOne({
      where: { id: orderId, clinicId },
    });
    if (!order) return;

    await this.orderRepo.update(orderId, {
      mwlSyncStatus: success ? mwl_sync_status.SYNCED : mwl_sync_status.FAILED,
      lastMwlSyncAt: new Date(),
      ...(success ? {} : { mwlRetryCount: () => '"mwl_retry_count" + 1' }),
    });
  }

  /**
   * Called by the agent when Orthanc signals a study is stable (StableStudy).
   * This replaces the direct Lua-script-to-Shiffa webhook approach.
   * Validates the per-clinic secret, then delegates to the same upsert logic
   * previously handled by OrthancGatewayService.handleStableStudy().
   */
  async handleStudyReady(
    clinicId: string,
    providedSecret: string,
    studyInstanceUid: string,
    accessionNumber: string,
    documentId?: string,
  ): Promise<void> {
    // 1. Validate the per-clinic secret
    await this.verifyAgentSecret(clinicId, providedSecret);

    // 2. Find the order — accessionNumber is globally unique (UNIQUE constraint),
    // so we only filter by it. We then verify the clinic is associated.
    const order = await this.orderRepo.findOne({
      where: { accessionNumber },
      relations: ['patient'],
    });
    if (!order) {
      this.logger.warn(
        `No order for accession ${accessionNumber} at clinic ${clinicId}`,
      );
      return;
    }
    // Security: make sure this agent's clinic is actually associated with the order
    const associatedClinicIds = [
      order.clinicId,
      order.destinationClinicId,
      order.orderingClinicId,
    ].filter(Boolean);
    if (
      associatedClinicIds.length > 0 &&
      !associatedClinicIds.includes(clinicId)
    ) {
      this.logger.warn(
        `Clinic ${clinicId} is not associated with order ${accessionNumber}`,
      );
      return;
    }

    // 3. Upsert RadiologyResult (idempotent — safe for retries)
    await this.resultRepo.upsert(
      {
        orderId: order.id,
        dicomStudyInstanceUid: studyInstanceUid,
        studyDate: new Date(),
        ...(documentId ? { resultDocumentId: documentId } : {}),
      },
      ['orderId'],
    );

    // 4. Patch the uploaded document with patientId, branchId, and uploaderId from the order
    // so the DocumentAccessGuard's fallback works for radiologists (either via branch staff or direct owner).
    if (
      documentId &&
      (order.patientId || order.branchId || order.requesterId)
    ) {
      await this.docRepo.update(documentId, {
        ...(order.patientId ? { patientId: order.patientId } : {}),
        ...(order.patient?.userId ? { userId: order.patient.userId } : {}),
        ...(order.branchId ? { branchId: order.branchId } : {}),
        ...(order.requesterId ? { uploaderId: order.requesterId } : {}),
      });
    }

    // 5. Advance order status → RESULT_READY (images received, radiologist can now read)
    await this.orderRepo.update(order.id, {
      status: ancillary_order_status.RESULT_READY,
    });

    this.logger.log(
      `Study ${studyInstanceUid} ready for order ${accessionNumber} (clinic ${clinicId}) → RESULT_READY`,
    );
  }

  /**
   * Helper to verify agent secrets securely.
   */
  async verifyAgentSecret(
    clinicId: string,
    providedSecret: string,
  ): Promise<void> {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    const storedSecret = clinic?.facilityConfig?.dicomWebhookSecret;

    if (!storedSecret) throw new UnauthorizedException('Clinic not configured');

    const expected = Buffer.from(storedSecret);
    const provided = Buffer.from(providedSecret || '');
    if (
      expected.length !== provided.length ||
      !crypto.timingSafeEqual(expected, provided)
    ) {
      throw new UnauthorizedException('Invalid agent secret');
    }
  }

  /**
   * Agent heartbeat — records liveness.
   * The fleet dashboard uses agentLastHeartbeatAt to show online/offline status.
   */
  async recordHeartbeat(
    clinicId: string,
    providedSecret: string,
  ): Promise<void> {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    const storedSecret: string | undefined =
      clinic?.facilityConfig?.dicomWebhookSecret;
    if (!storedSecret) return;

    const expected = Buffer.from(storedSecret);
    const provided = Buffer.from(providedSecret || '');
    if (
      expected.length !== provided.length ||
      !crypto.timingSafeEqual(expected, provided)
    )
      return;

    await this.clinicRepo.update(clinicId, {
      facilityConfig: {
        ...(clinic.facilityConfig ?? {}),
        agentLastHeartbeatAt: new Date().toISOString(),
        agentStatus: 'ACTIVE',
      } as Record<string, any>,
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FLEET DASHBOARD
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Returns all radiology centers with their live connectivity status.
   * Used by the internal admin fleet dashboard.
   */
  async getFleetStatus(): Promise<
    {
      clinicId: string;
      name: string;
      status: 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'PENDING';
      lastHeartbeatAt: string | null;
      minutesSinceLastHeartbeat: number | null;
    }[]
  > {
    const clinics = await this.clinicRepo.find({
      where: { facilityType: FacilityType.RADIOLOGY },
      select: ['id', 'name', 'facilityConfig'],
    });

    const now = Date.now();
    return clinics.map((c) => {
      const lastBeat = c.facilityConfig?.agentLastHeartbeatAt
        ? new Date(c.facilityConfig.agentLastHeartbeatAt).getTime()
        : null;
      const minutesAgo = lastBeat
        ? Math.floor((now - lastBeat) / 60_000)
        : null;
      const agentStatus = c.facilityConfig?.agentStatus ?? 'PENDING';

      let status: 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'PENDING';
      if (agentStatus === 'PENDING') status = 'PENDING';
      else if (minutesAgo === null || minutesAgo > 15) status = 'OFFLINE';
      else if (minutesAgo > 3)
        status = 'DEGRADED'; // heartbeat late
      else status = 'ONLINE';

      return {
        clinicId: c.id,
        name: c.name,
        status,
        lastHeartbeatAt: c.facilityConfig?.agentLastHeartbeatAt ?? null,
        minutesSinceLastHeartbeat: minutesAgo,
      };
    });
  }
}
