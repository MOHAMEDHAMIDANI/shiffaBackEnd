# Document Upload Flow

This document describes the end-to-end flow when a doctor or clinic staff uploads a medical document through the Patient Management page.

---

## Overview

```
┌──────────────┐       FormData        ┌──────────────────┐      encrypt       ┌────────────────┐
│   Frontend   │ ───────────────────▶  │   NestJS API     │ ──────────────────▶ │  Local Disk    │
│  (Vue/Nuxt)  │                       │  Controller +    │                     │  /uploads/     │
│              │  ◀──────────────────  │  Service          │  ◀──────────────── │  medical-docs/ │
│              │     JSON response     │                   │     read + decrypt │                │
└──────────────┘                       └──────────────────┘                     └────────────────┘
                                              │
                                              │ save metadata
                                              ▼
                                       ┌──────────────┐
                                       │  PostgreSQL   │
                                       │  (TypeORM)    │
                                       └──────────────┘
```

> **TODO:** Replace local disk storage (`/uploads/medical-documents/`) with **AWS S3** when the S3 integration is ready. The encryption step stays the same — files are encrypted _before_ storage.

---

## Step-by-step Flow

### 1. User selects a file in the Upload Modal

**File:** `shiffaFront/app/pages/Doctor/PatientManagement.vue` (or `Clinic/PatientManagement.vue`)

- The user fills in: **title**, **document type**, **date** (via DatePickerPopup), **description**, **security level**.
- The user drops or browses a file (PDF, JPG, PNG, DOC up to 50 MB).
- On submit, `handleUploadSubmit()` is called.

### 2. Frontend builds FormData and sends it

**File:** `shiffaFront/app/stores/doctor/PatientManagement.ts` → `uploadMedicalDocument()`

```
FormData {
  file:           <binary file>
  userId:         patient's userId (or patient.id if no account)
  uploaderId:     current logged-in user ID
  uploaderType:   "DOCTOR" | "CLINIC"
  documentType:   "prescription" | "report" | "lab_result" | ...
  title:          "Blood Test Results"
  description:    "Complete blood count"
  securityLevel:  "PRIVATE" | "RESTRICTED" | "INTERNAL" | "PUBLIC"
  documentDate:   "2026-03-05"
  tags:           '["blood","cbc"]'  (JSON string, optional)
}
```

Sent via `POST /medical-documents/upload-file` with `Content-Type: multipart/form-data`.

### 3. Controller receives the multipart request

**File:** `shiffa/src/medical_document/medical_document.controller.ts` → `uploadFile()`

- Uses `@UseInterceptors(FileInterceptor('file'))` from `@nestjs/platform-express` (Multer).
- Extracts the file buffer from `@UploadedFile()` and metadata from `@Body()`.
- Validates required fields, then delegates to the service.

### 4. Service validates, encrypts, and stores

**File:** `shiffa/src/medical_document/medical_document.service.ts` → `uploadFileLocally()`

#### 4a. Validation
- Checks file extension against allowlist: `pdf, jpg, jpeg, png, dicom, tiff, tif, doc, docx`
- Checks file size ≤ 50 MB
- Generates **SHA-256 hash** of the file buffer
- Checks for duplicate files by hash (throws `ConflictException` if found)

#### 4b. Encryption
- Generates a unique filename: `{uuid}.enc`
- Calls `FileEncryptionService.encryptBuffer(fileBuffer, { originalName, mimeType })`
  - Uses **AES-256-GCM** algorithm
  - Generates random **IV** (16 bytes)
  - Produces encrypted buffer + **auth tag** for integrity verification
  - Returns `{ encrypted: Buffer, metadata: EncryptedFileMetadata }`

```
EncryptedFileMetadata {
  version:      1          // encryption key version
  algorithm:    "aes-256-gcm"
  iv:           "base64..."
  authTag:      "base64..."
  originalName: "blood_test.pdf"
  mimeType:     "application/pdf"
  size:         123456     // original file size
}
```

#### 4c. Write to Disk
- **TODO: Replace with S3 `PutObjectCommand`**
- Writes encrypted buffer to: `<project>/uploads/medical-documents/{uuid}.enc`
- Writes metadata JSON to:    `<project>/uploads/medical-documents/{uuid}.enc.meta`

#### 4d. Save to Database
- Creates a `MedicalDocumentEntity` row with:
  - `fileUrl` = local path to the `.enc` file (TODO: S3 key/URL)
  - `fileHash` = SHA-256 hash
  - `encryptionMetadata` = JSON string of the encryption metadata
  - All other metadata fields (title, type, tags, security level, etc.)
- Fields like `title`, `fileUrl`, `fileHash`, `description` are **encrypted at rest** in the DB via TypeORM column transformers (separate from file encryption).

### 5. Response returned to frontend

The created `MedicalDocumentEntity` is returned as JSON. The store then calls `fetchPatientDocuments(userId)` to refresh the documents list in the UI.

---

## Download / View Flow

### 1. User clicks "View" or "Download" on a document card

**File:** `PatientManagement.vue` → `viewDocument(doc)` / `downloadFile(doc)`

### 2. Frontend requests decrypted file

**File:** `PatientManagement.ts` → `downloadDocument(documentId, userId)`

- Sends `GET /medical-documents/{id}/download?userId={userId}` with `responseType: 'blob'`

### 3. Backend decrypts and streams

**File:** `medical_document.service.ts` → `downloadDecryptedDocument()`

- Loads the document entity from DB
- Reads the encrypted file from disk (TODO: S3 `GetObjectCommand`)
- Parses the `encryptionMetadata` JSON
- Calls `FileEncryptionService.decryptBuffer(encryptedBuffer, metadata)`
  - Reconstructs the AES-256-GCM decipher with the stored IV + auth tag
  - Verifies integrity via GCM auth tag
  - Returns the original decrypted buffer
- Sets response headers: `Content-Type`, `Content-Disposition`, `Content-Length`
- Returns a `StreamableFile` wrapping the decrypted buffer

### 4. Frontend receives blob and opens/downloads

- `viewDocument`: creates a Blob URL and opens it in a new tab
- `downloadFile`: creates a Blob URL, creates a temporary `<a>` element, triggers download, then revokes the URL

---

## Security Layers

| Layer | What | How |
|-------|------|-----|
| **Transport** | Data in transit | HTTPS (TLS) |
| **File encryption** | File at rest on disk | AES-256-GCM with random IV per file |
| **DB column encryption** | Sensitive fields (title, URL, hash) | TypeORM transformer with AES encryption |
| **Access control** | Who can view/download | `DocumentAccessGuard` + `AuthGuard` |
| **Audit trail** | Who accessed what | `AuditInterceptor` on view/download/edit |
| **Deduplication** | Prevent duplicate uploads | SHA-256 hash comparison before upload |
| **File validation** | Malicious files | Extension allowlist + size limit (50MB) |

---

## Files Involved

| File | Role |
|------|------|
| `shiffaFront/app/pages/Doctor/PatientManagement.vue` | Upload modal UI (Doctor) |
| `shiffaFront/app/pages/Clinic/PatientManagement.vue` | Upload modal UI (Clinic Owner) |
| `shiffaFront/app/stores/doctor/PatientManagement.ts` | `uploadMedicalDocument()` and `downloadDocument()` actions |
| `shiffa/src/medical_document/medical_document.controller.ts` | `POST /upload-file` and `GET /:id/download` endpoints |
| `shiffa/src/medical_document/medical_document.service.ts` | `uploadFileLocally()` and `downloadDecryptedDocument()` |
| `shiffa/src/encryption/file-encryption.service.ts` | `encryptBuffer()` and `decryptBuffer()` methods |
| `shiffa/src/medical_document/entity/medical_document.entity.ts` | DB entity with encrypted columns |
| `shiffa/uploads/medical-documents/` | Local encrypted file storage (TODO: S3) |

---

## TODO: S3 Migration Checklist

When migrating from local storage to S3, update these locations (search for `TODO` comments):

1. **`medical_document.service.ts`**
   - `ensureUploadDir()` — remove (S3 handles buckets separately)
   - `uploadFileLocally()` — replace `fs.writeFile()` with `S3Client.send(PutObjectCommand)`
   - `uploadFileLocally()` — change `fileUrl` from local path to S3 key or presigned URL
   - `downloadDecryptedDocument()` — replace `fs.readFile()` with `S3Client.send(GetObjectCommand)`
2. **`medical_document.controller.ts`** — update JSDoc comments
3. **`.gitignore`** — remove `/uploads` entry
4. **Environment variables** — add `AWS_REGION`, `AWS_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
