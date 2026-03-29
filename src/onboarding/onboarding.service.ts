import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OnboardingProgressEntity } from './entity/onboarding_progress.entity';
import { OnboardingTrack } from 'src/common/enum/all.enum';

const TRACKS: Record<OnboardingTrack, string[]> = {
  OWNER_FULL: [
    'CREATE_CLINIC', 'CLINIC_INFO', 'CLINIC_SUBMIT', 'NAVIGATE_DOCTORS',
    'CREATE_DOCTOR', 'DOCTOR_INFO', 'ASSIGN_DOCTOR_BRANCH', 'DOCTOR_SUBMIT',
    'NAVIGATE_STAFF', 'CREATE_STAFF', 'STAFF_ROLE_ASSIGN', 'STAFF_SUBMIT',
    'NAVIGATE_PATIENTS', 'CREATE_PATIENT', 'PATIENT_ACCOUNT_CHOICE', 'PATIENT_INFO',
    'PATIENT_SUBMIT', 'PATIENT_ATTACH_FILE', 'PATIENT_ADD_NOTE', 'PATIENT_EXPLORE',
    'ONBOARDING_COMPLETE',
  ],
  BRANCH_MGR: [
    'NAVIGATE_DOCTORS', 'CREATE_DOCTOR', 'DOCTOR_INFO', 'ASSIGN_DOCTOR_BRANCH',
    'DOCTOR_SUBMIT', 'NAVIGATE_STAFF', 'CREATE_STAFF', 'STAFF_ROLE_ASSIGN',
    'STAFF_SUBMIT', 'NAVIGATE_PATIENTS', 'CREATE_PATIENT', 'PATIENT_INFO',
    'PATIENT_SUBMIT', 'PATIENT_ATTACH_FILE', 'ONBOARDING_COMPLETE',
  ],
  DOCTOR: [
    'NAVIGATE_PATIENTS', 'CREATE_PATIENT', 'PATIENT_INFO', 'PATIENT_SUBMIT',
    'PATIENT_ATTACH_FILE', 'PATIENT_ADD_NOTE', 'PATIENT_EXPLORE', 'ONBOARDING_COMPLETE',
  ],
  STAFF: [
    'NAVIGATE_PATIENTS', 'CREATE_PATIENT', 'PATIENT_ACCOUNT_CHOICE', 'PATIENT_INFO',
    'PATIENT_SUBMIT', 'PATIENT_ATTACH_FILE', 'PATIENT_EXPLORE', 'ONBOARDING_COMPLETE',
  ],
  SOLO: [
    'CREATE_CLINIC', 'CLINIC_INFO', 'CLINIC_SUBMIT', 'NAVIGATE_PATIENTS',
    'CREATE_PATIENT', 'PATIENT_INFO', 'PATIENT_SUBMIT', 'PATIENT_ATTACH_FILE',
    'PATIENT_ADD_NOTE', 'ONBOARDING_COMPLETE',
  ],
};

@Injectable()
export class OnboardingService {
  constructor(
    @InjectRepository(OnboardingProgressEntity)
    private readonly progressRepo: Repository<OnboardingProgressEntity>,
  ) {}

  /** Called on first login. Creates progress record for the correct track. */
  async initializeForUser(userId: string, track: OnboardingTrack, clinicId?: string): Promise<OnboardingProgressEntity> {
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
    const completedCount = progress.completedSteps ? progress.completedSteps.length : 0;
    const percentComplete = totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;

    return {
      ...progress,
      totalSteps,
      percentComplete,
    };
  }

  async advance(userId: string, step: string): Promise<OnboardingProgressEntity> {
    const progress = await this.progressRepo.findOne({ where: { userId } });
    if (!progress) throw new NotFoundException('Onboarding progress not found');

    const completed = progress.completedSteps || [];
    if (completed.includes(step)) return progress; // Already done

    const steps = TRACKS[progress.track] || [];
    progress.completedSteps = [...completed, step];

    const stepIndex = steps.indexOf(step);
    // Find next step in the track definition
    const nextStep = stepIndex >= 0 && stepIndex < steps.length - 1 ? steps[stepIndex + 1] : null;
    
    progress.currentStep = nextStep;

    if (!nextStep) {
      progress.isComplete = true;
      progress.completedAt = new Date();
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
