import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { queue_entry_type } from 'src/common/enum/all.enum';

export class JoinQueueDto {
  @ApiPropertyOptional({ description: 'Queue session ID (if known)' })
  @IsUUID()
  @IsOptional()
  queueSessionId?: string;

  @ApiPropertyOptional({ description: 'Doctor UUID (if session not provided)' })
  @IsUUID()
  @IsOptional()
  doctorId?: string;

  @ApiPropertyOptional({ description: 'Branch UUID (if session not provided)' })
  @IsUUID()
  @IsOptional()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Date (defaults to today)' })
  @IsString()
  @IsOptional()
  date?: string;

  @ApiPropertyOptional({ description: 'Patient UUID' })
  @IsUUID()
  @IsOptional()
  patientId?: string;

  @ApiPropertyOptional({
    description: 'Appointment UUID (links appointment to queue)',
  })
  @IsUUID()
  @IsOptional()
  appointmentId?: string;

  @ApiPropertyOptional({ description: 'Priority category UUID' })
  @IsUUID()
  @IsOptional()
  priorityCategoryId?: string;

  @ApiPropertyOptional({ description: 'Walk-in patient name' })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  patientName?: string;

  /** Walk-in first name (preferred over splitting patientName). */
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(60)
  patientFirstName?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(60)
  patientLastName?: string;

  @ApiPropertyOptional({ description: 'Walk-in patient phone' })
  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  patientPhone?: string;

  @ApiPropertyOptional({ description: 'Walk-in patient birth date' })
  @IsString()
  @IsOptional()
  patientBirthDate?: string;

  @ApiProperty({
    description: 'How the patient joined',
    enum: queue_entry_type,
  })
  @IsEnum(queue_entry_type)
  @IsNotEmpty()
  entryType: queue_entry_type;

  @ApiPropertyOptional({ description: 'Notes' })
  @IsString()
  @IsOptional()
  notes?: string;
}

export class OnlineJoinQueueDto extends JoinQueueDto {
  @ApiPropertyOptional({
    description: 'Always true for online join',
    default: true,
  })
  @IsBoolean()
  @IsOptional()
  isOnlineJoin?: boolean = true;
}
