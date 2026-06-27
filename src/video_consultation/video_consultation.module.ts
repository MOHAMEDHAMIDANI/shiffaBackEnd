import { Module } from '@nestjs/common';
import { VideoConsultationController } from './video_consultation.controller';
import { VideoConsultationService } from './video_consultation.service';

@Module({
  controllers: [VideoConsultationController],
  providers: [VideoConsultationService],
})
export class VideoConsultationModule {}
