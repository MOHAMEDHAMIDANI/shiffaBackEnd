import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { ConversationEntity } from './entity/conversation.entity';
import { ConversationParticipantEntity } from './entity/conversation_participant.entity';
import { MessageEntity } from './entity/message.entity';
import { MessageReadReceiptEntity } from './entity/message_read_receipt.entity';
import { FileAttachmentEntity } from './entity/file_attachment.entity';
import { TypingIndicatorEntity } from './entity/typing_indicator.entity';
import { ConversationController } from './conversation.controller';
import { MessageController } from './message.controller';
import { TypingIndicatorController } from './typing_indicator.controller';
import { ConversationService } from './conversation.service';
import { MessageService } from './message.service';
import { TypingIndicatorService } from './typing_indicator.service';
import { ChatGateway } from './chat.gateway';
import { ChatEventsListener } from './chat-events.listener';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientClinicEntity } from 'src/patient/entity/patient-clinic.entity';
import { PatientDoctorEntity } from 'src/patient/entity/patient-doctor.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { ChatController } from './chat.controller';

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      ConversationEntity,
      ConversationParticipantEntity,
      MessageEntity,
      MessageReadReceiptEntity,
      FileAttachmentEntity,
      TypingIndicatorEntity,
      ClinicEntity,
      ClinicBranchEntity,
      UserEntity,
      PatientEntity,
      PatientClinicEntity,
      PatientDoctorEntity,
      DoctorEntity,
      DoctorBranchAssociationEntity,
      MedicalDocumentEntity,
    ]),
  ],
  controllers: [
    ConversationController,
    MessageController,
    TypingIndicatorController,
    ChatController,
  ],
  providers: [
    ConversationService,
    MessageService,
    TypingIndicatorService,
    ChatGateway,
    ChatEventsListener,
  ],
  exports: [ConversationService, MessageService, TypingIndicatorService],
})
export class ChatSystemModule {}
