import { IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { OnboardingTrack } from 'src/common/enum/all.enum';

export class InitOnboardingDto {
  @IsEnum(OnboardingTrack)
  track: OnboardingTrack;

  @IsOptional()
  @IsUUID()
  clinicId?: string;
}

export class CompleteStepDto {
  @IsString()
  completedStep: string;
}
