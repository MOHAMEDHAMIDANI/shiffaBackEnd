import { Test, TestingModule } from '@nestjs/testing';
import { ClinicChatMessageController } from './clinic_chat_message.controller';

describe('ClinicChatMessageController', () => {
  let controller: ClinicChatMessageController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClinicChatMessageController],
    }).compile();

    controller = module.get<ClinicChatMessageController>(ClinicChatMessageController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
