# Database Migration Guide

This guide provides step-by-step instructions for migrating the database to support the new Patient Management System.

## Overview

Two main tables need modifications:
1. **patient** - Add clinic support and soft-delete functionality
2. **note** - Add patient linkage and visibility controls

---

## Prerequisites

- Access to database client or migration tool
- Understanding of current database schema
- Backup of production database (recommended)
- Test environment for verification

---

## TypeORM Migration Script

Create a new migration file: `src/database/migrations/1707571200-patient-management-system.ts`

```typescript
import { MigrationInterface, QueryRunner, TableColumn, TableIndex } from 'typeorm';

export class PatientManagementSystem1707571200 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // ============================================
    // 1. Patient Table Modifications
    // ============================================

    // Add clinic_id column
    await queryRunner.addColumn(
      'patient',
      new TableColumn({
        name: 'clinic_id',
        type: 'uuid',
        isNullable: true,
      }),
    );

    // Add soft-delete columns
    await queryRunner.addColumn(
      'patient',
      new TableColumn({
        name: 'is_archived',
        type: 'boolean',
        default: false,
      }),
    );

    await queryRunner.addColumn(
      'patient',
      new TableColumn({
        name: 'archived_at',
        type: 'timestamptz',
        isNullable: true,
      }),
    );

    // Make user_id nullable
    await queryRunner.changeColumn(
      'patient',
      'user_id',
      new TableColumn({
        name: 'user_id',
        type: 'uuid',
        isNullable: true,
      }),
    );

    // Add indexes for performance
    await queryRunner.createIndex(
      'patient',
      new TableIndex({
        name: 'idx_patient_clinic_id',
        columnNames: ['clinic_id'],
      }),
    );

    await queryRunner.createIndex(
      'patient',
      new TableIndex({
        name: 'idx_patient_is_archived',
        columnNames: ['is_archived'],
      }),
    );

    // Add foreign key constraint for clinic
    await queryRunner.query(
      `ALTER TABLE patient ADD CONSTRAINT fk_patient_clinic_id 
       FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE SET NULL`,
    );

    // ============================================
    // 2. Note Table Modifications
    // ============================================

    // Add patient_id column (required)
    await queryRunner.addColumn(
      'note',
      new TableColumn({
        name: 'patient_id',
        type: 'uuid',
        isNullable: false,
      }),
    );

    // Add patient visibility column
    await queryRunner.addColumn(
      'note',
      new TableColumn({
        name: 'is_visible_to_patient',
        type: 'boolean',
        default: false,
      }),
    );

    // Add indexes
    await queryRunner.createIndex(
      'note',
      new TableIndex({
        name: 'idx_note_patient_id',
        columnNames: ['patient_id'],
      }),
    );

    await queryRunner.createIndex(
      'note',
      new TableIndex({
        name: 'idx_note_is_visible_to_patient',
        columnNames: ['is_visible_to_patient'],
      }),
    );

    // Add foreign key constraint for patient
    await queryRunner.query(
      `ALTER TABLE note ADD CONSTRAINT fk_note_patient_id 
       FOREIGN KEY (patient_id) REFERENCES patient(id) ON DELETE CASCADE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // ============================================
    // Rollback changes in reverse order
    // ============================================

    // Drop note constraints and columns
    await queryRunner.query(
      `ALTER TABLE note DROP CONSTRAINT IF EXISTS fk_note_patient_id`,
    );

    await queryRunner.dropIndex('note', 'idx_note_is_visible_to_patient');
    await queryRunner.dropIndex('note', 'idx_note_patient_id');

    await queryRunner.dropColumn('note', 'is_visible_to_patient');
    await queryRunner.dropColumn('note', 'patient_id');

    // Drop patient constraints and columns
    await queryRunner.query(
      `ALTER TABLE patient DROP CONSTRAINT IF EXISTS fk_patient_clinic_id`,
    );

    await queryRunner.dropIndex('patient', 'idx_patient_is_archived');
    await queryRunner.dropIndex('patient', 'idx_patient_clinic_id');

    await queryRunner.dropColumn('patient', 'archived_at');
    await queryRunner.dropColumn('patient', 'is_archived');
    await queryRunner.dropColumn('patient', 'clinic_id');

    // Revert user_id to not null
    await queryRunner.changeColumn(
      'patient',
      'user_id',
      new TableColumn({
        name: 'user_id',
        type: 'uuid',
        isNullable: false,
      }),
    );
  }
}
```

---

## Manual SQL Migration (PostgreSQL)

If not using TypeORM migrations, execute these SQL commands:

### Step 1: Patient Table Modifications

```sql
-- Add clinic_id column
ALTER TABLE patient 
ADD COLUMN clinic_id UUID NULL;

-- Add soft-delete columns
ALTER TABLE patient 
ADD COLUMN is_archived BOOLEAN DEFAULT FALSE;

ALTER TABLE patient 
ADD COLUMN archived_at TIMESTAMPTZ NULL;

-- Make user_id nullable
ALTER TABLE patient 
ALTER COLUMN user_id DROP NOT NULL;

-- Create indexes for performance
CREATE INDEX idx_patient_clinic_id ON patient(clinic_id);
CREATE INDEX idx_patient_is_archived ON patient(is_archived);

-- Add foreign key constraint for clinic
ALTER TABLE patient 
ADD CONSTRAINT fk_patient_clinic_id 
FOREIGN KEY (clinic_id) REFERENCES clinic(id) 
ON DELETE SET NULL;
```

### Step 2: Note Table Modifications

```sql
-- Add patient_id column (required)
ALTER TABLE note 
ADD COLUMN patient_id UUID NOT NULL;

-- Add patient visibility column
ALTER TABLE note 
ADD COLUMN is_visible_to_patient BOOLEAN DEFAULT FALSE;

-- Create indexes for performance
CREATE INDEX idx_note_patient_id ON note(patient_id);
CREATE INDEX idx_note_is_visible_to_patient ON note(is_visible_to_patient);

-- Add foreign key constraint for patient
ALTER TABLE note 
ADD CONSTRAINT fk_note_patient_id 
FOREIGN KEY (patient_id) REFERENCES patient(id) 
ON DELETE CASCADE;
```

---

## Verification Steps

After running the migration, verify the changes:

### Check Patient Table

```sql
-- Verify columns exist
SELECT column_name, data_type, is_nullable 
FROM information_schema.columns 
WHERE table_name = 'patient' 
ORDER BY ordinal_position;

-- Verify indexes
SELECT * FROM pg_indexes 
WHERE tablename = 'patient';

-- Verify foreign keys
SELECT * FROM information_schema.table_constraints 
WHERE table_name = 'patient' 
AND constraint_type = 'FOREIGN KEY';
```

### Check Note Table

```sql
-- Verify columns exist
SELECT column_name, data_type, is_nullable 
FROM information_schema.columns 
WHERE table_name = 'note' 
ORDER BY ordinal_position;

-- Verify indexes
SELECT * FROM pg_indexes 
WHERE tablename = 'note';

-- Verify foreign keys
SELECT * FROM information_schema.table_constraints 
WHERE table_name = 'note' 
AND constraint_type = 'FOREIGN KEY';
```

---

## Data Migration (If Needed)

If you have existing notes without patient_id, you'll need to populate this field.

### Option 1: Link Notes to Patients via User

```sql
-- This assumes users have patient records
UPDATE note 
SET patient_id = p.id 
FROM patient p 
WHERE note.user_id = p.user_id 
AND note.patient_id IS NULL;
```

### Option 2: Manual Review and Assignment

If automatic linking doesn't work, review unlinked notes:

```sql
-- Find notes without patient_id
SELECT id, title, user_id, clinic_id 
FROM note 
WHERE patient_id IS NULL;

-- Manually link them based on clinical context
UPDATE note 
SET patient_id = 'patient-uuid' 
WHERE id = 'note-uuid';
```

---

## Running the Migration with TypeORM

### Using TypeORM CLI

```bash
# Generate migration (if needed)
npm run typeorm migration:generate -- -n PatientManagementSystem

# Run migrations
npm run typeorm migration:run

# Revert migration if needed
npm run typeorm migration:revert
```

### Using NestJS TypeORM

If using NestJS with TypeORM, migrations typically run automatically on startup if configured. Check your `app.module.ts`:

```typescript
@Module({
  imports: [
    TypeOrmModule.forRoot({
      // ... other config
      migrations: ['src/database/migrations/*.ts'],
      migrationsRun: true, // Auto-run on startup
    }),
  ],
})
export class AppModule {}
```

---

## Testing the Migration

### 1. Test in Development

```bash
# Apply migration
npm run typeorm migration:run

# Verify schema
npm run typeorm schema:sync

# Run tests
npm test
```

### 2. Test in Staging

- Deploy to staging environment
- Run migration on staging database
- Test all endpoints
- Verify data integrity
- Check performance

### 3. Production Deployment

```bash
# Backup production database
pg_dump production_db > backup_$(date +%Y%m%d_%H%M%S).sql

# Apply migration
npm run typeorm migration:run

# Monitor application logs
tail -f logs/application.log
```

---

## Rollback Procedure

If issues occur, rollback the migration:

```bash
# Using TypeORM CLI
npm run typeorm migration:revert

# Or manually execute down() method
npm run typeorm migration:revert -n PatientManagementSystem1707571200
```

### Manual Rollback (PostgreSQL)

```sql
-- Remove note constraints and columns
ALTER TABLE note DROP CONSTRAINT IF EXISTS fk_note_patient_id;
DROP INDEX IF EXISTS idx_note_is_visible_to_patient;
DROP INDEX IF EXISTS idx_note_patient_id;
ALTER TABLE note DROP COLUMN IF EXISTS is_visible_to_patient;
ALTER TABLE note DROP COLUMN IF EXISTS patient_id;

-- Remove patient constraints and columns
ALTER TABLE patient DROP CONSTRAINT IF EXISTS fk_patient_clinic_id;
DROP INDEX IF EXISTS idx_patient_is_archived;
DROP INDEX IF EXISTS idx_patient_clinic_id;
ALTER TABLE patient DROP COLUMN IF EXISTS archived_at;
ALTER TABLE patient DROP COLUMN IF EXISTS is_archived;
ALTER TABLE patient DROP COLUMN IF EXISTS clinic_id;

-- Revert user_id to not null
ALTER TABLE patient ALTER COLUMN user_id SET NOT NULL;
```

---

## Troubleshooting

### Issue: Foreign Key Constraint Fails

**Cause**: Existing notes don't have matching patient records.

**Solution**:
```sql
-- Find problematic notes
SELECT * FROM note WHERE patient_id IS NULL;

-- Either assign them to existing patients or delete them
DELETE FROM note WHERE patient_id IS NULL;
```

### Issue: user_id Column is Still Required

**Cause**: Foreign key constraint still exists.

**Solution**:
```sql
-- Check constraints
SELECT * FROM information_schema.table_constraints 
WHERE table_name = 'patient';

-- Drop constraint if it exists
ALTER TABLE patient DROP CONSTRAINT IF EXISTS fk_user;

-- Then retry the ALTER
ALTER TABLE patient ALTER COLUMN user_id DROP NOT NULL;
```

### Issue: Indexes Already Exist

**Cause**: Indexes with same name already exist.

**Solution**:
```sql
-- Drop existing indexes
DROP INDEX IF EXISTS idx_patient_clinic_id;
DROP INDEX IF EXISTS idx_patient_is_archived;
DROP INDEX IF EXISTS idx_note_patient_id;
DROP INDEX IF EXISTS idx_note_is_visible_to_patient;

-- Then retry migration
```

---

## Performance Considerations

### Index Strategy

The migration creates several indexes:
- `idx_patient_clinic_id` - For filtering patients by clinic
- `idx_patient_is_archived` - For soft-delete queries
- `idx_note_patient_id` - For patient note queries
- `idx_note_is_visible_to_patient` - For visibility filtering

These improve query performance for common operations.

### Query Optimization

When querying, always use the indexed columns:

```sql
-- Good - Uses indexes
SELECT * FROM patient 
WHERE clinic_id = 'uuid' 
AND is_archived = FALSE;

-- Good - Uses index
SELECT * FROM note 
WHERE patient_id = 'uuid' 
AND is_visible_to_patient = TRUE;

-- Avoid - Full table scan
SELECT * FROM patient WHERE user_id = 'uuid';
```

---

## Backup Strategy

### Before Migration

1. Full database backup
2. Application backup
3. Document current schema

### Command

```bash
# PostgreSQL backup
pg_dump -h localhost -U username -d database_name > backup_pre_migration.sql

# Verify backup
pg_restore -h localhost -U username -d test_db backup_pre_migration.sql
```

### After Successful Migration

Keep backup for 30 days minimum.

---

## Timeline Estimate

- **Planning**: 1 hour
- **Testing**: 2-3 hours
- **Staging Deployment**: 30 minutes
- **Production Deployment**: 30 minutes
- **Verification**: 1 hour

**Total**: 5-7 hours

---

## Checklist

- [ ] Database backed up
- [ ] Migration script created/reviewed
- [ ] Tested in development environment
- [ ] Data migration scripts prepared (if needed)
- [ ] Tested in staging environment
- [ ] Rollback procedure documented
- [ ] Team notified of deployment window
- [ ] Migration applied to production
- [ ] Schema verified in production
- [ ] Application tested post-migration
- [ ] Documentation updated
- [ ] Backup retained for 30 days

---

## Support

For issues or questions:
1. Check troubleshooting section above
2. Review application logs
3. Contact database administrator
4. Review this migration guide
5. Check TypeORM documentation

