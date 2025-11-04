import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { ParticipantRole, ParticipantType } from 'src/common/enum/all.enum';

export class CreateConversationParticipantDto {
    @IsUUID()
    @IsNotEmpty()
    conversationId: string;

    @IsUUID()
    @IsNotEmpty()
    participantId: string;

    @IsEnum(ParticipantType)
    @IsNotEmpty()
    participantType: ParticipantType;

    @IsEnum(ParticipantRole)
    @IsOptional()
    role?: ParticipantRole;

    @IsBoolean()
    @IsOptional()
    isTyping?: boolean;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;

    @IsDateString()
    @IsOptional()
    lastReadAt?: string;

    @IsDateString()
    @IsOptional()
    lastSeenAt?: string;

    @IsBoolean()
    @IsOptional()
    notificationsEnabled?: boolean;
}


