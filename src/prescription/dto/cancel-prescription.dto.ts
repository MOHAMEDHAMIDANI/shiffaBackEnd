import { IsOptional, IsString } from 'class-validator';

export class CancelPrescriptionDto {
  @IsString()
  @IsOptional()
  reason?: string;
}
