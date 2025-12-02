import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RespondJoinRequestDto {
  @IsBoolean()
  @IsNotEmpty()
  approve: boolean;

  @IsOptional()
  @IsString()
  rejectionReason?: string;
}
