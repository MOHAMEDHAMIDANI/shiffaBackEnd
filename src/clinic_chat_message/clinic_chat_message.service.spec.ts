import { Test, TestingModule } from '@nestjs/testing';
import { ClinicChatMessageService } from './clinic_chat_message.service';

describe('ClinicChatMessageService', () => {
  let service: ClinicChatMessageService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ClinicChatMessageService],
    }).compile();

    service = module.get<ClinicChatMessageService>(ClinicChatMessageService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
