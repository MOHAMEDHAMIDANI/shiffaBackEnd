# Comprehensive Patient Management System Documentation

## Overview

This document describes the implementation of a comprehensive patient management system with three core features:

1. **Clinic-Specific Patient Management** - Clinics can create and manage patient records privately
2. **Patient-User Account Linking** - Link clinic patient records to existing user accounts
3. **Clinical Notes System** - Doctors can create and manage clinical notes attached to patient records

---

## 1. Clinic-Specific Patient Management

### Purpose
Clinics can create, read, update, and archive patient records that are private to their clinic. This prevents data duplication and maintains clinic-specific patient information.

### Key Features

#### 1.1 Create Patient Records
- **Endpoint**: `POST /patient/clinic`
- **DTO**: `CreateClinicPatientDto`
- **Description**: Clinics create temporary patient records not yet linked to user accounts
- **Required Fields**: `clinicId`
- **Optional Fields**: Medical information (DOB, gender, blood type, allergies, etc.)

```typescript
// Example request
POST /patient/clinic
{
  "clinicId": "uuid",
  "dateOfBirth": "1990-01-15",
  "gender": "MALE",
  "bloodType": "O+",
  "height": 180,
  "weight": 75,
  "allergies": ["Penicillin"],
  "chronicConditions": ["Hypertension"]
}
```

#### 1.2 Read Patient Records
- **Get Patient by ID**: `GET /patient/:id`
- **Get Clinic Patients**: `GET /patient/clinic/:clinicId?page=1&limit=10`
- **Search Patients**: `GET /patient/clinic/:clinicId/search?searchTerm=john`

#### 1.3 Update Patient Information
- **Endpoint**: `PUT /patient/:id`
- **DTO**: `UpdatePatientDto` (partial update)
- **Note**: Cannot change `userId` once set

#### 1.4 Archive Patient Records (Soft Delete)
- **Archive**: `DELETE /patient/:id`
- **Restore**: `POST /patient/:id/restore`
- **Benefits**:
  - Maintains audit trail
  - Complies with data retention policies
  - Prevents accidental deletion
  - Allows data recovery

### Database Schema Changes

#### PatientEntity Updates
```typescript
@Entity('patient')
export class PatientEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // User link (optional)
  @OneToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true, unique: true })
  userId: string;

  // Clinic link (optional)
  @ManyToOne(() => ClinicEntity, { nullable: true })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id', nullable: true })
  @Index()
  clinicId: string;

  // ... other fields ...

  // Soft delete fields
  @Column({ type: 'boolean', default: false })
  @Index()
  isArchived: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date;

  // Timestamps
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
```

---

## 2. Patient-User Account Linking

### Purpose
When a patient claims they already have a user account, clinic staff can link the clinic's patient record to the existing user account. This merges clinic data with user data while preventing duplication.

### Workflow

#### 2.1 Link Patient to User
**Endpoint**: `POST /patient/link-to-user`

**Process**:
1. Validate clinic patient exists
2. Verify user exists with role USER or PATIENT
3. Check user doesn't already have a patient record
4. Link clinic patient to user (sets `userId`)
5. Return updated patient record

**DTO**: `LinkPatientToUserDto`
```typescript
{
  "patientId": "clinic-patient-uuid",
  "userId": "existing-user-uuid"
}
```

**Response**: Updated `PatientEntity` with `userId` set

#### 2.2 Merge Clinic Patient with User Patient
**Endpoint**: `POST /patient/:clinicPatientId/merge-with-user/:userId`

**Process**:
1. Fetch clinic patient record
2. Fetch existing user patient record
3. Merge clinic data into user patient (preserves user data, fills missing fields)
4. Archive clinic patient record
5. Return merged patient record

**Merge Strategy**:
- Priority: Keep user's existing data
- Fill missing fields from clinic patient
- Merge arrays (allergies, chronic conditions)

**Example**:
```
User Patient: { allergies: ["Aspirin"], height: 180 }
Clinic Patient: { allergies: ["Penicillin"], weight: 75 }
Result: { allergies: ["Aspirin"], height: 180, weight: 75 }
```

#### 2.3 Unlink Patient from User
**Endpoint**: `POST /patient/:id/unlink-from-user`

**Process**:
1. Verify patient is linked to user
2. Clear `userId` field
3. Return updated patient record
4. Note: Clinic record remains intact

### Benefits
- Prevents patient record duplication
- Maintains data integrity
- Preserves clinic-specific information
- Enables seamless user account linking
- Supports audit trail of linking operations

---

## 3. Clinical Notes System

### Purpose
Doctors can create comprehensive clinical notes attached to patient records. Notes contain clinical observations, treatment plans, and information for other doctors. Access is controlled based on user role and note visibility settings.

### Key Features

#### 3.1 Create Clinical Note
**Endpoint**: `POST /note`

**DTO**: `CreateNoteDto`

**Required Fields**:
- `title` - Note title (max 200 chars)
- `content` - Note content (free-form text)
- `noteType` - Type of note (max 50 chars)
- `patientId` - Associated patient
- `userId` - Note creator
- `clinicId` - Associated clinic

**Optional Fields**:
- `appointmentId` - Associated appointment
- `doctorId` - Associated doctor
- `isAfterVisitNote` - Boolean flag
- `summary` - Brief summary
- `followUpInstructions` - Follow-up guidance
- `prescriptionDetails` - Prescription info
- `diagnosisCodes` - Array of diagnosis codes
- `status` - Document status (DRAFT, PUBLISHED, etc.)
- `signatureUrl` - Digital signature URL
- `isVisibleToPatient` - Patient visibility flag
- `nextAppointmentDate` - Next appointment date

**Example Request**:
```json
POST /note
{
  "title": "Post-Appointment Notes - Patient Follow-up",
  "content": "Patient presented with persistent headaches. Physical examination shows no abnormalities. Prescribed ibuprofen 400mg. Advised rest and hydration.",
  "noteType": "CLINICAL_NOTE",
  "patientId": "patient-uuid",
  "userId": "doctor-uuid",
  "clinicId": "clinic-uuid",
  "doctorId": "doctor-uuid",
  "summary": "Headache management with conservative treatment",
  "isVisibleToPatient": true,
  "isAfterVisitNote": true,
  "diagnosisCodes": ["G89.29", "R51"]
}
```

#### 3.2 Read Clinical Notes

**Get Note by ID**:
```
GET /note/:id
```

**Get Patient's Notes**:
```
GET /note/patient/:patientId?page=1&limit=10
```

**Get Notes Visible to Patient**:
```
GET /note/patient/:patientId/visible
```

**Get Clinic Notes**:
```
GET /note/clinic/:clinicId?page=1&limit=10
```

**Get Doctor's Notes**:
```
GET /note/doctor/:doctorId?clinicId=clinic-uuid
```

**Get Appointment Notes**:
```
GET /note/appointment/:appointmentId
```

**Search Notes**:
```
GET /note/clinic/:clinicId/search?searchTerm=diagnosis&limit=20
```

#### 3.3 Update Clinical Note
**Endpoint**: `PUT /note/:id`

**Access Control**: Only the creator (userId) can update

**Restrictions**:
- Cannot change associated patient
- Cannot change associated clinic
- Other fields are updatable

#### 3.4 Manage Note Visibility
**Endpoint**: `PUT /note/:id/visibility`

**Purpose**: Control whether patient can view the note

**DTO**: `UpdateNoteVisibilityDto`
```json
{
  "isVisibleToPatient": true
}
```

**Access Control**: Only creator can change visibility

#### 3.5 Patient Acknowledges Note
**Endpoint**: `POST /note/:id/acknowledge`

**Purpose**: Patient marks they have read and understood the note

**Restrictions**:
- Only associated patient can acknowledge
- Note must be visible to patient

#### 3.6 Delete Clinical Note
**Endpoint**: `DELETE /note/:id`

**Access Control**: Only creator can delete

**Optional**: Could restrict deletion to DRAFT notes only

### Database Schema

#### NoteEntity Updates
```typescript
@Entity('note')
export class NoteEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200, transformer: getEncryptionTransformer() })
  title: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  content: string;

  @Column({ type: 'varchar', length: 50 })
  noteType: string;

  // Patient association (required)
  @ManyToOne(() => PatientEntity, { nullable: false })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id' })
  @Index()
  patientId: string;

  // Optional appointment association
  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  // Creator (required)
  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  // Clinic (required)
  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  @Index()
  clinicId: string;

  // Doctor association (optional)
  @ManyToOne(() => DoctorEntity, { nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id', nullable: true })
  doctorId: string;

  // Note metadata
  @Column({ type: 'boolean', default: false })
  isAfterVisitNote: boolean;

  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() })
  summary: string;

  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() })
  followUpInstructions: string;

  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() })
  prescriptionDetails: string;

  @Column({
    type: 'text',
    array: true,
    default: () => "'{}'",
    transformer: getEncryptionTransformer(),
  })
  diagnosisCodes: string[];

  // Status
  @Column({
    type: 'enum',
    enum: document_status,
    default: document_status.DRAFT,
  })
  status: document_status;

  // Signature and acknowledgment
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() })
  signatureUrl: string;

  @Column({ type: 'boolean', default: false })
  isPatientAcknowledged: boolean;

  // Patient visibility
  @Column({ type: 'boolean', default: false })
  @Index()
  isVisibleToPatient: boolean;

  // Follow-up
  @Column({ type: 'date', nullable: true })
  nextAppointmentDate: Date;

  // Timestamps
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
```

### Access Control Policy

Notes implement a flexible access control system:

| Role | Can Create | Can Read | Can Update | Can Delete | Can Share |
|------|-----------|----------|-----------|-----------|-----------|
| Creator (Doctor) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Patient (if visible) | ✗ | ✓ | ✗ | ✗ | ✗ |
| Clinic Staff | ✓ | ✓ | ✗ | ✗ | ✓ |
| Other Doctors | ✗ | ✗ | ✗ | ✗ | ✗ |

### Security & Privacy

1. **Encryption**: All sensitive content (title, content, summary, etc.) is encrypted at rest using `getEncryptionTransformer()`
2. **Access Control**: Role-based and user-based access enforcement
3. **Audit Trail**: Creation and modification timestamps tracked
4. **Patient Visibility**: Doctors control what patients can see
5. **Acknowledgment**: Track patient acknowledgment of notes

---

## API Endpoints Summary

### Patient Management

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `POST` | `/patient` | Create patient linked to user |
| `POST` | `/patient/clinic` | Create clinic-specific patient |
| `GET` | `/patient/:id` | Get patient by ID |
| `GET` | `/patient/user/:userId` | Get patient by user ID |
| `GET` | `/patient/clinic/:clinicId` | List clinic patients (paginated) |
| `GET` | `/patient/clinic/:clinicId/search` | Search clinic patients |
| `PUT` | `/patient/:id` | Update patient information |
| `DELETE` | `/patient/:id` | Archive patient |
| `POST` | `/patient/:id/restore` | Restore archived patient |
| `POST` | `/patient/link-to-user` | Link clinic patient to user |
| `POST` | `/patient/:clinicPatientId/merge-with-user/:userId` | Merge clinic patient with user patient |
| `POST` | `/patient/:id/unlink-from-user` | Unlink patient from user |

### Clinical Notes

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `POST` | `/note` | Create clinical note |
| `GET` | `/note/:id` | Get note by ID |
| `GET` | `/note/patient/:patientId` | Get patient's notes (paginated) |
| `GET` | `/note/patient/:patientId/visible` | Get notes visible to patient |
| `GET` | `/note/clinic/:clinicId` | List clinic notes (paginated) |
| `GET` | `/note/doctor/:doctorId` | Get doctor's notes |
| `GET` | `/note/appointment/:appointmentId` | Get appointment notes |
| `GET` | `/note/clinic/:clinicId/search` | Search notes |
| `PUT` | `/note/:id` | Update note |
| `PUT` | `/note/:id/visibility` | Change note visibility |
| `POST` | `/note/:id/acknowledge` | Patient acknowledges note |
| `DELETE` | `/note/:id` | Delete note |

---

## Implementation Details

### Repositories

#### PatientRepository (`patient.repository.ts`)
Methods:
- `createPatient()` - Create user-linked patient
- `createClinicPatient()` - Create clinic patient
- `findPatientById()` - Find by ID
- `findPatientByUserId()` - Find by user ID
- `findPatientsByClinicId()` - Find all clinic patients
- `findPatientsByClinicIdPaginated()` - Paginated clinic patients
- `updatePatient()` - Update patient
- `archivePatient()` - Soft delete
- `restorePatient()` - Restore from archive
- `linkPatientToUser()` - Link clinic patient to user
- `unlinkPatientFromUser()` - Unlink from user
- `doesClinicHavePatient()` - Check clinic ownership
- `searchPatients()` - Search functionality

#### NoteRepository (`note.repository.ts`)
Methods:
- `createNote()` - Create note
- `findNoteById()` - Find by ID
- `findNotesByPatientId()` - Find patient notes
- `findNotesByPatientIdPaginated()` - Paginated patient notes
- `findNotesByClinicId()` - Find clinic notes
- `findNotesByClinicIdPaginated()` - Paginated clinic notes
- `findNotesByDoctorId()` - Find doctor notes
- `findNotesVisibleToPatient()` - Find visible notes
- `updateNote()` - Update note
- `deleteNote()` - Delete note
- `doesClinicOwnNote()` - Check clinic ownership
- `isNoteAccessibleToUser()` - Check access
- `searchNotes()` - Search functionality
- `findNotesByAppointmentId()` - Find appointment notes

### Services

#### PatientService (`patient.service.ts`)
- Full CRUD operations
- Clinic-specific patient management
- Patient-user linking workflow
- Data merging logic
- Archive/restore functionality

#### NoteService (`note.service.ts`)
- Note creation and management
- Access control enforcement
- Visibility management
- Patient acknowledgment tracking
- Search and filtering

---

## DTOs (Data Transfer Objects)

### Patient DTOs
- `CreatePatientDto` - Create user-linked patient
- `CreateClinicPatientDto` - Create clinic patient
- `UpdatePatientDto` - Update patient (PartialType)
- `LinkPatientToUserDto` - Link patient to user

### Note DTOs
- `CreateNoteDto` - Create clinical note
- `UpdateNoteDto` - Update note (PartialType)
- `UpdateNoteVisibilityDto` - Change visibility
- `AcknowledgeNoteDto` - Patient acknowledgment

---

## Migration Guide

### Database Changes

You'll need to create a TypeORM migration to:

1. **PatientEntity**:
   - Add `clinic_id` column (nullable)
   - Add `isArchived` column (default false)
   - Add `archivedAt` column (nullable)
   - Change `user_id` to nullable
   - Change `user_id` unique constraint (when clinic_id is present)

2. **NoteEntity**:
   - Add `patient_id` column (required)
   - Add `isVisibleToPatient` column (default false)
   - Create indexes on `patient_id` and `clinic_id`

---

## Testing Recommendations

### Unit Tests
- Patient service CRUD operations
- Patient linking logic
- Data merging algorithm
- Note access control
- Note visibility enforcement

### Integration Tests
- Patient-clinic relationships
- Patient-user linking workflow
- Note creation and retrieval
- Access control enforcement

### API Tests
- All endpoints with valid/invalid data
- Pagination handling
- Search functionality
- Error handling and validation

---

## Future Enhancements

1. **Batch Operations**
   - Bulk patient import
   - Batch note creation

2. **Advanced Filtering**
   - Filter by date range
   - Filter by note status
   - Filter by diagnosis codes

3. **Export Functionality**
   - Export patient records
   - Export notes as PDF

4. **Analytics**
   - Patient statistics
   - Note creation trends
   - Doctor productivity metrics

5. **Notifications**
   - Note creation notifications
   - Patient acknowledgment reminders
   - Follow-up appointment reminders

6. **Audit Logging**
   - Detailed audit trail
   - Who accessed what and when
   - Change history

---

## Error Handling

The implementation includes comprehensive error handling:

- `BadRequestException` - Invalid input
- `NotFoundException` - Resource not found
- `ConflictException` - Resource conflicts (e.g., duplicate patient)
- `ForbiddenException` - Access denied

All errors include descriptive messages for API clients.

---

## Notes

- All sensitive data is encrypted at rest using the encryption transformer
- Soft deletes preserve data for compliance and audit purposes
- Access control is enforced at the service layer
- Pagination is supported for large datasets
- Search functionality uses LIKE queries (consider full-text search for production)

