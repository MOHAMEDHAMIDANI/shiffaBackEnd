import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { MessageType, ParticipantType } from 'src/common/enum/all.enum';

export class CreateMessageDto {
    @IsUUID()
    @IsNotEmpty()
    conversationId: string;

    @IsUUID()
    @IsNotEmpty()
    senderId: string;

    @IsEnum(ParticipantType)
    @IsNotEmpty()
    senderType: ParticipantType;

    @IsString()
    @IsNotEmpty()
    content: string;

    @IsEnum(MessageType)
    @IsOptional()
    messageType?: MessageType;

    @IsOptional()
    attachments?: Array<{ url: string; fileName: string; fileSize: number; mimeType: string; }>;

    @IsUUID()
    @IsOptional()
    replyToId?: string;

    @IsBoolean()
    @IsOptional()
    isEdited?: boolean;

    @IsBoolean()
    @IsOptional()
    isDeleted?: boolean;

    @IsBoolean()
    @IsOptional()
    isPinned?: boolean;

    @IsDateString()
    @IsOptional()
    editedAt?: string;

    @IsDateString()
    @IsOptional()
    deletedAt?: string;
}


