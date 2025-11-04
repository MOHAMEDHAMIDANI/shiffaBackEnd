import { IsDateString, IsEnum, IsNotEmpty, IsUUID } from 'class-validator';
import { ParticipantType } from 'src/common/enum/all.enum';

export class CreateMessageReadReceiptDto {
    @IsUUID()
    @IsNotEmpty()
    messageId: string;

    @IsUUID()
    @IsNotEmpty()
    participantId: string;

    @IsEnum(ParticipantType)
    @IsNotEmpty()
    participantType: ParticipantType;

    @IsDateString()
    @IsNotEmpty()
    readAt: string;
}


