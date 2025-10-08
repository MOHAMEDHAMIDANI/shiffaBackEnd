import { Test, TestingModule } from '@nestjs/testing';
import { DocumentRecordLinkService } from './document_record_link.service';

describe('DocumentRecordLinkService', () => {
  let service: DocumentRecordLinkService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DocumentRecordLinkService],
    }).compile();

    service = module.get<DocumentRecordLinkService>(DocumentRecordLinkService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
