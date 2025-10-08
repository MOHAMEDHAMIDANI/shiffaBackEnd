import { Test, TestingModule } from '@nestjs/testing';
import { DocumentPermissionController } from './document_permission.controller';

describe('DocumentPermissionController', () => {
  let controller: DocumentPermissionController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DocumentPermissionController],
    }).compile();

    controller = module.get<DocumentPermissionController>(DocumentPermissionController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
