# Medical Records System - Database Migration Guide

## Pre-Migration Checklist

- [ ] Backup existing database
- [ ] Stop application server
- [ ] Verify PostgreSQL is running
- [ ] Check available disk space
- [ ] Document current schema state

## Migration Strategy

### Option 1: TypeORM Migrations (Recommended)

#### Step 1: Generate Migration

```bash
cd d:\shiffa
npm run typeorm migration:generate -- --name AddMedicalRecordsSchema
```

This will create a new migration file in `src/database/migrations/`.

#### Step 2: Review Generated Migration

The migration file will look like:

```typescript
// src/database/migrations/[timestamp]-AddMedicalRecordsSchema.ts
import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class AddMedicalRecordsSchema implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Medical Document Table
    await queryRunner.createTable(
      new Table({
        name: 'medical_document',
        columns: [
          // ... column definitions
        ],
        indices: [
          // ... index definitions
        ],
      }),
    );

    // Medical Record Table
    await queryRunner.createTable(
      new Table({
        name: 'medical_record',
        columns: [
          // ... column definitions
        ],
        indices: [
          // ... index definitions
        ],
      }),
    );

    // Document-Record Link Table
    await queryRunner.createTable(
      new Table({
        name: 'document_record_link',
        columns: [
          // ... column definitions
        ],
        indices: [
          // ... index definitions
        ],
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('document_record_link');
    await queryRunner.dropTable('medical_record');
    await queryRunner.dropTable('medical_document');
  }
}
```

#### Step 3: Run Migration

```bash
npm run typeorm migration:run
```

Or with specific database connection:

```bash
npm run typeorm migration:run -- --connection "default"
```

### Option 2: Manual SQL Migration

#### Step 1: Connect to Database

```bash
psql -U postgres -d shiffa_db
```

#### Step 2: Create Medical Document Table

```sql
-- Create medical_document table
CREATE TABLE IF NOT EXISTS medical_document (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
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
  appointment_id UUID REFERENCES appointment(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP WITH TIME ZONE,
  security_level VARCHAR(50) NOT NULL DEFAULT 'PRIVATE',
  is_verified BOOLEAN DEFAULT FALSE,
  verified_by UUID REFERENCES "user"(id) ON DELETE SET NULL,
  tags TEXT[] DEFAULT ARRAY[]::TEXT[],
  pages INTEGER DEFAULT 1,
  document_date DATE NOT NULL,
  
  CONSTRAINT valid_file_extension CHECK (
    file_extension IN ('pdf', 'jpg', 'jpeg', 'png', 'dicom', 'tiff', 'tif')
  ),
  CONSTRAINT valid_security_level CHECK (
    security_level IN ('PUBLIC', 'PRIVATE', 'CONFIDENTIAL', 'RESTRICTED')
  ),
  CONSTRAINT valid_uploader_type CHECK (
    uploader_type IN ('USER', 'DOCTOR', 'CLINIC', 'LAB', 'SYSTEM')
  )
);

-- Create indices for medical_document
CREATE INDEX idx_medical_document_user_id ON medical_document(user_id);
CREATE INDEX idx_medical_document_created_at ON medical_document(created_at);
CREATE INDEX idx_medical_document_document_type ON medical_document(document_type);
CREATE INDEX idx_medical_document_is_verified ON medical_document(is_verified);
CREATE INDEX idx_medical_document_file_hash ON medical_document(file_hash);
CREATE INDEX idx_medical_document_security_level ON medical_document(security_level);
CREATE INDEX idx_medical_document_appointment_id ON medical_document(appointment_id);

-- Add comment to table
COMMENT ON TABLE medical_document IS 'Stores uploaded medical files with encryption and security controls';
```

#### Step 3: Create Medical Record Table

```sql
-- Create medical_record table
CREATE TABLE IF NOT EXISTS medical_record (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  record_type VARCHAR(100) NOT NULL,
  data JSONB NOT NULL,
  created_by UUID NOT NULL,
  created_by_type VARCHAR(50) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  last_updated TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT valid_record_type CHECK (
    record_type IN (
      'VITAL_SIGNS', 'LAB_RESULT', 'DIAGNOSIS', 'MEDICATION',
      'ALLERGY', 'IMMUNIZATION', 'PROCEDURE', 'NOTE', 'IMAGING', 'OTHER'
    )
  )
);

-- Create indices for medical_record
CREATE INDEX idx_medical_record_user_id ON medical_record(user_id);
CREATE INDEX idx_medical_record_record_type ON medical_record(record_type);
CREATE INDEX idx_medical_record_created_by ON medical_record(created_by);
CREATE INDEX idx_medical_record_created_at ON medical_record(created_at);
CREATE INDEX idx_medical_record_data ON medical_record USING GIN (data);
CREATE INDEX idx_medical_record_user_type ON medical_record(user_id, record_type);

-- Add comment to table
COMMENT ON TABLE medical_record IS 'Stores structured medical data with flexible JSON schemas';
```

#### Step 4: Create Document-Record Link Table

```sql
-- Create document_record_link table
CREATE TABLE IF NOT EXISTS document_record_link (
  document_id UUID NOT NULL REFERENCES medical_document(id) ON DELETE CASCADE,
  record_id UUID NOT NULL REFERENCES medical_record(id) ON DELETE CASCADE,
  relationship_type VARCHAR(100),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  
  PRIMARY KEY (document_id, record_id),
  CONSTRAINT valid_relationship_type CHECK (
    relationship_type IN (
      'SOURCE_DOCUMENT', 'SUPPORTING_EVIDENCE', 'PRESCRIPTION',
      'IMAGING_REPORT', 'INTERPRETATION', 'REFERENCE'
    )
  )
);

-- Create indices for document_record_link
CREATE INDEX idx_document_record_link_record_id ON document_record_link(record_id);
CREATE INDEX idx_document_record_link_relationship_type ON document_record_link(relationship_type);
CREATE INDEX idx_document_record_link_created_at ON document_record_link(created_at);

-- Add comment to table
COMMENT ON TABLE document_record_link IS 'Links documents to records in many-to-many relationship';
```

#### Step 5: Verify Migration

```sql
-- Check tables exist
SELECT table_name 
FROM information_schema.tables 
WHERE table_name IN ('medical_document', 'medical_record', 'document_record_link');

-- Check columns for medical_document
\d medical_document

-- Check columns for medical_record
\d medical_record

-- Check columns for document_record_link
\d document_record_link

-- Check indices
SELECT indexname FROM pg_indexes 
WHERE tablename IN ('medical_document', 'medical_record', 'document_record_link');
```

### Step 3: Verify All Indices

```sql
-- Show all indices for medical tables
SELECT 
  schemaname,
  tablename,
  indexname,
  indexdef
FROM pg_indexes 
WHERE tablename IN ('medical_document', 'medical_record', 'document_record_link')
ORDER BY tablename, indexname;
```

## Post-Migration Steps

### 1. Verify Schema
```sql
-- Check table structure
\d medical_document
\d medical_record
\d document_record_link

-- Count rows (should be 0 after migration)
SELECT COUNT(*) FROM medical_document;
SELECT COUNT(*) FROM medical_record;
SELECT COUNT(*) FROM document_record_link;

-- Check constraints
SELECT constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_name IN ('medical_document', 'medical_record', 'document_record_link');
```

### 2. Test Connectivity
```bash
# Start your application
npm run start:dev

# Check logs for TypeORM connection success
# Should see: "Database connected successfully"
```

### 3. Verify Permissions
```sql
-- Ensure application user has proper permissions
GRANT ALL ON medical_document TO shiffa_user;
GRANT ALL ON medical_record TO shiffa_user;
GRANT ALL ON document_record_link TO shiffa_user;

-- Grant sequence permissions for UUID generation
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO shiffa_user;
```

### 4. Create Sample Data (Optional)
```sql
-- Insert sample user (adjust user_id as needed)
INSERT INTO medical_document (
  user_id, uploader_id, uploader_type, document_type,
  title, file_url, file_hash, file_size, file_extension,
  document_date, created_at
) VALUES (
  '550e8400-e29b-41d4-a716-446655440000',
  '550e8400-e29b-41d4-a716-446655440001',
  'DOCTOR',
  'LAB_REPORT',
  'Sample Lab Report',
  's3://bucket/sample.pdf',
  'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3',
  2048576,
  'pdf',
  '2024-01-15',
  CURRENT_TIMESTAMP
);

-- Verify insert
SELECT * FROM medical_document LIMIT 1;
```

## Rollback Procedure

### If Using TypeORM Migrations

```bash
# Rollback last migration
npm run typeorm migration:revert

# Rollback multiple migrations
npm run typeorm migration:revert
npm run typeorm migration:revert
```

### If Manual SQL Migration

```sql
-- Drop tables in reverse order (respecting foreign keys)
DROP TABLE IF EXISTS document_record_link CASCADE;
DROP TABLE IF EXISTS medical_record CASCADE;
DROP TABLE IF EXISTS medical_document CASCADE;

-- Verify tables are gone
SELECT table_name FROM information_schema.tables 
WHERE table_name IN ('medical_document', 'medical_record', 'document_record_link');
```

## Encryption Considerations

TypeORM's encryption transformer will handle encryption/decryption automatically:

```typescript
// In entity definition (already configured)
@Column({ type: 'text', transformer: getEncryptionTransformer() })
title: string;

// Data is stored encrypted in database
// SELECT title FROM medical_document; -- Shows encrypted data

// But when accessed through ORM, it's automatically decrypted
const doc = await medicalDocumentRepository.findOne(id);
console.log(doc.title); // Shows decrypted title
```

## Performance Optimization

### 1. Analyze Query Performance
```sql
-- Enable query analysis
EXPLAIN ANALYZE
SELECT * FROM medical_document 
WHERE user_id = '550e8400-e29b-41d4-a716-446655440000'
ORDER BY created_at DESC
LIMIT 10;
```

### 2. Update Statistics
```sql
-- Update table statistics for query planner
ANALYZE medical_document;
ANALYZE medical_record;
ANALYZE document_record_link;
```

### 3. Monitor Indices
```sql
-- Check index usage
SELECT 
  schemaname,
  tablename,
  indexname,
  idx_scan as "# of scans",
  idx_tup_read as "# of rows read",
  idx_tup_fetch as "# of rows fetched"
FROM pg_stat_user_indexes
WHERE tablename IN ('medical_document', 'medical_record', 'document_record_link');
```

## Backup and Recovery

### Before Migration - Create Backup
```bash
# Backup entire database
pg_dump -U postgres shiffa_db > shiffa_backup_$(date +%Y%m%d_%H%M%S).sql

# Backup just user table (for safety during migration)
pg_dump -U postgres -t "user" shiffa_db > user_backup_$(date +%Y%m%d_%H%M%S).sql
```

### If Needed - Restore from Backup
```bash
# Restore entire database
psql -U postgres shiffa_db < shiffa_backup_20240115_101530.sql

# Restore specific tables
psql -U postgres shiffa_db < user_backup_20240115_101530.sql
```

## Troubleshooting

### Issue: Foreign Key Constraint Violation
```bash
# Error: violates foreign key constraint "fk_medical_document_user_id"
# Solution: Ensure all referenced users exist before creating documents
```

### Issue: UUID Generation
```bash
# If using gen_random_uuid() and it's not available
# Solution: Ensure uuid-ossp extension is enabled

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
```

### Issue: JSONB Not Available
```bash
# If JSONB type is not recognized (PostgreSQL < 9.4)
# Solution: Use TEXT or upgrade PostgreSQL to 9.4+
ALTER TABLE medical_record ALTER COLUMN data TYPE TEXT USING data::text;
```

### Issue: GIN Index Not Available
```bash
# Error: index method "gin" does not exist
# Solution: This requires PostgreSQL with GIN support (9.1+)
# For older versions, use:
CREATE INDEX idx_medical_record_data ON medical_record USING btree (data);
```

## Migration Checklist

- [ ] Backup database before migration
- [ ] Stop application server
- [ ] Run migration (TypeORM or manual SQL)
- [ ] Verify all tables created successfully
- [ ] Verify all indices created
- [ ] Test connectivity from application
- [ ] Verify constraints are in place
- [ ] Test encryption/decryption
- [ ] Load test with sample queries
- [ ] Monitor performance metrics
- [ ] Start application server
- [ ] Monitor logs for any errors
- [ ] Verify API endpoints are functional
- [ ] Test complete workflow (upload → create record → link)

## Performance Baselines

After migration, establish baseline performance:

```sql
-- Query execution time baseline
SELECT COUNT(*) FROM medical_document;
-- Expected: < 1ms for empty table

SELECT * FROM medical_document 
WHERE user_id = '550e8400-e29b-41d4-a716-446655440000'
ORDER BY created_at DESC LIMIT 10;
-- Expected: < 10ms with index

-- Full-text search baseline
SELECT * FROM medical_record
WHERE data::text ILIKE '%diabetes%'
LIMIT 10;
-- Expected: < 100ms initially
```

## Next Steps

1. Execute the migration
2. Run the application and verify logs show successful database connection
3. Test API endpoints with sample data
4. Monitor query performance
5. Set up automated backups
6. Configure query logging for slow queries
7. Set up monitoring alerts for table growth

