# Medical Records System - Quick Start Guide

## Project Structure

```
shiffa/
├── src/
│   ├── medical_document/          # Document management module
│   │   ├── entity/
│   │   │   └── medical_document.entity.ts
│   │   ├── dto/
│   │   │   ├── create-medical_document.dto.ts
│   │   │   └── update-medical_document.dto.ts
│   │   ├── medical_document.controller.ts
│   │   ├── medical_document.service.ts
│   │   ├── medical_document.repository.ts
│   │   └── medical_document.module.ts
│   │
│   ├── medical_record/            # Record management module
│   │   ├── entity/
│   │   │   └── medical_record.entity.ts
│   │   ├── dto/
│   │   │   ├── create-medical_record.dto.ts
│   │   │   └── update-medical_record.dto.ts
│   │   ├── medical_record.controller.ts
│   │   ├── medical_record.service.ts
│   │   ├── medical_record.repository.ts
│   │   └── medical_record.module.ts
│   │
│   ├── document_record_link/      # Document-Record linking module
│   │   ├── entity/
│   │   │   └── document_record_link.entity.ts
│   │   ├── dto/
│   │   │   ├── create-document_record_link.dto.ts
│   │   │   └── update-document_record_link.dto.ts
│   │   ├── document_record_link.controller.ts
│   │   ├── document_record_link.service.ts
│   │   ├── document_record_link.repository.ts
│   │   └── document_record_link.module.ts
│   │
│   ├── app.module.ts              # (Add new modules here)
│   └── ...
│
└── docs/
    ├── MEDICAL_RECORDS_IMPLEMENTATION.md
    ├── MEDICAL_RECORDS_API_EXAMPLES.md
    └── MEDICAL_RECORDS_MIGRATION.md
```

## 1. Add Modules to App

Update `src/app.module.ts`:

```typescript
import { MedicalDocumentModule } from './medical_document/medical_document.module';
import { MedicalRecordModule } from './medical_record/medical_record.module';
import { DocumentRecordLinkModule } from './document_record_link/document_record_link.module';

@Module({
  imports: [
    // ... other modules
    MedicalDocumentModule,
    MedicalRecordModule,
    DocumentRecordLinkModule,
  ],
})
export class AppModule {}
```

## 2. Database Setup

### Option A: TypeORM Migration (Recommended)

```bash
cd shiffa

# Generate migration from entities
npm run typeorm migration:generate -- --name AddMedicalRecordsSchema

# Run migration
npm run typeorm migration:run
```

### Option B: Manual SQL

Run the SQL scripts from `MEDICAL_RECORDS_MIGRATION.md`

## 3. Verify Installation

```bash
# Start development server
npm run start:dev

# Check logs for:
# - Database connection successful
# - medical_document module loaded
# - medical_record module loaded
# - document_record_link module loaded
```

## 4. Test API Endpoints

### Create a Test Document

```bash
curl -X POST http://localhost:3000/medical-documents/upload \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "uploaderId": "550e8400-e29b-41d4-a716-446655440001",
    "uploaderType": "DOCTOR",
    "documentType": "LAB_REPORT",
    "title": "Test Lab Report",
    "fileUrl": "s3://bucket/test.pdf",
    "fileHash": "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
    "fileSize": 2048576,
    "fileExtension": "pdf",
    "documentDate": "2024-01-15"
  }'
```

### Create a Test Record

```bash
curl -X POST http://localhost:3000/medical-records \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "recordType": "VITAL_SIGNS",
    "data": {
      "bloodPressure": { "systolic": 120, "diastolic": 80 },
      "heartRate": 72,
      "temperature": 98.6
    },
    "createdBy": "550e8400-e29b-41d4-a716-446655440001",
    "createdByType": "DOCTOR"
  }'
```

### Link Document to Record

```bash
curl -X POST http://localhost:3000/document-record-links \
  -H "Content-Type: application/json" \
  -d '{
    "documentId": "550e8400-e29b-41d4-a716-446655440010",
    "recordId": "550e8400-e29b-41d4-a716-446655440020",
    "relationshipType": "SOURCE_DOCUMENT"
  }'
```

## 5. Key Features

### Medical Documents
- ✅ Upload files (PDF, images, DICOM)
- ✅ Validate file type and size
- ✅ Detect duplicates by file hash
- ✅ Encrypt sensitive fields
- ✅ Doctor verification workflow
- ✅ Soft delete (archive)
- ✅ Search and filter
- ✅ Tag organization

### Medical Records
- ✅ Create structured data (VITAL_SIGNS, LAB_RESULT, DIAGNOSIS, MEDICATION, etc.)
- ✅ Flexible JSON schemas
- ✅ Record type validation
- ✅ Timeline view (all records by date)
- ✅ Search and filter
- ✅ Date range queries
- ✅ Update records (creator only)
- ✅ Soft delete

### Document-Record Links
- ✅ Link documents to records
- ✅ Define relationship types (SOURCE_DOCUMENT, SUPPORTING_EVIDENCE, PRESCRIPTION, etc.)
- ✅ Query linked data
- ✅ Update relationships
- ✅ Count documents/records for linking

## 6. API Base Routes

```
Medical Documents:
  POST   /medical-documents/upload
  GET    /medical-documents/:id
  GET    /medical-documents/user/:userId
  GET    /medical-documents/user/:userId/search
  GET    /medical-documents/unverified/list
  PATCH  /medical-documents/:id
  PATCH  /medical-documents/:id/verify
  DELETE /medical-documents/:id

Medical Records:
  POST   /medical-records
  GET    /medical-records/:id
  GET    /medical-records/user/:userId
  GET    /medical-records/user/:userId/timeline
  GET    /medical-records/user/:userId/type/:recordType
  GET    /medical-records/user/:userId/search
  GET    /medical-records/creator/:createdBy
  PATCH  /medical-records/:id
  DELETE /medical-records/:id

Document-Record Links:
  POST   /document-record-links
  GET    /document-record-links/:documentId/:recordId
  GET    /document-record-links/record/:recordId/documents
  GET    /document-record-links/document/:documentId/records
  GET    /document-record-links/relationship/:relationshipType
  PATCH  /document-record-links/:documentId/:recordId
  DELETE /document-record-links/:documentId/:recordId
```

## 7. Common Use Cases

### Upload Lab Results with Structured Data

```typescript
// 1. Upload document
const doc = await documentService.uploadDocument({
  userId: patientId,
  uploaderId: doctorId,
  uploaderType: 'DOCTOR',
  documentType: 'LAB_REPORT',
  title: 'Lab Results - Jan 2024',
  fileUrl: 's3://bucket/lab.pdf',
  fileHash: '...', // SHA-256
  fileSize: 2048576,
  fileExtension: 'pdf',
  documentDate: new Date('2024-01-15'),
});

// 2. Create record with structured data
const record = await recordService.createRecord({
  userId: patientId,
  recordType: 'LAB_RESULT',
  data: {
    testName: 'Complete Blood Count',
    results: {
      WBC: { value: 7500, unit: 'cells/μL', range: '4000-11000' },
      RBC: { value: 4.8, unit: 'million/μL', range: '4.5-5.9' },
    },
  },
  createdBy: doctorId,
  createdByType: 'LAB_TECHNICIAN',
});

// 3. Link them together
await linkService.createLink({
  documentId: doc.id,
  recordId: record.id,
  relationshipType: 'SOURCE_DOCUMENT',
});
```

### Get Patient Medical History Timeline

```typescript
// Get all records chronologically
const timeline = await recordService.getRecordTimeline(patientId, 1, 50);

// Returns all records sorted by createdAt DESC
timeline.data.forEach(record => {
  console.log(`${record.recordType}: ${record.createdAt}`);
  // Get linked documents
  const docs = await linkService.getDocumentsForRecord(record.id);
  console.log(`  Linked documents: ${docs.length}`);
});
```

### Search Patient Documents

```typescript
// Search for specific documents
const results = await documentService.searchDocuments(
  patientId,
  'lab', // search term
  'LAB_REPORT', // document type
  'PRIVATE', // security level
  1, // page
  10, // limit
);

results.data.forEach(doc => {
  console.log(`${doc.title} (verified: ${doc.isVerified})`);
});
```

## 8. Security Checklist

- [ ] All PHI fields encrypted (title, description, file URLs, JSON data)
- [ ] Access control enforced (document owner, record creator)
- [ ] File hash validation prevents duplicates
- [ ] File size limits enforced (50MB max)
- [ ] File types validated (pdf, jpg, png, dicom, tiff only)
- [ ] Soft delete only (no hard deletes of medical records)
- [ ] Audit trail (createdAt, lastUpdated, creator info)
- [ ] Security levels enforced (PRIVATE, CONFIDENTIAL, RESTRICTED, PUBLIC)
- [ ] Doctor verification workflow
- [ ] Comprehensive error handling

## 9. Performance Optimization

### Indexed Fields for Fast Queries

```sql
-- Medical Document indices
idx_medical_document_user_id -- User's documents
idx_medical_document_created_at -- Timeline queries
idx_medical_document_document_type -- Filter by type
idx_medical_document_is_verified -- Find unverified docs
idx_medical_document_security_level -- Filter by security

-- Medical Record indices
idx_medical_record_user_id -- User's records
idx_medical_record_record_type -- Filter by type
idx_medical_record_created_by -- Documents created by user
idx_medical_record_created_at -- Timeline queries
idx_medical_record_data -- JSON queries (GIN index)

-- Document-Record Link indices
idx_document_record_link_record_id -- Documents for record
idx_document_record_link_relationship_type -- Filter by relationship
```

### Query Optimization Tips

1. **Always use pagination** for large datasets
   ```bash
   ?page=1&limit=20
   ```

2. **Use specific filters** instead of searching all data
   ```bash
   /search?search=term&documentType=LAB_REPORT
   ```

3. **Index JSON queries** for common searches
   ```typescript
   // Good: Uses GIN index on data column
   SELECT * FROM medical_record WHERE data::text ILIKE '%diabetes%';
   ```

4. **Limit timeline queries** to prevent memory issues
   ```bash
   /timeline?page=1&limit=20
   ```

## 10. Monitoring and Logging

### Enable Query Logging

```bash
# Development environment - log all queries
DB_LOG_QUERIES=true npm run start:dev

# Check app logs for slow queries
# Look for queries taking > 100ms
```

### Monitor Database Connections

```bash
# View active connections
SELECT pid, usename, application_name, state
FROM pg_stat_activity
WHERE datname = 'shiffa_db';
```

### Health Check Endpoint

```bash
curl http://localhost:3000/health

# Should return: { "status": "ok" }
```

## 11. Troubleshooting

### Database Connection Issues

```
Error: Cannot connect to database
Solution: 
1. Check PostgreSQL is running
2. Verify database credentials in .env
3. Ensure medical tables are created
4. Check database user has proper permissions
```

### File Upload Errors

```
Error: File type not allowed
Solution: Only PDF, JPG, PNG, DICOM, TIFF are allowed

Error: File size exceeds 50MB
Solution: Split large files or compress before upload

Error: Duplicate file detected
Solution: File with same hash already exists (ID: ...)
```

### Record Type Validation

```
Error: Invalid record type
Solution: Use only: VITAL_SIGNS, LAB_RESULT, DIAGNOSIS, MEDICATION, 
          ALLERGY, IMMUNIZATION, PROCEDURE, NOTE, IMAGING, OTHER

Error: Missing required fields for VITAL_SIGNS
Solution: Provide bloodPressure and heartRate
```

### Access Control Errors

```
Error: You do not have permission to update this document
Solution: Only document uploader or owner can update

Error: You do not have permission to delete this record
Solution: Only record creator can delete
```

## 12. Next Steps

1. **Configure Cloud Storage**
   - Set up AWS S3 or Azure Blob Storage
   - Update file upload paths in service
   - Generate secure signed URLs for downloads

2. **Implement File Upload Middleware**
   - Handle multipart file uploads
   - Generate thumbnails
   - Calculate file hashes

3. **Add Authentication Guards**
   - Validate user identity
   - Check permissions
   - Audit access logs

4. **Write Tests**
   - Unit tests for services
   - Integration tests for endpoints
   - E2E tests for workflows

5. **Set Up Monitoring**
   - Database performance metrics
   - Application error tracking
   - Audit logging
   - Storage usage monitoring

6. **Implement Optional Features**
   - OCR for PDF text extraction
   - Auto-categorization of documents
   - ML-based anomaly detection
   - Document sharing workflows

## 13. Documentation Files

- **MEDICAL_RECORDS_IMPLEMENTATION.md** - Complete specification
- **MEDICAL_RECORDS_API_EXAMPLES.md** - 30+ cURL examples
- **MEDICAL_RECORDS_MIGRATION.md** - Database setup guide
- **MEDICAL_RECORDS_QUICK_START.md** - This file

## 14. Support

For questions or issues:

1. Check the appropriate documentation file
2. Search the API examples for similar operations
3. Review error messages in the implementation
4. Check service validation logic
5. Verify database schema matches migration

## Success Indicators

✅ Application starts without database errors
✅ Medical documents endpoints respond
✅ Medical records endpoints respond
✅ Can create document → record → link workflow
✅ Pagination works for large datasets
✅ Search returns filtered results
✅ Access control prevents unauthorized access
✅ Encryption happens transparently
✅ Soft deletes work correctly

Once all indicators are green, you're ready for testing and deployment!

