# Medical Records and Documentation System - Implementation Guide

## Overview

A comprehensive healthcare documentation system supporting:
1. **Medical Document Management** - Upload, verify, and manage medical files (PDFs, images)
2. **Medical Record Management** - Create structured medical data with flexible JSON schemas
3. **Document-Record Linking** - Connect documents to records with relationship types

## Database Schema

### MedicalDocumentEntity
Stores uploaded medical files with encryption and security controls.

**Columns:**
```
id (UUID, PK)
userId (UUID, FK → User) - Document owner
uploaderId (UUID) - Who uploaded
uploaderType (ENUM) - USER|DOCTOR|CLINIC|LAB|SYSTEM
documentType (VARCHAR) - LAB_REPORT|PRESCRIPTION|ECG|etc.
title (VARCHAR, encrypted)
fileUrl (TEXT, encrypted) - S3/Azure storage path
fileHash (TEXT, encrypted, UNIQUE) - SHA-256 for duplicate detection
thumbnailUrl (TEXT, encrypted) - Preview image
fileSize (INT) - In bytes
fileExtension (VARCHAR) - pdf|jpg|png|dicom|tiff
description (TEXT, encrypted, nullable)
appointmentId (UUID, FK → Appointment, nullable)
createdAt (TIMESTAMP) - Upload timestamp
expiresAt (TIMESTAMP, nullable) - Expiration date
securityLevel (ENUM) - PUBLIC|PRIVATE|CONFIDENTIAL|RESTRICTED
isVerified (BOOLEAN) - Doctor verification status
verifiedById (UUID, FK → User, nullable) - Doctor who verified
tags (TEXT[], encrypted) - Organization tags
pages (INT) - Page count for PDFs
documentDate (DATE) - Actual date of the medical document
```

### MedicalRecordEntity
Stores structured medical data in flexible JSON format.

**Columns:**
```
id (UUID, PK)
userId (UUID, FK → User)
recordType (VARCHAR) - VITAL_SIGNS|LAB_RESULT|DIAGNOSIS|MEDICATION|etc.
data (JSON, encrypted) - Record-specific structured data
createdBy (UUID) - Creator ID
createdByType (VARCHAR) - DOCTOR|NURSE|SYSTEM|PATIENT
createdAt (TIMESTAMP)
lastUpdated (TIMESTAMP) - Last modification timestamp
```

### DocumentRecordLinkEntity
Links documents to records in many-to-many relationship.

**Columns:**
```
documentId (UUID, PK, FK → MedicalDocument)
recordId (UUID, PK, FK → MedicalRecord)
relationshipType (VARCHAR) - SOURCE_DOCUMENT|SUPPORTING_EVIDENCE|PRESCRIPTION|IMAGING_REPORT|INTERPRETATION|REFERENCE
createdAt (TIMESTAMP)
```

## Record Types and Data Structures

### VITAL_SIGNS
```json
{
  "recordType": "VITAL_SIGNS",
  "data": {
    "bloodPressure": { "systolic": 120, "diastolic": 80 },
    "heartRate": 72,
    "temperature": 98.6,
    "weight": 165,
    "respiratoryRate": 16,
    "oxygenSaturation": 98
  }
}
```

### LAB_RESULT
```json
{
  "recordType": "LAB_RESULT",
  "data": {
    "testName": "Complete Blood Count",
    "results": {
      "WBC": { "value": 7500, "unit": "cells/μL", "range": "4000-11000" },
      "RBC": { "value": 4.8, "unit": "million/μL", "range": "4.5-5.9" },
      "Hemoglobin": { "value": 14.5, "unit": "g/dL", "range": "13.5-17.5" }
    },
    "testDate": "2024-01-15",
    "labName": "Central Hospital Lab"
  }
}
```

### DIAGNOSIS
```json
{
  "recordType": "DIAGNOSIS",
  "data": {
    "condition": "Type 2 Diabetes",
    "icdCode": "E11.9",
    "severity": "Moderate",
    "status": "Active",
    "onsetDate": "2022-06-15",
    "notes": "Well controlled with current treatment"
  }
}
```

### MEDICATION
```json
{
  "recordType": "MEDICATION",
  "data": {
    "name": "Metformin",
    "dosage": "500mg",
    "frequency": "Twice daily",
    "startDate": "2024-01-15",
    "endDate": null,
    "route": "Oral",
    "reason": "Type 2 Diabetes management"
  }
}
```

### ALLERGY
```json
{
  "recordType": "ALLERGY",
  "data": {
    "allergen": "Penicillin",
    "severity": "Severe",
    "reaction": "Anaphylaxis",
    "status": "Active"
  }
}
```

### IMMUNIZATION
```json
{
  "recordType": "IMMUNIZATION",
  "data": {
    "vaccineName": "COVID-19",
    "date": "2024-01-15",
    "dose": 1,
    "administeredBy": "Nurse Smith",
    "batchNumber": "ABC123"
  }
}
```

## API Endpoints

### Medical Documents

#### 1. Upload Document
```
POST /medical-documents/upload
Content-Type: application/json

{
  "userId": "uuid",
  "uploaderId": "uuid",
  "uploaderType": "DOCTOR|USER|CLINIC|LAB|SYSTEM",
  "documentType": "LAB_REPORT",
  "title": "Lab Results",
  "fileUrl": "s3://bucket/path/file.pdf",
  "fileHash": "sha256hash",
  "thumbnailUrl": "s3://bucket/path/thumb.jpg",
  "fileSize": 2048576,
  "fileExtension": "pdf",
  "description": "2024 Annual Lab Results",
  "appointmentId": "uuid (optional)",
  "expiresAt": "2025-01-15 (optional)",
  "securityLevel": "PRIVATE",
  "tags": ["annual", "preventive"],
  "pages": 3,
  "documentDate": "2024-01-15"
}

Response:
{
  "id": "uuid",
  "userId": "uuid",
  "title": "Lab Results",
  "isVerified": false,
  "createdAt": "2024-01-15T10:00:00Z",
  ...
}
```

#### 2. Get Document
```
GET /medical-documents/:documentId

Response:
{
  "id": "uuid",
  "userId": "uuid",
  "title": "Lab Results",
  "documentType": "LAB_REPORT",
  "isVerified": true,
  "verifiedById": "uuid",
  ...
}
```

#### 3. List User Documents
```
GET /medical-documents/user/:userId?page=1&limit=10

Response:
{
  "data": [...],
  "total": 25
}
```

#### 4. Search Documents
```
GET /medical-documents/user/:userId/search?search=lab&documentType=LAB_REPORT&securityLevel=PRIVATE&page=1&limit=10

Response:
{
  "data": [...],
  "total": 5
}
```

#### 5. Update Document Metadata
```
PATCH /medical-documents/:documentId?userId=uuid

{
  "title": "Updated Title",
  "description": "Updated description",
  "tags": ["updated", "tag"],
  "securityLevel": "CONFIDENTIAL"
}

Response:
{
  "id": "uuid",
  "title": "Updated Title",
  ...
}
```

#### 6. Verify Document (Doctor Only)
```
PATCH /medical-documents/:documentId/verify?verifiedById=uuid

Response:
{
  "id": "uuid",
  "isVerified": true,
  "verifiedById": "uuid",
  ...
}
```

#### 7. Archive Document
```
DELETE /medical-documents/:documentId?userId=uuid

Response:
{
  "message": "Document archived successfully"
}
```

#### 8. Get Documents by Appointment
```
GET /medical-documents/user/:userId/appointment/:appointmentId

Response:
{
  "data": [...],
  "total": 3
}
```

#### 9. Get Documents by Date Range
```
GET /medical-documents/user/:userId/date-range?startDate=2024-01-01&endDate=2024-12-31&page=1&limit=10

Response:
{
  "data": [...],
  "total": 15
}
```

#### 10. Get Documents by Tags
```
GET /medical-documents/user/:userId/tags?tags=annual&tags=preventive&page=1&limit=10

Response:
{
  "data": [...],
  "total": 2
}
```

#### 11. Get Unverified Documents
```
GET /medical-documents/unverified/list?page=1&limit=10

Response:
{
  "data": [...],
  "total": 8
}
```

#### 12. Get User Document Count
```
GET /medical-documents/user/:userId/count

Response:
{
  "count": 25
}
```

### Medical Records

#### 1. Create Record
```
POST /medical-records

{
  "userId": "uuid",
  "recordType": "VITAL_SIGNS",
  "data": {
    "bloodPressure": { "systolic": 120, "diastolic": 80 },
    "heartRate": 72,
    "temperature": 98.6
  },
  "createdBy": "uuid",
  "createdByType": "DOCTOR"
}

Response:
{
  "id": "uuid",
  "userId": "uuid",
  "recordType": "VITAL_SIGNS",
  "createdAt": "2024-01-15T10:00:00Z",
  ...
}
```

#### 2. Get Record
```
GET /medical-records/:recordId

Response:
{
  "id": "uuid",
  "userId": "uuid",
  "recordType": "VITAL_SIGNS",
  "data": {...},
  ...
}
```

#### 3. List User Records
```
GET /medical-records/user/:userId?page=1&limit=10

Response:
{
  "data": [...],
  "total": 45
}
```

#### 4. Get Timeline (All Records by Date)
```
GET /medical-records/user/:userId/timeline?page=1&limit=20

Response:
{
  "data": [...],  // sorted by createdAt DESC
  "total": 45
}
```

#### 5. Get Records by Type
```
GET /medical-records/user/:userId/type/VITAL_SIGNS?page=1&limit=10

Response:
{
  "data": [...],
  "total": 12
}
```

#### 6. Get Records by Date Range
```
GET /medical-records/user/:userId/date-range?startDate=2024-01-01&endDate=2024-12-31&page=1&limit=10

Response:
{
  "data": [...],
  "total": 30
}
```

#### 7. Search Records
```
GET /medical-records/user/:userId/search?search=diabetes&recordType=DIAGNOSIS&page=1&limit=10

Response:
{
  "data": [...],
  "total": 3
}
```

#### 8. Get All Record Types for User
```
GET /medical-records/user/:userId/types

Response:
[
  "VITAL_SIGNS",
  "LAB_RESULT",
  "DIAGNOSIS",
  "MEDICATION"
]
```

#### 9. Get Records by Creator
```
GET /medical-records/creator/:createdBy?page=1&limit=10

Response:
{
  "data": [...],
  "total": 15
}
```

#### 10. Update Record
```
PATCH /medical-records/:recordId?createdBy=uuid

{
  "recordType": "VITAL_SIGNS",
  "data": {
    "bloodPressure": { "systolic": 125, "diastolic": 85 },
    "heartRate": 75
  }
}

Response:
{
  "id": "uuid",
  "data": {...},
  "lastUpdated": "2024-01-15T11:00:00Z",
  ...
}
```

#### 11. Delete Record
```
DELETE /medical-records/:recordId?createdBy=uuid

Response:
{
  "message": "Record deleted successfully"
}
```

#### 12. Get Record Count by Type
```
GET /medical-records/user/:userId/type/VITAL_SIGNS/count

Response:
{
  "count": 12
}
```

### Document-Record Links

#### 1. Create Link
```
POST /document-record-links

{
  "documentId": "uuid",
  "recordId": "uuid",
  "relationshipType": "SOURCE_DOCUMENT"
}

Response:
{
  "documentId": "uuid",
  "recordId": "uuid",
  "relationshipType": "SOURCE_DOCUMENT",
  "createdAt": "2024-01-15T10:00:00Z"
}
```

#### 2. Get Link
```
GET /document-record-links/:documentId/:recordId

Response:
{
  "documentId": "uuid",
  "recordId": "uuid",
  "relationshipType": "SOURCE_DOCUMENT",
  ...
}
```

#### 3. Get Documents for Record
```
GET /document-record-links/record/:recordId/documents

Response:
[
  {
    "documentId": "uuid",
    "recordId": "uuid",
    "relationshipType": "SOURCE_DOCUMENT",
    "document": {...}
  }
]
```

#### 4. Get Records for Document
```
GET /document-record-links/document/:documentId/records

Response:
[
  {
    "documentId": "uuid",
    "recordId": "uuid",
    "relationshipType": "SUPPORTING_EVIDENCE",
    "record": {...}
  }
]
```

#### 5. Delete Link
```
DELETE /document-record-links/:documentId/:recordId

Response:
{
  "message": "Link deleted successfully"
}
```

#### 6. Get Links by Relationship Type
```
GET /document-record-links/relationship/SOURCE_DOCUMENT?page=1&limit=10

Response:
{
  "data": [...],
  "total": 8
}
```

#### 7. Update Link Relationship Type
```
PATCH /document-record-links/:documentId/:recordId

{
  "relationshipType": "SUPPORTING_EVIDENCE"
}

Response:
{
  "documentId": "uuid",
  "recordId": "uuid",
  "relationshipType": "SUPPORTING_EVIDENCE",
  ...
}
```

#### 8. Count Documents for Record
```
GET /document-record-links/record/:recordId/count

Response:
{
  "count": 3
}
```

#### 9. Count Records for Document
```
GET /document-record-links/document/:documentId/count

Response:
{
  "count": 2
}
```

## Security & Access Control

### Encryption
- All PHI fields are encrypted using `getEncryptionTransformer()`
- Encrypted fields: title, fileUrl, fileHash, thumbnailUrl, description, tags, JSON data
- Encryption/decryption happens transparently at the ORM level

### Access Control
- **Document owner**: Full access to own documents
- **Document uploader**: Can update metadata, verify (if doctor)
- **Security Levels**:
  - PRIVATE: Only owner and uploader
  - CONFIDENTIAL: Owner, uploader, and authorized personnel
  - RESTRICTED: Highly sensitive, audit logging required
  - PUBLIC: World-readable (rare for medical documents)

- **Record owner**: Full access to own records
- **Record creator**: Can create, update, delete records they created
- **Audit Trail**: All creates, updates, deletes logged with timestamps and creator info

## File Upload Best Practices

### Validation
- File types: PDF, JPG, JPEG, PNG, DICOM, TIFF
- Max size: 50MB
- File hash: SHA-256 for duplicate detection
- Reject duplicates by hash match

### Storage
- Files stored in encrypted cloud storage (S3/Azure)
- Thumbnails generated for images and PDFs (first page)
- File URLs and hashes encrypted in database
- Never store files in database

### Flow
1. Client sends file to upload endpoint
2. Server generates SHA-256 hash
3. Check for duplicate hash
4. Upload to cloud storage
5. Generate thumbnail
6. Create MedicalDocumentEntity with encrypted URLs
7. Return document record with metadata

## Data Validation

### Record Type Validation
```typescript
Valid types:
- VITAL_SIGNS (requires: bloodPressure, heartRate)
- LAB_RESULT (requires: testName, results)
- DIAGNOSIS (requires: condition)
- MEDICATION (requires: name, dosage)
- ALLERGY (requires: allergen, severity)
- IMMUNIZATION (requires: vaccineName, date)
- PROCEDURE (requires: procedureName, date)
- NOTE (free-form)
- IMAGING (free-form)
- OTHER (free-form)
```

### Relationship Types
```typescript
Valid types:
- SOURCE_DOCUMENT: Document is the source of the record data
- SUPPORTING_EVIDENCE: Document supports/proves the record
- PRESCRIPTION: Document is a prescription for medication record
- IMAGING_REPORT: Radiology document linked to findings
- INTERPRETATION: Record interprets the document
- REFERENCE: General reference
```

## Pagination

All list endpoints support pagination:
```
?page=1&limit=10
```

Response format:
```json
{
  "data": [...],
  "total": 100
}
```

## Error Handling

### Common Errors

```
BadRequestException (400)
- Invalid file type/size
- Missing required fields
- Invalid record type
- Invalid pagination parameters

NotFoundException (404)
- Document/record/link not found
- User not found

ForbiddenException (403)
- Insufficient permissions
- Cannot update document not owned
- Cannot delete record not created

ConflictException (409)
- Duplicate file (same hash)
- Duplicate link already exists
```

## Implementation Checklist

- [x] MedicalDocumentEntity with full schema
- [x] MedicalRecumentEntity with full schema
- [x] DocumentRecordLinkEntity with relationships
- [x] MedicalDocumentRepository (20+ methods)
- [x] MedicalRecordRepository (15+ methods)
- [x] DocumentRecordLinkRepository (12+ methods)
- [x] MedicalDocumentService (encryption, access control, file validation)
- [x] MedicalRecordService (record type validation, CRUD)
- [x] DocumentRecordLinkService (relationship management)
- [x] MedicalDocumentController (12 endpoints)
- [x] MedicalRecordController (12 endpoints)
- [x] DocumentRecordLinkController (9 endpoints)
- [x] DTOs with validation
- [x] Module configuration with TypeORM
- [ ] Database migration
- [ ] Unit tests
- [ ] Integration tests
- [ ] E2E tests

## Database Migration

Execute the migration scripts in your database:

```sql
-- Add Medical Document Table
CREATE TABLE medical_document (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES "user"(id),
  uploader_id UUID NOT NULL,
  uploader_type VARCHAR(50) NOT NULL,
  document_type VARCHAR(100) NOT NULL,
  title VARCHAR(200) NOT NULL,
  file_url TEXT NOT NULL,
  file_hash TEXT NOT NULL UNIQUE,
  thumbnail_url TEXT,
  file_size INTEGER NOT NULL,
  file_extension VARCHAR(10) NOT NULL,
  description TEXT,
  appointment_id UUID REFERENCES appointment(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP,
  security_level VARCHAR(50) DEFAULT 'PRIVATE',
  is_verified BOOLEAN DEFAULT FALSE,
  verified_by UUID REFERENCES "user"(id),
  tags TEXT[] DEFAULT '{}',
  pages INTEGER DEFAULT 1,
  document_date DATE NOT NULL
);

CREATE INDEX idx_medical_document_user_id ON medical_document(user_id);
CREATE INDEX idx_medical_document_created_at ON medical_document(created_at);
CREATE INDEX idx_medical_document_document_type ON medical_document(document_type);
CREATE INDEX idx_medical_document_is_verified ON medical_document(is_verified);

-- Add Medical Record Table
CREATE TABLE medical_record (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES "user"(id),
  record_type VARCHAR(100) NOT NULL,
  data JSONB NOT NULL,
  created_by UUID NOT NULL,
  created_by_type VARCHAR(50) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_medical_record_user_id ON medical_record(user_id);
CREATE INDEX idx_medical_record_record_type ON medical_record(record_type);
CREATE INDEX idx_medical_record_created_by ON medical_record(created_by);
CREATE INDEX idx_medical_record_created_at ON medical_record(created_at);
CREATE INDEX idx_medical_record_data ON medical_record USING GIN (data);

-- Add Document Record Link Table
CREATE TABLE document_record_link (
  document_id UUID NOT NULL REFERENCES medical_document(id) ON DELETE CASCADE,
  record_id UUID NOT NULL REFERENCES medical_record(id) ON DELETE CASCADE,
  relationship_type VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (document_id, record_id)
);

CREATE INDEX idx_document_record_link_record_id ON document_record_link(record_id);
CREATE INDEX idx_document_record_link_relationship_type ON document_record_link(relationship_type);
```

## Testing

### Unit Tests Example

```typescript
describe('MedicalDocumentService', () => {
  describe('uploadDocument', () => {
    it('should reject files larger than 50MB', async () => {
      const dto = createMock<CreateMedicalDocumentDto>({
        fileSize: 51 * 1024 * 1024, // 51MB
      });

      await expect(service.uploadDocument(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject invalid file extensions', async () => {
      const dto = createMock<CreateMedicalDocumentDto>({
        fileExtension: 'exe',
      });

      await expect(service.uploadDocument(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should detect duplicate files by hash', async () => {
      // ... test implementation
    });
  });
});
```

## Performance Optimization

- All frequently queried fields are indexed
- Pagination prevents large dataset transfers
- JSON data encrypted at rest, searchable queries
- Relationship types indexed for fast filtering
- User-based queries indexed for clinic/patient filtering

## Next Steps

1. Execute database migration
2. Configure cloud storage (S3/Azure Blob)
3. Implement file upload middleware
4. Add authentication/authorization guards
5. Write unit and integration tests
6. Deploy and monitor performance
7. Implement optional features (OCR, auto-categorization)
