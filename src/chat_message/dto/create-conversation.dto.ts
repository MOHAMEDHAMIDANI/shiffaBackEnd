import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ConversationType } from 'src/common/enum/all.enum';

export class CreateConversationDto {
    @IsEnum(ConversationType)
    @IsNotEmpty()
    type: ConversationType;

    @IsUUID()
    @IsOptional()
    clinicId?: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    name?: string;

    @IsString()
    @IsOptional()
    description?: string;

    @IsBoolean()
    @IsOptional()
    isGroup?: boolean;

    @IsBoolean()
    @IsOptional()
    isClinicStaffOnly?: boolean;

    @IsUUID()
    @IsOptional()
    appointmentId?: string;

    @IsUUID()
    @IsOptional()
    createdBy?: string;

    @IsDateString()
    @IsOptional()
    lastMessageAt?: string;
}


