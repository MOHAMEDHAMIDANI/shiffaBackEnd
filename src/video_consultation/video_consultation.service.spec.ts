import { Test, TestingModule } from '@nestjs/testing';
import { VideoConsultationService } from './video_consultation.service';

describe('VideoConsultationService', () => {
  let service: VideoConsultationService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [VideoConsultationService],
    }).compile();

    service = module.get<VideoConsultationService>(VideoConsultationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
