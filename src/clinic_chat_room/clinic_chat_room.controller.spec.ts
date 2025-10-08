import { Test, TestingModule } from '@nestjs/testing';
import { ClinicChatRoomController } from './clinic_chat_room.controller';

describe('ClinicChatRoomController', () => {
  let controller: ClinicChatRoomController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClinicChatRoomController],
    }).compile();

    controller = module.get<ClinicChatRoomController>(ClinicChatRoomController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
