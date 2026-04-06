# API Usage Examples

This document provides practical examples of how to use the Patient Management System APIs.

## Authentication Note
In production, all requests should include authentication headers. For now, examples show the basic request structure.

---

## 1. Clinic-Specific Patient Management

### 1.1 Create a Clinic Patient

```bash
POST /patient/clinic
Content-Type: application/json

{
  "clinicId": "550e8400-e29b-41d4-a716-446655440000",
  "dateOfBirth": "1990-05-15",
  "gender": "MALE",
  "bloodType": "O+",
  "height": 180,
  "weight": 75,
  "allergies": [
    "Penicillin",
    "Sulfonamides"
  ],
  "chronicConditions": [
    "Hypertension",
    "Type 2 Diabetes"
  ],
  "address": "123 Main Street, City, Country",
  "emergencyContactName": "John Doe",
  "emergencyContactPhone": "+1-555-0123",
  "emergencyContactRelation": "Brother",
  "documentConsent": true
}
```

**Response (201 Created)**:
```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "userId": null,
  "clinicId": "550e8400-e29b-41d4-a716-446655440000",
  "dateOfBirth": "1990-05-15",
  "gender": "MALE",
  "bloodType": "O+",
  "height": 180,
  "weight": 75,
  "allergies": ["Penicillin", "Sulfonamides"],
  "chronicConditions": ["Hypertension", "Type 2 Diabetes"],
  "address": "123 Main Street, City, Country",
  "emergencyContactName": "John Doe",
  "emergencyContactPhone": "+1-555-0123",
  "emergencyContactRelation": "Brother",
  "documentConsent": true,
  "isArchived": false,
  "archivedAt": null,
  "createdAt": "2026-02-10T10:30:00Z",
  "updatedAt": "2026-02-10T10:30:00Z",
  "clinic": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "Downtown Medical Clinic"
  },
  "user": null
}
```

---

### 1.2 Get All Patients in a Clinic

```bash
GET /patient/clinic/550e8400-e29b-41d4-a716-446655440000?page=1&limit=10
Content-Type: application/json
```

**Response (200 OK)**:
```json
{
  "data": [
    {
      "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      "clinicId": "550e8400-e29b-41d4-a716-446655440000",
      "userId": null,
      "dateOfBirth": "1990-05-15",
      "gender": "MALE",
      "bloodType": "O+",
      "createdAt": "2026-02-10T10:30:00Z",
      "isArchived": false
    },
    {
      "id": "a47ac10b-58cc-4372-a567-0e02b2c3d480",
      "clinicId": "550e8400-e29b-41d4-a716-446655440000",
      "userId": "e29b41d4-a716-446655440000-550e8400",
      "dateOfBirth": "1985-03-20",
      "gender": "FEMALE",
      "bloodType": "A+",
      "createdAt": "2026-02-09T14:20:00Z",
      "isArchived": false
    }
  ],
  "total": 2
}
```

---

### 1.3 Search Patients

```bash
GET /patient/clinic/550e8400-e29b-41d4-a716-446655440000/search?searchTerm=john&limit=20
Content-Type: application/json
```

**Response (200 OK)**:
```json
[
  {
    "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "clinicId": "550e8400-e29b-41d4-a716-446655440000",
    "user": {
      "id": "abc123",
      "firstName": "John",
      "lastName": "Smith",
      "phoneNumber": "+1-555-0100"
    }
  }
]
```

---

### 1.4 Update Patient Information

```bash
PUT /patient/f47ac10b-58cc-4372-a567-0e02b2c3d479
Content-Type: application/json

{
  "weight": 78,
  "allergies": [
    "Penicillin",
    "Sulfonamides",
    "NSAIDs"
  ],
  "address": "456 Oak Avenue, City, Country"
}
```

**Response (200 OK)**:
```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "weight": 78,
  "allergies": ["Penicillin", "Sulfonamides", "NSAIDs"],
  "address": "456 Oak Avenue, City, Country",
  "updatedAt": "2026-02-10T11:45:00Z"
}
```

---

### 1.5 Archive a Patient

```bash
DELETE /patient/f47ac10b-58cc-4372-a567-0e02b2c3d479
Content-Type: application/json
```

**Response (200 OK)**:
```json
{
  "message": "Patient f47ac10b-58cc-4372-a567-0e02b2c3d479 has been archived"
}
```

---

### 1.6 Restore an Archived Patient

```bash
POST /patient/f47ac10b-58cc-4372-a567-0e02b2c3d479/restore
Content-Type: application/json
```

**Response (200 OK)**:
```json
{
  "message": "Patient f47ac10b-58cc-4372-a567-0e02b2c3d479 has been restored"
}
```

---

## 2. Patient-User Account Linking

### 2.1 Link Clinic Patient to Existing User

**Scenario**: A patient walks in with a clinic patient record, but they claim they already have a user account in the system.

```bash
POST /patient/link-to-user
Content-Type: application/json

{
  "patientId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "userId": "e29b41d4-a716-446655440000-550e8400"
}
```

**Response (201 Created)**:
```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "userId": "e29b41d4-a716-446655440000-550e8400",
  "clinicId": "550e8400-e29b-41d4-a716-446655440000",
  "user": {
    "id": "e29b41d4-a716-446655440000-550e8400",
    "firstName": "John",
    "lastName": "Smith",
    "phoneNumber": "+1-555-0100",
    "role": "PATIENT"
  },
  "clinic": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "Downtown Medical Clinic"
  },
  "createdAt": "2026-02-10T10:30:00Z",
  "updatedAt": "2026-02-10T12:00:00Z"
}
```

---

### 2.2 Merge Clinic Patient with User Patient

**Scenario**: User already has a patient record in the system. Merge clinic data into the user's record.

```bash
POST /patient/f47ac10b-58cc-4372-a567-0e02b2c3d479/merge-with-user/e29b41d4-a716-446655440000-550e8400
Content-Type: application/json
```

**Process**:
1. Fetches clinic patient: `f47ac10b-58cc-4372-a567-0e02b2c3d479`
2. Fetches user patient: `e29b41d4-a716-446655440000-550e8400`
3. Merges clinic data into user patient (preserving existing data)
4. Archives the clinic patient record

**Response (200 OK)**:
```json
{
  "id": "e29b41d4-a716-446655440000-550e8400",
  "userId": "e29b41d4-a716-446655440000-550e8400",
  "clinicId": null,
  "dateOfBirth": "1990-05-15",
  "gender": "MALE",
  "bloodType": "O+",
  "height": 180,
  "weight": 78,
  "allergies": ["Penicillin", "NSAIDs"],
  "chronicConditions": ["Hypertension"],
  "address": "456 Oak Avenue, City, Country",
  "user": {
    "id": "e29b41d4-a716-446655440000-550e8400",
    "firstName": "John",
    "lastName": "Smith"
  },
  "updatedAt": "2026-02-10T12:15:00Z"
}
```

---

### 2.3 Unlink Patient from User

```bash
POST /patient/f47ac10b-58cc-4372-a567-0e02b2c3d479/unlink-from-user
Content-Type: application/json
```

**Response (200 OK)**:
```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "userId": null,
  "clinicId": "550e8400-e29b-41d4-a716-446655440000",
  "user": null,
  "updatedAt": "2026-02-10T12:30:00Z"
}
```

---

## 3. Clinical Notes System

### 3.1 Create a Clinical Note

```bash
POST /note
Content-Type: application/json

{
  "title": "Post-Appointment Follow-up",
  "content": "Patient presented with persistent headaches. Physical examination shows normal vital signs. No abnormalities detected on neurological exam. Prescribed ibuprofen 400mg TID for pain management. Advised patient to maintain hydration and get adequate rest. Recommended follow-up in 2 weeks if symptoms persist.",
  "noteType": "CLINICAL_NOTE",
  "patientId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "userId": "doctor123-user-id",
  "clinicId": "550e8400-e29b-41d4-a716-446655440000",
  "doctorId": "doctor-456",
  "isAfterVisitNote": true,
  "summary": "Patient presents with headaches. Conservative management initiated with ibuprofen. No urgent findings.",
  "followUpInstructions": "Return if symptoms worsen. Take medication with food. Avoid bright lights.",
  "prescriptionDetails": "Ibuprofen 400mg, three times daily for 7 days",
  "diagnosisCodes": ["R51.9", "G89.29"],
  "status": "DRAFT",
  "isVisibleToPatient": false,
  "nextAppointmentDate": "2026-02-24"
}
```

**Response (201 Created)**:
```json
{
  "id": "note-uuid-12345",
  "title": "Post-Appointment Follow-up",
  "content": "[encrypted]",
  "noteType": "CLINICAL_NOTE",
  "patientId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "userId": "doctor123-user-id",
  "clinicId": "550e8400-e29b-41d4-a716-446655440000",
  "doctorId": "doctor-456",
  "isAfterVisitNote": true,
  "summary": "[encrypted]",
  "followUpInstructions": "[encrypted]",
  "prescriptionDetails": "[encrypted]",
  "diagnosisCodes": ["R51.9", "G89.29"],
  "status": "DRAFT",
  "isVisibleToPatient": false,
  "isPatientAcknowledged": false,
  "nextAppointmentDate": "2026-02-24",
  "patient": {
    "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "userId": "e29b41d4-a716-446655440000-550e8400"
  },
  "createdAt": "2026-02-10T13:00:00Z",
  "updatedAt": "2026-02-10T13:00:00Z"
}
```

---

### 3.2 Get Patient's Notes

```bash
GET /note/patient/f47ac10b-58cc-4372-a567-0e02b2c3d479?page=1&limit=10
Content-Type: application/json
```

**Response (200 OK)**:
```json
{
  "data": [
    {
      "id": "note-uuid-12345",
      "title": "Post-Appointment Follow-up",
      "noteType": "CLINICAL_NOTE",
      "isVisibleToPatient": true,
      "isPatientAcknowledged": false,
      "createdAt": "2026-02-10T13:00:00Z"
    },
    {
      "id": "note-uuid-12346",
      "title": "Lab Results",
      "noteType": "LAB_NOTE",
      "isVisibleToPatient": true,
      "isPatientAcknowledged": true,
      "createdAt": "2026-02-09T09:30:00Z"
    }
  ],
  "total": 2
}
```

---

### 3.3 Get Notes Visible to Patient (Patient View)

```bash
GET /note/patient/f47ac10b-58cc-4372-a567-0e02b2c3d479/visible
Content-Type: application/json
```

**Response (200 OK)**:
```json
[
  {
    "id": "note-uuid-12345",
    "title": "Post-Appointment Follow-up",
    "content": "[decrypted content visible to patient]",
    "noteType": "CLINICAL_NOTE",
    "summary": "Patient presents with headaches...",
    "followUpInstructions": "Return if symptoms worsen...",
    "isPatientAcknowledged": false,
    "nextAppointmentDate": "2026-02-24",
    "createdAt": "2026-02-10T13:00:00Z"
  }
]
```

---

### 3.4 Update a Note

```bash
PUT /note/note-uuid-12345
Content-Type: application/json

{
  "content": "Patient presented with persistent headaches. Physical examination shows normal vital signs. No abnormalities detected on neurological exam. Prescribed ibuprofen 400mg TID for pain management. Advised patient to maintain hydration and get adequate rest. Follow-up recommended in 1 week.",
  "summary": "Updated summary after patient follow-up",
  "nextAppointmentDate": "2026-02-17"
}
```

**Response (200 OK)**:
```json
{
  "id": "note-uuid-12345",
  "title": "Post-Appointment Follow-up",
  "content": "[encrypted]",
  "summary": "[encrypted]",
  "nextAppointmentDate": "2026-02-17",
  "updatedAt": "2026-02-10T14:00:00Z"
}
```

---

### 3.5 Update Note Visibility

**Doctor makes note visible to patient**:

```bash
PUT /note/note-uuid-12345/visibility
Content-Type: application/json

{
  "isVisibleToPatient": true
}
```

**Response (200 OK)**:
```json
{
  "id": "note-uuid-12345",
  "title": "Post-Appointment Follow-up",
  "isVisibleToPatient": true,
  "updatedAt": "2026-02-10T14:30:00Z"
}
```

---

### 3.6 Patient Acknowledges Note

```bash
POST /note/note-uuid-12345/acknowledge
Content-Type: application/json

{
  "isPatientAcknowledged": true
}
```

**Response (200 OK)**:
```json
{
  "id": "note-uuid-12345",
  "title": "Post-Appointment Follow-up",
  "isPatientAcknowledged": true,
  "updatedAt": "2026-02-10T15:00:00Z"
}
```

---

### 3.7 Search Notes in Clinic

```bash
GET /note/clinic/550e8400-e29b-41d4-a716-446655440000/search?searchTerm=hypertension&limit=20
Content-Type: application/json
```

**Response (200 OK)**:
```json
[
  {
    "id": "note-uuid-12347",
    "title": "Hypertension Management Plan",
    "content": "[encrypted]",
    "noteType": "CLINICAL_NOTE",
    "diagnosisCodes": ["I10"],
    "createdAt": "2026-02-08T10:00:00Z"
  },
  {
    "id": "note-uuid-12348",
    "title": "Blood Pressure Monitoring",
    "content": "[encrypted]",
    "noteType": "FOLLOW_UP",
    "createdAt": "2026-02-05T14:30:00Z"
  }
]
```

---

### 3.8 Get Doctor's Notes

```bash
GET /note/doctor/doctor-456?clinicId=550e8400-e29b-41d4-a716-446655440000
Content-Type: application/json
```

**Response (200 OK)**:
```json
[
  {
    "id": "note-uuid-12345",
    "title": "Post-Appointment Follow-up",
    "noteType": "CLINICAL_NOTE",
    "patientId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "createdAt": "2026-02-10T13:00:00Z"
  },
  {
    "id": "note-uuid-12349",
    "title": "Treatment Plan Review",
    "noteType": "TREATMENT_PLAN",
    "patientId": "a47ac10b-58cc-4372-a567-0e02b2c3d480",
    "createdAt": "2026-02-09T11:00:00Z"
  }
]
```

---

### 3.9 Delete a Note

```bash
DELETE /note/note-uuid-12345
Content-Type: application/json
```

**Response (200 OK)**:
```json
{
  "message": "Note note-uuid-12345 has been deleted"
}
```

---

## Error Examples

### Invalid Request

```bash
POST /patient/clinic
Content-Type: application/json

{
  "dateOfBirth": "1990-05-15"
  // Missing required clinicId
}
```

**Response (400 Bad Request)**:
```json
{
  "statusCode": 400,
  "message": "clinicId is required for clinic patient creation",
  "error": "Bad Request"
}
```

---

### Resource Not Found

```bash
GET /patient/non-existent-uuid
Content-Type: application/json
```

**Response (404 Not Found)**:
```json
{
  "statusCode": 404,
  "message": "Patient with ID non-existent-uuid not found",
  "error": "Not Found"
}
```

---

### Access Denied

```bash
PUT /note/note-uuid-12345
Content-Type: application/json
X-User-ID: different-doctor-id

{
  "content": "Modified content"
}
```

**Response (403 Forbidden)**:
```json
{
  "statusCode": 403,
  "message": "Only the note creator can update this note",
  "error": "Forbidden"
}
```

---

### Duplicate Record

```bash
POST /patient/link-to-user
Content-Type: application/json

{
  "patientId": "clinic-patient-id",
  "userId": "user-id-that-already-has-patient"
}
```

**Response (409 Conflict)**:
```json
{
  "statusCode": 409,
  "message": "User already has a patient record. Consider merging records instead.",
  "error": "Conflict"
}
```

---

## Summary of Endpoints

### Patient Endpoints
| Method | URL | Purpose |
|--------|-----|---------|
| POST | `/patient` | Create user-linked patient |
| POST | `/patient/clinic` | Create clinic patient |
| GET | `/patient/:id` | Get patient by ID |
| GET | `/patient/user/:userId` | Get patient by user ID |
| GET | `/patient/clinic/:clinicId` | List clinic patients |
| GET | `/patient/clinic/:clinicId/search` | Search patients |
| PUT | `/patient/:id` | Update patient |
| DELETE | `/patient/:id` | Archive patient |
| POST | `/patient/:id/restore` | Restore patient |
| POST | `/patient/link-to-user` | Link to user |
| POST | `/patient/:id/merge-with-user/:userId` | Merge with user patient |
| POST | `/patient/:id/unlink-from-user` | Unlink from user |

### Note Endpoints
| Method | URL | Purpose |
|--------|-----|---------|
| POST | `/note` | Create note |
| GET | `/note/:id` | Get note |
| GET | `/note/patient/:patientId` | Get patient notes |
| GET | `/note/patient/:patientId/visible` | Get visible notes |
| GET | `/note/clinic/:clinicId` | List clinic notes |
| GET | `/note/doctor/:doctorId` | Get doctor notes |
| GET | `/note/appointment/:appointmentId` | Get appointment notes |
| GET | `/note/clinic/:clinicId/search` | Search notes |
| PUT | `/note/:id` | Update note |
| PUT | `/note/:id/visibility` | Change visibility |
| POST | `/note/:id/acknowledge` | Acknowledge note |
| DELETE | `/note/:id` | Delete note |

