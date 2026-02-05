# 🔐 Encryption Quick Start Guide

## ⚡ Quick Setup (5 minutes)

### 1. Generate Encryption Key
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 2. Add to `.env`
```env
ENCRYPTION_KEY=<your-generated-key-here>
ENCRYPTION_KEY_VERSION=1
```

### 3. Import Module
```typescript
// app.module.ts
import { EncryptionModule } from './encryption/encryption.module';

@Module({
    imports: [EncryptionModule],
})
export class AppModule {}
```

---

## 📦 Column Encryption (Automatic)

### Method 1: Service Layer (RECOMMENDED)

```typescript
// In your service
@Injectable()
export class PatientService {
    constructor(
        @InjectRepository(Patient)
        private patientRepo: Repository<Patient>,
        private encryption: EncryptionService,
    ) {}

    async create(data: CreatePatientDto) {
        const patient = new Patient();
        patient.name = data.name;
        patient.ssn = this.encryption.encrypt(data.ssn); // ✅ Encrypt
        return await this.patientRepo.save(patient);
    }

    async findOne(id: number) {
        const patient = await this.patientRepo.findOne({ where: { id } });
        patient.ssn = this.encryption.decrypt(patient.ssn); // ✅ Decrypt
        return patient;
    }
}
```

### Method 2: TypeORM Transformer

```typescript
import { EncryptionTransformer } from './encryption/encryption.transformer';

@Entity()
export class Patient {
    @Column({
        type: 'text',
        transformer: new EncryptionTransformer(encryptionService),
    })
    ssn: string; // Auto encrypted/decrypted
}
```

---

## 📁 File Encryption (Client-Side)

### Upload & Encrypt

```typescript
@Post('upload')
@UseInterceptors(FileInterceptor('file'))
async upload(@UploadedFile() file: Express.Multer.File) {
    const outputPath = `./encrypted/${uuid()}.enc`;
    
    await this.fileEncryption.encryptFile(
        file.path,      // Input
        outputPath,     // Output
        { originalName: file.originalname },
    );
    
    return { success: true };
}
```

### Download & Decrypt

```typescript
@Get('download/:id')
async download(@Param('id') id: string, @Res() res) {
    const tempPath = `./temp/${uuid()}.tmp`;
    
    await this.fileEncryption.decryptFile(
        `./encrypted/${id}.enc`,  // Encrypted file
        tempPath,                  // Decrypted output
    );
    
    res.download(tempPath);
}
```

---

## 🔄 Key Rotation

### What is it?
Periodically changing encryption keys for security (every 90 days).

### Quick Steps

1. **Generate new key**
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

2. **Update `.env`**
   ```env
   ENCRYPTION_KEY=<new-key>          # New key
   ENCRYPTION_KEY_VERSION=2          # Increment
   ENCRYPTION_KEY_V1=<old-key>       # Keep old
   ```

3. **Deploy & Rotate**
   ```bash
   # Restart app (now uses v2 for new data, v1 for old data)
   
   # Re-encrypt old data
   curl -X POST http://localhost:3000/admin/key-rotation/rotate
   ```

4. **Verify**
   ```bash
   curl http://localhost:3000/admin/key-rotation/status
   ```

---

## 🛡️ Production Checklist

- [x] Generate strong key (32 bytes)
- [x] Store key in secrets manager (AWS/Azure)
- [x] Never commit `.env` to git
- [x] Configure encrypted columns in `key-rotation.service.ts`
- [x] Test encryption/decryption
- [x] Setup key rotation schedule (every 90 days)
- [x] Backup database before rotation
- [x] Monitor rotation status
- [x] Document key rotation procedure

---

## 📊 Files Created

```
encryption/
├── encryption.service.ts           # Core encryption logic
├── encryption.transformer.ts       # TypeORM transformer
├── file-encryption.service.ts      # File encryption
├── key-rotation.service.ts         # Key rotation
├── encryption.module.ts            # Module definition
├── README.md                       # Full documentation
└── examples/
    ├── entity-encryption.example.ts
    ├── file-encryption.example.ts
    └── key-rotation.example.ts
```

---

## 🚀 Next Steps

1. **Review** [README.md](./README.md) for full documentation
2. **Configure** encrypted columns in `key-rotation.service.ts`
3. **Test** encryption/decryption in your services
4. **Setup** key rotation schedule
5. **Deploy** to production with secrets manager

---

## ❓ Common Questions

### Q: Which approach should I use for column encryption?
**A:** Service layer (manual) is most flexible and recommended for production.

### Q: How often should I rotate keys?
**A:** Every 90-180 days, or immediately if compromised.

### Q: Can I decrypt old data after key rotation?
**A:** Yes! The service keeps old keys (ENCRYPTION_KEY_V1, V2, etc.) for backwards compatibility.

### Q: What happens if I lose the encryption key?
**A:** Data cannot be recovered. Always backup keys securely!

### Q: Should I encrypt all columns?
**A:** No, only sensitive data (SSN, phone, medical records, etc.).

---

## 🆘 Troubleshooting

### "Invalid key length"
- Ensure key is exactly 32 bytes when base64 decoded
- Generate with: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

### "Decryption failed"
- Check ENCRYPTION_KEY_VERSION matches data version
- Ensure old keys (V1, V2) are available in environment

### "Key rotation timeout"
- Adjust batch size in `key-rotation.service.ts`
- Run during low-traffic hours

---

**Need Help?** See [README.md](./README.md) for detailed documentation.
