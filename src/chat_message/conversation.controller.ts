import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { ConversationService } from './conversation.service';
import { ParticipantRole, ParticipantType } from 'src/common/enum/all.enum';

@Controller('conversations')
@UseGuards(AuthGuard)
export class ConversationController {
  constructor(private readonly conversationService: ConversationService) {}

  @Get()
  async getUserConversations(
    @Query('userId') userId: string,
    @Query('userType') userType: ParticipantType,
  ) {
    if (!userId || !userType) {
      throw new BadRequestException('userId and userType are required');
    }
    return this.conversationService.getUserConversations(userId, userType);
  }

  @Get(':id')
  async getConversation(@Param('id') id: string) {
    return this.conversationService.getConversation(id);
  }

  @Post('clinic-staff')
  async createClinicStaffChat(
    @Body() dto: { clinicId: string; createdBy: string },
  ) {
    if (!dto?.clinicId || !dto?.createdBy) {
      throw new BadRequestException('clinicId and createdBy are required');
    }
    return this.conversationService.createClinicStaffChat({
      clinicId: dto.clinicId,
      createdBy: dto.createdBy,
    });
  }

  @Post('branch-staff')
  async createBranchStaffChat(
    @Body() dto: { branchId: string; createdBy: string },
  ) {
    if (!dto?.branchId || !dto?.createdBy) {
      throw new BadRequestException('branchId and createdBy are required');
    }
    return this.conversationService.createBranchStaffChat({
      branchId: dto.branchId,
      createdBy: dto.createdBy,
    });
  }

  @Post('patient-doctor')
  async getOrCreatePatientDoctorChat(
    @Body() dto: { patientId: string; doctorId: string; createdBy: string },
  ) {
    if (!dto?.patientId || !dto?.doctorId || !dto?.createdBy) {
      throw new BadRequestException(
        'patientId, doctorId and createdBy are required',
      );
    }
    return this.conversationService.ensurePatientDoctorPair(
      dto.patientId,
      dto.doctorId,
      dto.createdBy,
    );
  }

  @Post('clinic-doctor')
  async getOrCreateClinicDoctorChat(
    @Body()
    dto: {
      clinicManagerId: string;
      doctorUserId: string;
      createdBy: string;
    },
  ) {
    if (!dto?.clinicManagerId || !dto?.doctorUserId || !dto?.createdBy) {
      throw new BadRequestException(
        'clinicManagerId, doctorUserId and createdBy are required',
      );
    }
    return this.conversationService.getOrCreateClinicDoctorConversation(
      dto.clinicManagerId,
      dto.doctorUserId,
      dto.createdBy,
    );
  }

  @Post('clinic-patient')
  async getOrCreateClinicPatientChat(
    @Body()
    dto: {
      clinicManagerId: string;
      patientUserId: string;
      createdBy: string;
    },
  ) {
    if (!dto?.clinicManagerId || !dto?.patientUserId || !dto?.createdBy) {
      throw new BadRequestException(
        'clinicManagerId, patientUserId and createdBy are required',
      );
    }
    return this.conversationService.getOrCreateClinicPatientConversation(
      dto.clinicManagerId,
      dto.patientUserId,
      dto.createdBy,
    );
  }

  @Post('clinic-staff-1on1')
  async getOrCreateClinicStaff1on1Chat(
    @Body()
    dto: {
      clinicManagerId: string;
      staffUserId: string;
      createdBy: string;
    },
  ) {
    if (!dto?.clinicManagerId || !dto?.staffUserId || !dto?.createdBy) {
      throw new BadRequestException(
        'clinicManagerId, staffUserId and createdBy are required',
      );
    }
    return this.conversationService.getOrCreateClinicStaff1on1Conversation(
      dto.clinicManagerId,
      dto.staffUserId,
      dto.createdBy,
    );
  }

  @Post(':id/participants')
  async addParticipant(
    @Param('id') conversationId: string,
    @Body()
    dto: {
      participantId: string;
      participantType: ParticipantType;
      role?: ParticipantRole;
      canLeave?: boolean;
      isAutoAdded?: boolean;
    },
  ) {
    if (!dto?.participantId || !dto?.participantType) {
      throw new BadRequestException(
        'participantId and participantType are required',
      );
    }

    return this.conversationService.addParticipant({
      conversationId,
      participantId: dto.participantId,
      participantType: dto.participantType,
      role: dto.role,
      canLeave: dto.canLeave,
      isAutoAdded: dto.isAutoAdded,
    });
  }

  @Post(':id/pin')
  async togglePin(
    @Param('id') conversationId: string,
    @Body() dto: { userId: string; userType: ParticipantType },
  ) {
    if (!dto?.userId || !dto?.userType) {
      throw new BadRequestException('userId and userType are required');
    }
    await this.conversationService.togglePin(
      conversationId,
      dto.userId,
      dto.userType,
    );
    return { success: true };
  }

  @Post(':id/mute')
  async toggleMute(
    @Param('id') conversationId: string,
    @Body()
    dto: { userId: string; userType: ParticipantType; muteUntil?: string },
  ) {
    if (!dto?.userId || !dto?.userType) {
      throw new BadRequestException('userId and userType are required');
    }

    await this.conversationService.toggleMute(
      conversationId,
      dto.userId,
      dto.userType,
      dto.muteUntil ? new Date(dto.muteUntil) : undefined,
    );

    return { success: true };
  }

  @Delete(':id/leave')
  async leaveConversation(
    @Param('id') conversationId: string,
    @Body() dto: { userId: string; userType: ParticipantType },
  ) {
    if (!dto?.userId || !dto?.userType) {
      throw new BadRequestException('userId and userType are required');
    }
    await this.conversationService.leaveConversation(
      conversationId,
      dto.userId,
      dto.userType,
    );
    return { success: true };
  }
}
