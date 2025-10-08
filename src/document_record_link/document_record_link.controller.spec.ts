import { Test, TestingModule } from '@nestjs/testing';
import { DocumentRecordLinkController } from './document_record_link.controller';

describe('DocumentRecordLinkController', () => {
  let controller: DocumentRecordLinkController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DocumentRecordLinkController],
    }).compile();

    controller = module.get<DocumentRecordLinkController>(DocumentRecordLinkController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
