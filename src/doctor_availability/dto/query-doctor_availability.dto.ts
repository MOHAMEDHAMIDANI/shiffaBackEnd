import { IsArray, IsDateString, IsOptional, IsUUID } from 'class-validator';

export class QueryDoctorAvailabilityDto {
  @IsDateString()
  startDateTime: string;

  @IsDateString()
  endDateTime: string;

  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  branchIds?: string[];
}
