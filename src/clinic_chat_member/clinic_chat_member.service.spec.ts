import { Test, TestingModule } from '@nestjs/testing';
import { ClinicChatMemberService } from './clinic_chat_member.service';

describe('ClinicChatMemberService', () => {
  let service: ClinicChatMemberService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ClinicChatMemberService],
    }).compile();

    service = module.get<ClinicChatMemberService>(ClinicChatMemberService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
