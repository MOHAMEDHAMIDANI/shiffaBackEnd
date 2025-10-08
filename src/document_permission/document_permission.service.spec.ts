import { Test, TestingModule } from '@nestjs/testing';
import { DocumentPermissionService } from './document_permission.service';

describe('DocumentPermissionService', () => {
  let service: DocumentPermissionService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DocumentPermissionService],
    }).compile();

    service = module.get<DocumentPermissionService>(DocumentPermissionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
