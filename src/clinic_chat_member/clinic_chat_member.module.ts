import { Module } from '@nestjs/common';
import { ClinicChatMemberController } from './clinic_chat_member.controller';
import { ClinicChatMemberService } from './clinic_chat_member.service';

@Module({
  controllers: [ClinicChatMemberController],
  providers: [ClinicChatMemberService]
})
export class ClinicChatMemberModule {}
