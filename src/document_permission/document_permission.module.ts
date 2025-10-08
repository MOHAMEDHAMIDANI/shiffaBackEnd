import { Module } from '@nestjs/common';
import { DocumentPermissionController } from './document_permission.controller';
import { DocumentPermissionService } from './document_permission.service';

@Module({
  controllers: [DocumentPermissionController],
  providers: [DocumentPermissionService]
})
export class DocumentPermissionModule {}
