import { PartialType } from '@nestjs/swagger';
import { CreateDocumentPermissionDto } from './create-document_permission.dto';

export class UpdateDocumentPermissionDto extends PartialType(
  CreateDocumentPermissionDto,
) {}
