import { PartialType } from '@nestjs/swagger';
import { CreateVideoConsultationDto } from './create-video_consultation.dto';

export class UpdateVideoConsultationDto extends PartialType(
  CreateVideoConsultationDto,
) {}
