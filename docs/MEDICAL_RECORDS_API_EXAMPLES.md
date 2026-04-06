# Medical Records System - API Usage Examples

## Complete cURL Examples

### Medical Documents

#### 1. Upload Document
```bash
curl -X POST http://localhost:3000/medical-documents/upload \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "uploaderId": "550e8400-e29b-41d4-a716-446655440001",
    "uploaderType": "DOCTOR",
    "documentType": "LAB_REPORT",
    "title": "2024 Annual Blood Work",
    "fileUrl": "s3://medical-files/2024/lab-report-jan.pdf",
    "fileHash": "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
    "thumbnailUrl": "s3://medical-files/2024/thumbs/lab-report-jan.jpg",
    "fileSize": 2048576,
    "fileExtension": "pdf",
    "description": "Complete blood count and metabolic panel",
    "appointmentId": "550e8400-e29b-41d4-a716-446655440002",
    "expiresAt": "2025-01-15T23:59:59Z",
    "securityLevel": "PRIVATE",
    "tags": ["annual", "preventive", "bloodwork"],
    "pages": 3,
    "documentDate": "2024-01-15"
  }'

Response (201):
{
  "id": "550e8400-e29b-41d4-a716-446655440010",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "uploaderId": "550e8400-e29b-41d4-a716-446655440001",
  "uploaderType": "DOCTOR",
  "documentType": "LAB_REPORT",
  "title": "2024 Annual Blood Work",
  "fileUrl": "s3://medical-files/2024/lab-report-jan.pdf",
  "fileHash": "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
  "thumbnailUrl": "s3://medical-files/2024/thumbs/lab-report-jan.jpg",
  "fileSize": 2048576,
  "fileExtension": "pdf",
  "description": "Complete blood count and metabolic panel",
  "appointmentId": "550e8400-e29b-41d4-a716-446655440002",
  "createdAt": "2024-01-15T10:30:00Z",
  "expiresAt": "2025-01-15T23:59:59Z",
  "securityLevel": "PRIVATE",
  "isVerified": false,
  "verifiedById": null,
  "tags": ["annual", "preventive", "bloodwork"],
  "pages": 3,
  "documentDate": "2024-01-15"
}
```

#### 2. Get Document
```bash
curl -X GET http://localhost:3000/medical-documents/550e8400-e29b-41d4-a716-446655440010

Response (200):
{
  "id": "550e8400-e29b-41d4-a716-446655440010",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "title": "2024 Annual Blood Work",
  "documentType": "LAB_REPORT",
  "isVerified": true,
  "verifiedById": "550e8400-e29b-41d4-a716-446655440001",
  "securityLevel": "PRIVATE",
  "createdAt": "2024-01-15T10:30:00Z",
  ...
}
```

#### 3. List User Documents
```bash
curl -X GET "http://localhost:3000/medical-documents/user/550e8400-e29b-41d4-a716-446655440000?page=1&limit=10"

Response (200):
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440010",
      "userId": "550e8400-e29b-41d4-a716-446655440000",
      "title": "2024 Annual Blood Work",
      "documentType": "LAB_REPORT",
      "createdAt": "2024-01-15T10:30:00Z",
      ...
    },
    {
      "id": "550e8400-e29b-41d4-a716-446655440011",
      "userId": "550e8400-e29b-41d4-a716-446655440000",
      "title": "ECG Report",
      "documentType": "ECG",
      "createdAt": "2024-01-10T14:15:00Z",
      ...
    }
  ],
  "total": 25
}
```

#### 4. Search Documents
```bash
curl -X GET "http://localhost:3000/medical-documents/user/550e8400-e29b-41d4-a716-446655440000/search?search=lab&documentType=LAB_REPORT&page=1&limit=10"

Response (200):
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440010",
      "title": "2024 Annual Blood Work",
      "documentType": "LAB_REPORT",
      ...
    }
  ],
  "total": 5
}
```

#### 5. Update Document Metadata
```bash
curl -X PATCH "http://localhost:3000/medical-documents/550e8400-e29b-41d4-a716-446655440010?userId=550e8400-e29b-41d4-a716-446655440000" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "2024 Annual Blood Work - Updated",
    "description": "Complete blood count and metabolic panel - verified",
    "tags": ["annual", "preventive", "bloodwork", "verified"],
    "securityLevel": "CONFIDENTIAL"
  }'

Response (200):
{
  "id": "550e8400-e29b-41d4-a716-446655440010",
  "title": "2024 Annual Blood Work - Updated",
  "description": "Complete blood count and metabolic panel - verified",
  "tags": ["annual", "preventive", "bloodwork", "verified"],
  "securityLevel": "CONFIDENTIAL",
  ...
}
```

#### 6. Verify Document
```bash
curl -X PATCH "http://localhost:3000/medical-documents/550e8400-e29b-41d4-a716-446655440010/verify?verifiedById=550e8400-e29b-41d4-a716-446655440001"

Response (200):
{
  "id": "550e8400-e29b-41d4-a716-446655440010",
  "isVerified": true,
  "verifiedById": "550e8400-e29b-41d4-a716-446655440001",
  ...
}
```

#### 7. Archive Document
```bash
curl -X DELETE "http://localhost:3000/medical-documents/550e8400-e29b-41d4-a716-446655440010?userId=550e8400-e29b-41d4-a716-446655440000"

Response (200):
{
  "message": "Document archived successfully"
}
```

### Medical Records

#### 1. Create Vital Signs Record
```bash
curl -X POST http://localhost:3000/medical-records \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "recordType": "VITAL_SIGNS",
    "data": {
      "bloodPressure": {
        "systolic": 120,
        "diastolic": 80
      },
      "heartRate": 72,
      "temperature": 98.6,
      "weight": 165,
      "respiratoryRate": 16,
      "oxygenSaturation": 98
    },
    "createdBy": "550e8400-e29b-41d4-a716-446655440001",
    "createdByType": "DOCTOR"
  }'

Response (201):
{
  "id": "550e8400-e29b-41d4-a716-446655440020",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "recordType": "VITAL_SIGNS",
  "data": {
    "bloodPressure": { "systolic": 120, "diastolic": 80 },
    "heartRate": 72,
    "temperature": 98.6,
    "weight": 165,
    "respiratoryRate": 16,
    "oxygenSaturation": 98
  },
  "createdBy": "550e8400-e29b-41d4-a716-446655440001",
  "createdByType": "DOCTOR",
  "createdAt": "2024-01-15T10:30:00Z",
  "lastUpdated": "2024-01-15T10:30:00Z"
}
```

#### 2. Create Lab Result Record
```bash
curl -X POST http://localhost:3000/medical-records \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "recordType": "LAB_RESULT",
    "data": {
      "testName": "Complete Blood Count",
      "results": {
        "WBC": {
          "value": 7500,
          "unit": "cells/μL",
          "range": "4000-11000",
          "status": "normal"
        },
        "RBC": {
          "value": 4.8,
          "unit": "million/μL",
          "range": "4.5-5.9",
          "status": "normal"
        },
        "Hemoglobin": {
          "value": 14.5,
          "unit": "g/dL",
          "range": "13.5-17.5",
          "status": "normal"
        }
      },
      "testDate": "2024-01-15",
      "labName": "Central Hospital Lab",
      "notes": "All values within normal range"
    },
    "createdBy": "550e8400-e29b-41d4-a716-446655440002",
    "createdByType": "LAB_TECHNICIAN"
  }'

Response (201):
{
  "id": "550e8400-e29b-41d4-a716-446655440021",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "recordType": "LAB_RESULT",
  "data": { ...lab data... },
  "createdAt": "2024-01-15T10:30:00Z",
  ...
}
```

#### 3. Create Diagnosis Record
```bash
curl -X POST http://localhost:3000/medical-records \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "recordType": "DIAGNOSIS",
    "data": {
      "condition": "Type 2 Diabetes",
      "icdCode": "E11.9",
      "severity": "Moderate",
      "status": "Active",
      "onsetDate": "2022-06-15",
      "notes": "Well controlled with current treatment"
    },
    "createdBy": "550e8400-e29b-41d4-a716-446655440001",
    "createdByType": "DOCTOR"
  }'

Response (201):
{
  "id": "550e8400-e29b-41d4-a716-446655440022",
  ...
}
```

#### 4. Create Medication Record
```bash
curl -X POST http://localhost:3000/medical-records \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "recordType": "MEDICATION",
    "data": {
      "name": "Metformin",
      "dosage": "500mg",
      "frequency": "Twice daily",
      "startDate": "2024-01-15",
      "endDate": null,
      "route": "Oral",
      "reason": "Type 2 Diabetes management"
    },
    "createdBy": "550e8400-e29b-41d4-a716-446655440001",
    "createdByType": "DOCTOR"
  }'

Response (201):
{
  "id": "550e8400-e29b-41d4-a716-446655440023",
  ...
}
```

#### 5. Get Record
```bash
curl -X GET http://localhost:3000/medical-records/550e8400-e29b-41d4-a716-446655440020

Response (200):
{
  "id": "550e8400-e29b-41d4-a716-446655440020",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "recordType": "VITAL_SIGNS",
  "data": { ...vital signs data... },
  "createdAt": "2024-01-15T10:30:00Z",
  ...
}
```

#### 6. List User Records
```bash
curl -X GET "http://localhost:3000/medical-records/user/550e8400-e29b-41d4-a716-446655440000?page=1&limit=10"

Response (200):
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440023",
      "recordType": "MEDICATION",
      "createdAt": "2024-01-15T10:30:00Z",
      ...
    },
    {
      "id": "550e8400-e29b-41d4-a716-446655440022",
      "recordType": "DIAGNOSIS",
      "createdAt": "2024-01-14T15:20:00Z",
      ...
    }
  ],
  "total": 45
}
```

#### 7. Get Timeline
```bash
curl -X GET "http://localhost:3000/medical-records/user/550e8400-e29b-41d4-a716-446655440000/timeline?page=1&limit=20"

Response (200):
{
  "data": [
    // Records sorted by createdAt DESC
    {
      "id": "550e8400-e29b-41d4-a716-446655440023",
      "recordType": "MEDICATION",
      "createdAt": "2024-01-15T10:30:00Z",
      ...
    },
    {
      "id": "550e8400-e29b-41d4-a716-446655440022",
      "recordType": "DIAGNOSIS",
      "createdAt": "2024-01-14T15:20:00Z",
      ...
    }
  ],
  "total": 45
}
```

#### 8. Get Records by Type
```bash
curl -X GET "http://localhost:3000/medical-records/user/550e8400-e29b-41d4-a716-446655440000/type/VITAL_SIGNS?page=1&limit=10"

Response (200):
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440020",
      "recordType": "VITAL_SIGNS",
      ...
    }
  ],
  "total": 12
}
```

#### 9. Get Records by Date Range
```bash
curl -X GET "http://localhost:3000/medical-records/user/550e8400-e29b-41d4-a716-446655440000/date-range?startDate=2024-01-01&endDate=2024-12-31&page=1&limit=10"

Response (200):
{
  "data": [...],
  "total": 30
}
```

#### 10. Search Records
```bash
curl -X GET "http://localhost:3000/medical-records/user/550e8400-e29b-41d4-a716-446655440000/search?search=diabetes&recordType=DIAGNOSIS&page=1&limit=10"

Response (200):
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440022",
      "recordType": "DIAGNOSIS",
      "data": {
        "condition": "Type 2 Diabetes",
        ...
      },
      ...
    }
  ],
  "total": 3
}
```

#### 11. Update Record
```bash
curl -X PATCH "http://localhost:3000/medical-records/550e8400-e29b-41d4-a716-446655440020?createdBy=550e8400-e29b-41d4-a716-446655440001" \
  -H "Content-Type: application/json" \
  -d '{
    "data": {
      "bloodPressure": { "systolic": 125, "diastolic": 85 },
      "heartRate": 75,
      "temperature": 98.8,
      "weight": 166,
      "respiratoryRate": 17,
      "oxygenSaturation": 99
    }
  }'

Response (200):
{
  "id": "550e8400-e29b-41d4-a716-446655440020",
  "data": {
    "bloodPressure": { "systolic": 125, "diastolic": 85 },
    "heartRate": 75,
    ...
  },
  "lastUpdated": "2024-01-15T11:30:00Z",
  ...
}
```

#### 12. Delete Record
```bash
curl -X DELETE "http://localhost:3000/medical-records/550e8400-e29b-41d4-a716-446655440020?createdBy=550e8400-e29b-41d4-a716-446655440001"

Response (200):
{
  "message": "Record deleted successfully"
}
```

### Document-Record Links

#### 1. Create Link
```bash
curl -X POST http://localhost:3000/document-record-links \
  -H "Content-Type: application/json" \
  -d '{
    "documentId": "550e8400-e29b-41d4-a716-446655440010",
    "recordId": "550e8400-e29b-41d4-a716-446655440021",
    "relationshipType": "SOURCE_DOCUMENT"
  }'

Response (201):
{
  "documentId": "550e8400-e29b-41d4-a716-446655440010",
  "recordId": "550e8400-e29b-41d4-a716-446655440021",
  "relationshipType": "SOURCE_DOCUMENT",
  "createdAt": "2024-01-15T10:45:00Z"
}
```

#### 2. Get Link
```bash
curl -X GET http://localhost:3000/document-record-links/550e8400-e29b-41d4-a716-446655440010/550e8400-e29b-41d4-a716-446655440021

Response (200):
{
  "documentId": "550e8400-e29b-41d4-a716-446655440010",
  "recordId": "550e8400-e29b-41d4-a716-446655440021",
  "relationshipType": "SOURCE_DOCUMENT",
  "createdAt": "2024-01-15T10:45:00Z"
}
```

#### 3. Get Documents for Record
```bash
curl -X GET http://localhost:3000/document-record-links/record/550e8400-e29b-41d4-a716-446655440021/documents

Response (200):
[
  {
    "documentId": "550e8400-e29b-41d4-a716-446655440010",
    "recordId": "550e8400-e29b-41d4-a716-446655440021",
    "relationshipType": "SOURCE_DOCUMENT",
    "document": {
      "id": "550e8400-e29b-41d4-a716-446655440010",
      "title": "2024 Annual Blood Work",
      "documentType": "LAB_REPORT",
      ...
    }
  }
]
```

#### 4. Get Records for Document
```bash
curl -X GET http://localhost:3000/document-record-links/document/550e8400-e29b-41d4-a716-446655440010/records

Response (200):
[
  {
    "documentId": "550e8400-e29b-41d4-a716-446655440010",
    "recordId": "550e8400-e29b-41d4-a716-446655440021",
    "relationshipType": "SOURCE_DOCUMENT",
    "record": {
      "id": "550e8400-e29b-41d4-a716-446655440021",
      "recordType": "LAB_RESULT",
      "data": { ...lab data... },
      ...
    }
  }
]
```

#### 5. Delete Link
```bash
curl -X DELETE http://localhost:3000/document-record-links/550e8400-e29b-41d4-a716-446655440010/550e8400-e29b-41d4-a716-446655440021

Response (200):
{
  "message": "Link deleted successfully"
}
```

#### 6. Update Link
```bash
curl -X PATCH http://localhost:3000/document-record-links/550e8400-e29b-41d4-a716-446655440010/550e8400-e29b-41d4-a716-446655440021 \
  -H "Content-Type: application/json" \
  -d '{
    "relationshipType": "SUPPORTING_EVIDENCE"
  }'

Response (200):
{
  "documentId": "550e8400-e29b-41d4-a716-446655440010",
  "recordId": "550e8400-e29b-41d4-a716-446655440021",
  "relationshipType": "SUPPORTING_EVIDENCE",
  ...
}
```

#### 7. Count Documents for Record
```bash
curl -X GET http://localhost:3000/document-record-links/record/550e8400-e29b-41d4-a716-446655440021/count

Response (200):
{
  "count": 3
}
```

#### 8. Count Records for Document
```bash
curl -X GET http://localhost:3000/document-record-links/document/550e8400-e29b-41d4-a716-446655440010/count

Response (200):
{
  "count": 2
}
```

## Error Examples

### 400 Bad Request - File Too Large
```bash
curl -X POST http://localhost:3000/medical-documents/upload \
  -H "Content-Type: application/json" \
  -d '{
    "fileSize": 51 * 1024 * 1024,
    ...
  }'

Response (400):
{
  "statusCode": 400,
  "message": "File size exceeds maximum limit of 50MB. Received: 51.00MB",
  "error": "Bad Request"
}
```

### 400 Bad Request - Invalid File Type
```bash
curl -X POST http://localhost:3000/medical-documents/upload \
  -H "Content-Type: application/json" \
  -d '{
    "fileExtension": "exe",
    ...
  }'

Response (400):
{
  "statusCode": 400,
  "message": "File type exe is not allowed. Allowed types: pdf, jpg, jpeg, png, dicom, tiff, tif",
  "error": "Bad Request"
}
```

### 409 Conflict - Duplicate File
```bash
curl -X POST http://localhost:3000/medical-documents/upload \
  -H "Content-Type: application/json" \
  -d '{
    "fileHash": "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
    ...
  }'

Response (409):
{
  "statusCode": 409,
  "message": "Document with this hash already exists (ID: 550e8400-e29b-41d4-a716-446655440010)",
  "error": "Conflict"
}
```

### 403 Forbidden - Insufficient Permissions
```bash
curl -X PATCH "http://localhost:3000/medical-documents/550e8400-e29b-41d4-a716-446655440010?userId=550e8400-e29b-41d4-a716-446655440999" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Updated Title"
  }'

Response (403):
{
  "statusCode": 403,
  "message": "You do not have permission to update this document",
  "error": "Forbidden"
}
```

### 404 Not Found
```bash
curl -X GET http://localhost:3000/medical-documents/550e8400-e29b-41d4-a716-446655440999

Response (404):
{
  "statusCode": 404,
  "message": "Document with ID 550e8400-e29b-41d4-a716-446655440999 not found",
  "error": "Not Found"
}
```

## Postman Collection Import

You can import these examples directly into Postman by creating a collection with these endpoints. Each request includes proper headers and body examples.

## Integration Testing Scenarios

### Scenario 1: Complete Lab Report Workflow
1. Doctor uploads lab PDF document
2. System extracts data and creates lab result record
3. System links PDF to record (SOURCE_DOCUMENT)
4. Patient views timeline showing both document and structured data

### Scenario 2: Medication Management
1. Doctor creates medication record during appointment
2. Doctor uploads prescription image
3. System links prescription to medication record (PRESCRIPTION)
4. Pharmacist can see structured medication data
5. Patient gets reminder based on medication record

### Scenario 3: Multi-Document Diagnosis
1. Doctor creates diagnosis record
2. Multiple supporting documents (imaging, lab results) are uploaded
3. Each document linked to diagnosis (SUPPORTING_EVIDENCE)
4. Patient can view diagnosis with all supporting evidence

### Scenario 4: Vital Signs Monitoring
1. Nurse records vital signs during clinic visit
2. Doctor reviews vital signs and adds notes
3. Doctor uploads ECG image for abnormal findings
4. ECG linked to vital signs record (SUPPORTING_EVIDENCE)
5. Patient gets alert if readings are abnormal

