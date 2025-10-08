import { Test, TestingModule } from '@nestjs/testing';
import { ClinicChatRoomService } from './clinic_chat_room.service';

describe('ClinicChatRoomService', () => {
  let service: ClinicChatRoomService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ClinicChatRoomService],
    }).compile();

    service = module.get<ClinicChatRoomService>(ClinicChatRoomService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
