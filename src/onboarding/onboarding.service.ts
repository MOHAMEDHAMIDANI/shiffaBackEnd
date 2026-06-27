import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OnboardingProgressEntity } from './entity/onboarding_progress.entity';
import { OnboardingTrack } from 'src/common/enum/all.enum';

const TRACKS: Record<OnboardingTrack, string[]> = {
  OWNER: [
    'NAVIGATE_CLINIC',
    'CREATE_CLINIC',
    'EDIT_CLINIC_INFO',
    'MANAGE_BRANCHES',
    'DELETE_CLINIC_INFO',
    'NAVIGATE_DASHBOARD',
    'SWITCH_CLINIC_DOCTOR',
    'NAVIGATE_DOCTORS',
    'ADD_DOCTOR_BTN',
    'NAVIGATE_STAFF',
    'ADD_STAFF_BTN',
    'STAFF_TABS_EXPLORE',
    'NAVIGATE_AVAILABILITY',
    'AVAILABILITY_TAB_TRIGGER',
    'ADD_SLOT_BTN',
    'NAVIGATE_PATIENTS',
    'PATIENT_TYPE_TABS',
    'CREATE_PATIENT_BTN',
    'NAVIGATE_APPOINTMENTS',
    'APPOINTMENT_DR_SELECT',
    'CALENDAR_DAY_VIEW',
    'BOOK_APPOINTMENT_BTN',
    'BLOCK_APPOINTMENT',
    'NAVIGATE_QUEUE',
    'QUEUE_DR_SELECT_STEP',
    'OPEN_SESSION',
    'ADD_WALKIN',
    'QUEUE_SETTINGS',
    'QUEUE_TABS_INFO',
    'NAVIGATE_BILLING',
    'BILLING_SETTINGS_BTN',
    'ADD_ACT',
    'ADD_INSURANCE',
    'CORPORATE_MGMT_STEP',
    'CREATE_INVOICE',
    'INVOICE_ADD_ACT',
    'INVOICE_DRAFT_INFO',
    'FINANCE_REPORTS_INFO',
    'ONBOARDING_COMPLETE',
  ],
  DOCTOR: [
    'NAVIGATE_DASHBOARD',
    'SWITCH_CLINIC_DOCTOR',
    'NAVIGATE_PATIENTS',
    'PATIENT_TYPE_TABS',
    'CREATE_PATIENT_BTN',
    'NAVIGATE_APPOINTMENTS',
    'NAVIGATE_AVAILABILITY',
    'NAVIGATE_PATIENTS',
    'PATIENT_TYPE_TABS',
    'CREATE_PATIENT_BTN',
    'NAVIGATE_APPOINTMENTS',
    'CALENDAR_DAY_VIEW',
    'BOOK_APPOINTMENT_BTN',
    'BLOCK_APPOINTMENT',
    'NAVIGATE_QUEUE',
    'OPEN_SESSION',
    'ADD_WALKIN',
    'QUEUE_TABS_INFO',
    'CALENDAR_DAY_VIEW',
    'BOOK_APPOINTMENT_BTN',
    'BLOCK_APPOINTMENT',
    'NAVIGATE_QUEUE',
    'QUEUE_DR_SELECT_STEP',
    'OPEN_SESSION',
    'ADD_WALKIN',
    'QUEUE_SETTINGS',
    'QUEUE_TABS_INFO',
    'NAVIGATE_BILLING',
    'CREATE_INVOICE',
    'INVOICE_ADD_ACT',
    'INVOICE_DRAFT_INFO',
    'FINANCE_REPORTS_INFO',
    'ONBOARDING_COMPLETE',
  ],
  STAFF: [
    'NAVIGATE_CLINIC',
    'CREATE_CLINIC',
    'EDIT_CLINIC_INFO',
    'MANAGE_BRANCHES',
    'DELETE_CLINIC_INFO',
    'NAVIGATE_DASHBOARD',
    'SWITCH_CLINIC_DOCTOR',
    'NAVIGATE_DOCTORS',
    'ADD_DOCTOR_BTN',
    'NAVIGATE_STAFF',
    'ADD_STAFF_BTN',
    'STAFF_TABS_EXPLORE',
    'NAVIGATE_AVAILABILITY',
    'AVAILABILITY_TAB_TRIGGER',
    'ADD_SLOT_BTN',
    'NAVIGATE_PATIENTS',
    'PATIENT_TYPE_TABS',
    'CREATE_PATIENT_BTN',
    'NAVIGATE_APPOINTMENTS',
    'APPOINTMENT_DR_SELECT',
    'CALENDAR_DAY_VIEW',
    'BOOK_APPOINTMENT_BTN',
    'BLOCK_APPOINTMENT',
    'NAVIGATE_QUEUE',
    'QUEUE_DR_SELECT_STEP',
    'OPEN_SESSION',
    'ADD_WALKIN',
    'QUEUE_SETTINGS',
    'QUEUE_TABS_INFO',
    'NAVIGATE_BILLING',
    'BILLING_SETTINGS_BTN',
    'ADD_ACT',
    'ADD_INSURANCE',
    'CORPORATE_MGMT_STEP',
    'CREATE_INVOICE',
    'INVOICE_ADD_ACT',
    'INVOICE_DRAFT_INFO',
    'FINANCE_REPORTS_INFO',
    'ONBOARDING_COMPLETE',
  ],
  SOLO: [
    'NAVIGATE_CLINIC',
    'CREATE_CLINIC',
    'EDIT_CLINIC_INFO',
    'MANAGE_BRANCHES',
    'DELETE_CLINIC_INFO',
    'NAVIGATE_DASHBOARD',
    'SWITCH_CLINIC_DOCTOR',
    'NAVIGATE_PATIENTS',
    'PATIENT_TYPE_TABS',
    'CREATE_PATIENT_BTN',
    'NAVIGATE_APPOINTMENTS',
    'CALENDAR_DAY_VIEW',
    'BOOK_APPOINTMENT_BTN',
    'BLOCK_APPOINTMENT',
    'NAVIGATE_QUEUE',
    'OPEN_SESSION',
    'ADD_WALKIN',
    'QUEUE_SETTINGS',
    'QUEUE_TABS_INFO',
    'NAVIGATE_BILLING',
    'BILLING_SETTINGS_BTN',
    'ADD_ACT',
    'ADD_INSURANCE',
    'CORPORATE_MGMT_STEP',
    'CREATE_INVOICE',
    'INVOICE_ADD_ACT',
    'INVOICE_DRAFT_INFO',
    'FINANCE_REPORTS_INFO',
    'ONBOARDING_COMPLETE',
  ],
};

@Injectable()
export class OnboardingService {
  constructor(
    @InjectRepository(OnboardingProgressEntity)
    private readonly progressRepo: Repository<OnboardingProgressEntity>,
  ) {}

  /** Called on first login. Creates progress record for the correct track. */
  async initializeForUser(
    userId: string,
    track: OnboardingTrack,
    clinicId?: string,
  ): Promise<OnboardingProgressEntity> {
    const existing = await this.progressRepo.findOne({ where: { userId } });
    if (existing) return existing;

    const steps = TRACKS[track];
    const progress = this.progressRepo.create({
      userId,
      clinicId: clinicId ?? null,
      track,
      completedSteps: [],
      currentStep: steps[0],
      isComplete: false,
    });
    return this.progressRepo.save(progress);
  }

  async getProgress(userId: string) {
    const progress = await this.progressRepo.findOne({ where: { userId } });
    if (!progress) return null;

    const steps = TRACKS[progress.track] || [];
    const totalSteps = steps.length;
    const completedCount = progress.completedSteps
      ? progress.completedSteps.length
      : 0;
    const percentComplete =
      totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;

    return {
      ...progress,
      totalSteps,
      percentComplete,
    };
  }

  async advance(
    userId: string,
    step: string,
  ): Promise<OnboardingProgressEntity> {
    const progress = await this.progressRepo.findOne({ where: { userId } });
    if (!progress) throw new NotFoundException('Onboarding progress not found');

    const completed = progress.completedSteps || [];
    if (completed.includes(step)) return progress; // Already done

    const steps = TRACKS[progress.track] || [];

    // Add to completed steps anyway to keep track
    progress.completedSteps = [...completed, step];

    const stepIndex = steps.indexOf(step);

    // If we find the step in the track, move to the next one defined in the track
    if (stepIndex >= 0) {
      const nextStep =
        stepIndex < steps.length - 1 ? steps[stepIndex + 1] : null;
      progress.currentStep = nextStep;

      if (!nextStep) {
        progress.isComplete = true;
        progress.completedAt = new Date();
      }
    } else {
      // If the step is NOT in the track (e.g. out of order or optional step),
      // we don't move the currentStep. The frontend will likely trigger the "correct" step next.
      // This prevents "skipping" a step in the sequence if a middle-ware step is triggered.
      console.warn(
        `Step ${step} not found in track ${progress.track}. Progress remains at ${progress.currentStep}`,
      );
    }

    return this.progressRepo.save(progress);
  }

  async skipOnboarding(userId: string): Promise<OnboardingProgressEntity> {
    const progress = await this.progressRepo.findOne({ where: { userId } });
    if (!progress) throw new NotFoundException('Onboarding progress not found');
    progress.isSkipped = true;
    progress.isComplete = true;
    progress.completedAt = new Date();
    return this.progressRepo.save(progress);
  }

  async resetOnboarding(userId: string): Promise<void> {
    // Admin operation to reset a user's progress
    await this.progressRepo.delete({ userId });
  }

  async linkClinic(userId: string, clinicId: string): Promise<void> {
    await this.progressRepo.update({ userId }, { clinicId });
  }
}
