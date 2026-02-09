import { PartialType } from '@nestjs/swagger';
import { CreatePrescriptionTemplateDto } from './create-prescription_template.dto';

export class UpdatePrescriptionTemplateDto extends PartialType(
  CreatePrescriptionTemplateDto,
) {}
