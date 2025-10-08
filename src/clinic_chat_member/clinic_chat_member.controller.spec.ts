import { Test, TestingModule } from '@nestjs/testing';
import { ClinicChatMemberController } from './clinic_chat_member.controller';

describe('ClinicChatMemberController', () => {
  let controller: ClinicChatMemberController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClinicChatMemberController],
    }).compile();

    controller = module.get<ClinicChatMemberController>(ClinicChatMemberController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
