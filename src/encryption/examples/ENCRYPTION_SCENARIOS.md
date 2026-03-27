# Encryption & Key Rotation Scenarios - Complete Walkthrough

## Table of Contents
1. [Initial Setup](#initial-setup)
2. [Scenario 1: First Time Encryption](#scenario-1-first-time-encryption)
3. [Scenario 2: Reading Encrypted Data](#scenario-2-reading-encrypted-data)
4. [Scenario 3: Key Rotation (Re-encryption)](#scenario-3-key-rotation-re-encryption)
5. [Scenario 4: Automatic Entity Encryption](#scenario-4-automatic-entity-encryption)
6. [Scenario 5: Manual Encryption/Decryption](#scenario-5-manual-encryptiondecryption)
7. [Scenario 6: File Encryption](#scenario-6-file-encryption)
8. [Scenario 7: Scheduled Rotation Check](#scenario-7-scheduled-rotation-check)

---

## Initial Setup

### Environment Variables (.env)
```bash
# Current encryption key (256-bit, base64 encoded)
ENCRYPTION_KEY=YourBase64EncodedKey32BytesLongHere=

# Current key version
ENCRYPTION_KEY_VERSION=1
```

### Generate New Key
```bash
# Generate a new 256-bit key
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

---

## Scenario 1: First Time Encryption

### What Happens?

**User Action:** Save a patient record with SSN
```typescript
const patient = new Patient();
patient.name = "John Doe";
patient.ssn = "123-45-6789"; // Sensitive data
await patientRepository.save(patient);
```

### Step-by-Step Flow:

1. **TypeORM Interceptor Triggers**
   - The `@Column()` decorator with `EncryptionTransformer` intercepts the save

2. **Encryption Process** (`encrypt()` method):
   ```
   Input: "123-45-6789"
   
   ┌─────────────────────────────────────────┐
   │ Step 1: Generate Random IV (16 bytes)  │
   │ IV: f3a8b2c1d4e5f6g7h8i9j0k1l2m3n4o5 │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 2: Get Current Key Version (v1)   │
   │ Key: [32-byte key from ENCRYPTION_KEY]  │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 3: Create AES-256-GCM Cipher       │
   │ Algorithm: aes-256-gcm                  │
   │ Key: version 1 key                      │
   │ IV: generated random IV                 │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 4: Encrypt Data                    │
   │ Input: "123-45-6789"                    │
   │ Output: encrypted bytes                 │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 5: Get Auth Tag (16 bytes)        │
   │ Tag: [authentication tag for integrity] │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 6: Format Final String             │
   │ Format: v{version}:iv:authTag:encrypted │
   │ Output: "v1:f3a8b2==:x7k9==:p2q5r8=="  │
   └─────────────────────────────────────────┘
   ```

3. **Database Storage**
   ```sql
   INSERT INTO patient (name, ssn) 
   VALUES ('John Doe', 'v1:f3a8b2c1d4e5==:x7k9m3n4==:p2q5r8s9t0==');
   ```

### What's Stored in DB?
- **NOT**: `"123-45-6789"` (plaintext)
- **STORED**: `"v1:f3a8b2c1d4e5==:x7k9m3n4==:p2q5r8s9t0=="` (encrypted)

### Key Points:
✅ Each encryption uses a **unique random IV** (never reuse)  
✅ Version prefix `v1:` allows future key rotation  
✅ Auth tag ensures data hasn't been tampered with  
✅ All parts are base64 encoded for safe storage  

---

## Scenario 2: Reading Encrypted Data

### What Happens?

**User Action:** Retrieve a patient record
```typescript
const patient = await patientRepository.findOne({ where: { id: 1 } });
console.log(patient.ssn); // "123-45-6789" (decrypted automatically)
```

### Step-by-Step Flow:

1. **Database Query**
   ```sql
   SELECT id, name, ssn FROM patient WHERE id = 1;
   -- Returns: { id: 1, name: "John Doe", ssn: "v1:f3a8b2==:x7k9==:p2q5==" }
   ```

2. **Decryption Process** (`decrypt()` method):
   ```
   Input: "v1:f3a8b2c1d4e5==:x7k9m3n4==:p2q5r8s9t0=="
   
   ┌─────────────────────────────────────────┐
   │ Step 1: Parse Encrypted String          │
   │ Split by ':' delimiter                  │
   │ - Version: "v1" → 1                     │
   │ - IV: "f3a8b2c1d4e5=="                 │
   │ - Auth Tag: "x7k9m3n4=="              │
   │ - Encrypted Data: "p2q5r8s9t0=="      │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 2: Get Key for Version 1           │
   │ Load key from environment or cache      │
   │ Key: [32-byte key matching v1]          │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 3: Decode Base64 Components        │
   │ - IV: base64 → Buffer                   │
   │ - Auth Tag: base64 → Buffer             │
   │ - Encrypted: base64 string              │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 4: Create Decipher                 │
   │ Algorithm: aes-256-gcm                  │
   │ Key: version 1 key                      │
   │ IV: decoded IV                          │
   │ Auth Tag: decoded tag                   │
   └─────────────────────────────────────────┘
                    ↓
   ┌─────────────────────────────────────────┐
   │ Step 5: Verify & Decrypt                │
   │ - Verify auth tag (prevent tampering)  │
   │ - Decrypt data                          │
   │ Output: "123-45-6789"                   │
   └─────────────────────────────────────────┘
   ```

3. **Return to Application**
   ```typescript
   // User receives plaintext
   patient.ssn = "123-45-6789"
   ```

### Key Points:
✅ Automatic decryption by TypeORM transformer  
✅ Version detection allows using old keys  
✅ Auth tag verification prevents tampering  
✅ Throws error if wrong key or data corrupted  

---

## Scenario 3: Key Rotation (Re-encryption)

### Why Rotate Keys?

- **Security Best Practice**: Regular rotation limits damage if key is compromised
- **Compliance**: Many regulations require periodic key rotation
- **Key Compromise**: Respond to potential security breaches

### The Problem:
```
Database has records encrypted with OLD KEY (v1):
- Patient #1: SSN encrypted with v1
- Patient #2: SSN encrypted with v1
- Patient #3: SSN encrypted with v1

You want to use NEW KEY (v2) going forward
```

### Solution: Key Rotation

### Step 1: Generate New Key
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# Output: NewBase64KeyHere123456789ABCDEF=
```

### Step 2: Update Environment Variables
```bash
# .env file BEFORE rotation
ENCRYPTION_KEY=OldKeyVersion1Base64==
ENCRYPTION_KEY_VERSION=1

# .env file AFTER rotation
ENCRYPTION_KEY=NewBase64KeyHere123456789ABCDEF=  # NEW KEY
ENCRYPTION_KEY_VERSION=2                          # INCREMENT VERSION
ENCRYPTION_KEY_V1=OldKeyVersion1Base64==          # KEEP OLD KEY
```

### Step 3: Restart Application
```bash
# Application loads both keys:
# - Version 2 (current, for new encryptions)
# - Version 1 (legacy, for reading old data)
```

### Step 4: Trigger Key Rotation

**Option A: Manual API Call**
```bash
POST http://localhost:3000/admin/key-rotation/rotate
Authorization: Bearer <admin-token>
```

**Option B: Programmatically**
```typescript
await keyRotationService.rotateEncryptionKeys();
```

### Step 5: Re-encryption Process

```
┌─────────────────────────────────────────────────────────┐
│ FOR EACH TABLE COLUMN (patient.ssn, user.email, etc.)  │
└─────────────────────────────────────────────────────────┘
              ↓
┌─────────────────────────────────────────────────────────┐
│ Fetch Records in Batches (100 at a time)               │
│ SELECT id, ssn FROM patient                             │
│ WHERE ssn IS NOT NULL                                   │
│ ORDER BY id LIMIT 100 OFFSET 0                          │
└─────────────────────────────────────────────────────────┘
              ↓
┌─────────────────────────────────────────────────────────┐
│ FOR EACH RECORD in batch:                              │
│                                                         │
│ Record #1:                                              │
│ ┌──────────────────────────────────────────┐           │
│ │ Current: "v1:abc123==:def456==:ghi789==" │           │
│ │                                          │            │
│ │ Check: needsReEncryption() → TRUE       │            │
│ │ (Version 1 ≠ Current Version 2)         │            │
│ └──────────────────────────────────────────┘           │
│              ↓                                          │
│ ┌──────────────────────────────────────────┐           │
│ │ Step 1: Decrypt with OLD KEY (v1)       │           │
│ │ Result: "123-45-6789"                    │           │
│ └──────────────────────────────────────────┘           │
│              ↓                                          │
│ ┌──────────────────────────────────────────┐           │
│ │ Step 2: Encrypt with NEW KEY (v2)       │           │
│ │ - Generate new random IV                 │           │
│ │ - Use version 2 key                      │           │
│ │ - Encrypt plaintext                      │           │
│ │ Result: "v2:xyz789==:uvw456==:rst123==" │           │
│ └──────────────────────────────────────────┘           │
│              ↓                                          │
│ ┌──────────────────────────────────────────┐           │
│ │ Step 3: Update Database                  │           │
│ │ UPDATE patient                           │           │
│ │ SET ssn = 'v2:xyz789==:...'             │           │
│ │ WHERE id = 1                             │           │
│ └──────────────────────────────────────────┘           │
│                                                         │
│ Repeat for all records in batch...                     │
└─────────────────────────────────────────────────────────┘
              ↓
┌─────────────────────────────────────────────────────────┐
│ Fetch Next Batch (OFFSET 100)                          │
│ Continue until no more records                          │
└─────────────────────────────────────────────────────────┘
              ↓
┌─────────────────────────────────────────────────────────┐
│ COMMIT TRANSACTION                                      │
│ All records now encrypted with v2                       │
└─────────────────────────────────────────────────────────┘
```

### Database State After Rotation:

**BEFORE:**
```sql
id | name      | ssn
1  | John Doe  | v1:abc123==:def456==:ghi789==
2  | Jane Doe  | v1:xyz789==:uvw456==:rst123==
```

**AFTER:**
```sql
id | name      | ssn
1  | John Doe  | v2:new123==:new456==:new789==
2  | Jane Doe  | v2:key789==:key456==:key123==
```

### Key Points:
✅ Old key (v1) still loaded for backward compatibility  
✅ All data re-encrypted with new key (v2)  
✅ Transaction ensures atomicity (all or nothing)  
✅ Batching prevents memory issues with large datasets  
✅ Can still decrypt old records if rotation fails  

---

## Scenario 4: Automatic Entity Encryption

### Setup Entity with Encryption

```typescript
import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
import { EncryptionTransformer } from '../encryption/encryption.transformer';
import { EncryptionService } from '../encryption/encryption.service';

// Inject encryption service (done once in module)
const encryptionService = new EncryptionService(configService);

@Entity()
export class Patient {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    name: string;

    @Column({
        type: 'text',
        transformer: new EncryptionTransformer(encryptionService),
    })
    ssn: string;

    @Column({
        type: 'text',
        transformer: new EncryptionTransformer(encryptionService),
    })
    phone: string;

    @Column() // Not encrypted
    email: string;
}
```

### Workflow:

```
USER CODE: await repository.save(patient)
              ↓
┌──────────────────────────────────────────────┐
│ TypeORM: Before Insert/Update                │
│ - Check for transformers                     │
│ - Found transformer on 'ssn' column          │
│ - Found transformer on 'phone' column        │
└──────────────────────────────────────────────┘
              ↓
┌──────────────────────────────────────────────┐
│ Call transformer.to(value)                   │
│ - ssn: "123-45-6789" → encrypt()            │
│ - phone: "555-1234" → encrypt()             │
│ - email: "test@example.com" (no transform)  │
└──────────────────────────────────────────────┘
              ↓
┌──────────────────────────────────────────────┐
│ Execute SQL with encrypted values            │
│ INSERT INTO patient                          │
│ (name, ssn, phone, email) VALUES            │
│ ('John', 'v2:enc...', 'v2:enc...', 'test@') │
└──────────────────────────────────────────────┘

USER CODE: const patient = await repository.findOne(...)
              ↓
┌──────────────────────────────────────────────┐
│ Execute SQL Query                            │
│ SELECT * FROM patient WHERE id = 1           │
│ Returns: { ssn: 'v2:enc...', phone: 'v2:...'} │
└──────────────────────────────────────────────┘
              ↓
┌──────────────────────────────────────────────┐
│ TypeORM: After Query                         │
│ - Check for transformers                     │
│ - Call transformer.from(value)               │
└──────────────────────────────────────────────┘
              ↓
┌──────────────────────────────────────────────┐
│ Decrypt values                               │
│ - ssn: 'v2:enc...' → decrypt() → "123-45-6789" │
│ - phone: 'v2:enc...' → decrypt() → "555-1234"  │
│ - email: "test@example.com" (no transform)   │
└──────────────────────────────────────────────┘
              ↓
USER CODE: patient.ssn // "123-45-6789" (plaintext)
```

### Key Points:
✅ **Transparent**: Developers work with plaintext  
✅ **Automatic**: TypeORM handles encryption/decryption  
✅ **Selective**: Only specified columns encrypted  
✅ **No Code Changes**: Works with standard repository methods  

---

## Scenario 5: Manual Encryption/Decryption

### When to Use Manual Encryption?

- Custom queries (raw SQL)
- API input validation
- Third-party integrations
- Manual key rotation testing

### Using the Service Directly

```typescript
import { EncryptionService } from '../encryption/encryption.service';

export class MyService {
    constructor(private encryptionService: EncryptionService) {}

    async processData() {
        // Encrypt
        const plaintext = "sensitive data";
        const encrypted = this.encryptionService.encrypt(plaintext);
        console.log(encrypted); 
        // Output: "v2:abc123==:def456==:ghi789=="

        // Decrypt
        const decrypted = this.encryptionService.decrypt(encrypted);
        console.log(decrypted); 
        // Output: "sensitive data"

        // Check if needs re-encryption
        const oldData = "v1:old123==:old456==:old789==";
        const needsRotation = this.encryptionService.needsReEncryption(oldData);
        console.log(needsRotation); 
        // Output: true (v1 ≠ current v2)

        // Re-encrypt with current key
        const reEncrypted = this.encryptionService.reEncrypt(oldData);
        console.log(reEncrypted); 
        // Output: "v2:new123==:new456==:new789=="
    }
}
```

### Using the API Endpoints

```typescript
// Test encryption
POST /admin/encryption/test
{
  "text": "Hello World"
}
// Response:
{
  "statusCode": 200,
  "data": {
    "original": "Hello World",
    "encrypted": "v2:abc==:def==:ghi==",
    "decrypted": "Hello World",
    "match": true
  }
}

// Encrypt data
POST /admin/encryption/encrypt
{
  "text": "Sensitive data"
}
// Response:
{
  "statusCode": 200,
  "data": {
    "encrypted": "v2:xyz==:uvw==:rst=="
  }
}

// Decrypt data
POST /admin/encryption/decrypt
{
  "encryptedText": "v2:xyz==:uvw==:rst=="
}
// Response:
{
  "statusCode": 200,
  "data": {
    "decrypted": "Sensitive data"
  }
}
```

---

## Scenario 6: File Encryption

### Use Case: Encrypt medical documents

```typescript
import { FileEncryptionService } from '../encryption/file-encryption.service';

export class DocumentService {
    constructor(private fileEncryptionService: FileEncryptionService) {}

    async uploadDocument(filePath: string) {
        // Encrypt file
        const outputPath = `${filePath}.enc`;
        await this.fileEncryptionService.encryptFile(filePath, outputPath);
        
        // Delete original
        fs.unlinkSync(filePath);
        
        return outputPath;
    }

    async downloadDocument(encryptedPath: string) {
        // Decrypt file
        const outputPath = encryptedPath.replace('.enc', '');
        await this.fileEncryptionService.decryptFile(encryptedPath, outputPath);
        
        return outputPath;
    }
}
```

### File Rotation

```bash
POST /admin/key-rotation/rotate-files
{
  "filePaths": [
    "/uploads/document1.pdf.enc",
    "/uploads/document2.pdf.enc"
  ]
}
```

### Process:
```
For each file:
1. Read encrypted file
2. Decrypt with old key version
3. Re-encrypt with new key version
4. Write to temp file
5. Replace original with temp
6. Delete temp
```

---

## Scenario 7: Scheduled Rotation Check

### Automatic Monitoring

The system automatically checks for keys needing rotation:

```typescript
@Cron(CronExpression.EVERY_1ST_DAY_OF_MONTH_AT_MIDNIGHT)
async scheduledRotationCheck() {
    const status = await this.checkRotationStatus();
    
    if (status.columnsNeedingRotation.length > 0) {
        // Send alert to admin
        this.logger.warn('Key rotation needed!');
        // Could send email, Slack notification, etc.
    }
}
```

### Check Status Manually

```bash
GET /admin/key-rotation/status
```

Response:
```json
{
  "statusCode": 200,
  "data": {
    "totalColumns": 4,
    "columnsNeedingRotation": 2,
    "details": [
      {
        "table": "patient",
        "column": "ssn",
        "recordsNeedingRotation": 150
      },
      {
        "table": "medical_record",
        "column": "diagnosis",
        "recordsNeedingRotation": 300
      }
    ],
    "recommendation": "Key rotation recommended"
  }
}
```

---

## Security Best Practices

### 1. Key Storage
```bash
# ❌ NEVER DO THIS
ENCRYPTION_KEY=mySimplePassword123

# ✅ DO THIS
ENCRYPTION_KEY=Base64EncodedRandomKey32BytesLong==
```

### 2. Key Rotation Schedule
- **High Security**: Every 90 days
- **Medium Security**: Every 180 days
- **Low Security**: Annually

### 3. Key Version Management
```bash
# Keep old keys for at least one rotation cycle
ENCRYPTION_KEY=NewKey==          # v3 (current)
ENCRYPTION_KEY_VERSION=3
ENCRYPTION_KEY_V2=PreviousKey==  # v2 (can still decrypt)
ENCRYPTION_KEY_V1=OldestKey==    # v1 (emergency only)
```

### 4. Backup Before Rotation
```bash
# Always backup before rotation!
pg_dump -U user -d database > backup_before_rotation_$(date +%Y%m%d).sql
```

---

## Troubleshooting

### Error: "Encryption key version X not found"
**Cause**: Trying to decrypt data encrypted with key version not in environment

**Solution**: Add the old key to `.env`:
```bash
ENCRYPTION_KEY_V1=OldKeyBase64==
```

### Error: "Invalid encrypted data format"
**Cause**: Data is corrupted or not encrypted

**Solution**: Check data format, should be `v{version}:iv:tag:encrypted`

### Error: "Unsupported state or unable to authenticate data"
**Cause**: Wrong key, corrupted data, or tampered auth tag

**Solution**: 
1. Verify correct key version
2. Check database backup
3. Restore from backup if necessary

---

## Summary

| Scenario | When | How | Result |
|----------|------|-----|--------|
| **First Encryption** | New data saved | Auto via transformer | Data encrypted with current key |
| **Reading Data** | Query database | Auto via transformer | Data decrypted transparently |
| **Key Rotation** | Security policy/breach | Manual trigger | All data re-encrypted with new key |
| **Entity Encryption** | Standard CRUD | TypeORM transformer | Automatic encrypt/decrypt |
| **Manual Encryption** | Custom queries | Direct service call | Full control over process |
| **File Encryption** | Upload documents | File encryption service | Files encrypted on disk |
| **Rotation Check** | Scheduled/manual | Cron or API | Identify data needing rotation |

This system provides **defense in depth** with multiple layers of security while maintaining ease of use for developers! 🔒
