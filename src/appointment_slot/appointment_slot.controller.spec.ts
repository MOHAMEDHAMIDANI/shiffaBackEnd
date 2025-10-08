import { Test, TestingModule } from '@nestjs/testing';
import { AppointmentSlotController } from './appointment_slot.controller';

describe('AppointmentSlotController', () => {
  let controller: AppointmentSlotController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AppointmentSlotController],
    }).compile();

    controller = module.get<AppointmentSlotController>(AppointmentSlotController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
