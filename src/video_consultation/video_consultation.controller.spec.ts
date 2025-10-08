import { Test, TestingModule } from '@nestjs/testing';
import { VideoConsultationController } from './video_consultation.controller';

describe('VideoConsultationController', () => {
  let controller: VideoConsultationController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [VideoConsultationController],
    }).compile();

    controller = module.get<VideoConsultationController>(VideoConsultationController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
