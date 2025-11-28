import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ReviewDoctorLeaveRequestDto {
  @IsString()
  @IsOptional()
  @MaxLength(500)
  rejectionReason?: string;
}
