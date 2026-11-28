import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LIS core: master test catalog (seeded by LabSeedService from
 * src/lab/seed/lab-master.json), per-lab catalog with prices, order items,
 * specimens with barcodes and one result value per order item.
 * Old lab orders tagged SHIFFA_RADIOLOGY are re-labelled SHIFFA_LAB at
 * runtime (LabCatalogService), never here: the enum value added by
 * 1791600000002 cannot be used inside the same global transaction.
 */
export class LisCore1791600000003 implements MigrationInterface {
  name = 'LisCore1791600000003';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_test (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(30) NOT NULL UNIQUE,
        loinc_code varchar(20) NULL,
        name_fr varchar(160) NOT NULL,
        name_en varchar(160) NULL,
        name_ar varchar(160) NULL,
        synonyms text[] NOT NULL DEFAULT '{}',
        section varchar(20) NOT NULL,
        specimen_type varchar(30) NOT NULL DEFAULT 'BLOOD',
        tube varchar(20) NOT NULL DEFAULT 'SEC',
        unit varchar(30) NULL,
        result_type varchar(12) NOT NULL DEFAULT 'NUMERIC',
        choices jsonb NULL,
        formula varchar(30) NULL,
        decimals int NOT NULL DEFAULT 2,
        fasting boolean NOT NULL DEFAULT false,
        tat_hours int NOT NULL DEFAULT 24,
        delta_pct numeric(6,2) NULL,
        sort int NOT NULL DEFAULT 0,
        active boolean NOT NULL DEFAULT true,
        CONSTRAINT ck_lab_test_result_type CHECK (result_type IN ('NUMERIC', 'TEXT', 'CHOICE', 'CALCULATED'))
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_test_range (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        test_id uuid NOT NULL REFERENCES lab_test(id) ON DELETE CASCADE,
        clinic_id uuid NULL REFERENCES clinic(id) ON DELETE CASCADE,
        sex varchar(1) NULL,
        age_min_days int NULL,
        age_max_days int NULL,
        low numeric(12,4) NULL,
        high numeric(12,4) NULL,
        critical_low numeric(12,4) NULL,
        critical_high numeric(12,4) NULL,
        text varchar(200) NULL,
        CONSTRAINT ck_lab_test_range_sex CHECK (sex IS NULL OR sex IN ('M', 'F'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_lab_test_range_test ON lab_test_range (test_id, clinic_id)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_panel (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(30) NOT NULL UNIQUE,
        name_fr varchar(160) NOT NULL,
        name_en varchar(160) NULL,
        name_ar varchar(160) NULL,
        synonyms text[] NOT NULL DEFAULT '{}',
        section varchar(20) NOT NULL,
        test_codes text[] NOT NULL,
        sort int NOT NULL DEFAULT 0,
        active boolean NOT NULL DEFAULT true
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_catalog_item (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL REFERENCES clinic(id) ON DELETE CASCADE,
        test_id uuid NULL REFERENCES lab_test(id) ON DELETE CASCADE,
        panel_id uuid NULL REFERENCES lab_panel(id) ON DELETE CASCADE,
        price numeric(10,2) NOT NULL DEFAULT 0,
        tat_hours int NULL,
        outsourced boolean NOT NULL DEFAULT false,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_lab_catalog_item_target CHECK ((test_id IS NULL) <> (panel_id IS NULL))
      )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_lab_catalog_test ON lab_catalog_item (clinic_id, test_id) WHERE test_id IS NOT NULL`,
    );
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_lab_catalog_panel ON lab_catalog_item (clinic_id, panel_id) WHERE panel_id IS NOT NULL`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_specimen (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES ancillary_order(id) ON DELETE CASCADE,
        clinic_id uuid NOT NULL,
        barcode varchar(20) NOT NULL,
        tube varchar(20) NOT NULL,
        specimen_type varchar(30) NOT NULL,
        status varchar(10) NOT NULL DEFAULT 'PENDING',
        collected_at timestamptz NULL,
        collected_by uuid NULL,
        rejection_reason varchar(300) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_lab_specimen_status CHECK (status IN ('PENDING', 'COLLECTED', 'REJECTED'))
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_lab_specimen_barcode ON lab_specimen (clinic_id, barcode)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_lab_specimen_order ON lab_specimen (order_id)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_order_item (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES ancillary_order(id) ON DELETE CASCADE,
        test_id uuid NOT NULL REFERENCES lab_test(id),
        panel_id uuid NULL REFERENCES lab_panel(id),
        catalog_item_id uuid NULL REFERENCES lab_catalog_item(id) ON DELETE SET NULL,
        specimen_id uuid NULL REFERENCES lab_specimen(id) ON DELETE SET NULL,
        status varchar(16) NOT NULL DEFAULT 'ORDERED',
        price numeric(10,2) NOT NULL DEFAULT 0,
        sort int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_lab_order_item_status CHECK (status IN ('ORDERED', 'COLLECTED', 'IN_ANALYSIS', 'TECH_VALIDATED', 'BIO_VALIDATED', 'CANCELLED')),
        CONSTRAINT uq_lab_order_item UNIQUE (order_id, test_id)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_lab_order_item_status ON lab_order_item (status)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_result_value (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_item_id uuid NOT NULL UNIQUE REFERENCES lab_order_item(id) ON DELETE CASCADE,
        patient_id uuid NOT NULL,
        test_id uuid NOT NULL,
        value_num numeric(14,4) NULL,
        value_text varchar(500) NULL,
        unit varchar(30) NULL,
        ref_low numeric(12,4) NULL,
        ref_high numeric(12,4) NULL,
        ref_text varchar(200) NULL,
        flag varchar(2) NOT NULL DEFAULT 'N',
        delta_flag boolean NOT NULL DEFAULT false,
        previous_value numeric(14,4) NULL,
        previous_at timestamptz NULL,
        comment text NULL,
        entered_by uuid NULL,
        entered_at timestamptz NULL,
        tech_validated_by uuid NULL,
        tech_validated_at timestamptz NULL,
        version int NOT NULL DEFAULT 1,
        history jsonb NOT NULL DEFAULT '[]',
        CONSTRAINT ck_lab_result_flag CHECK (flag IN ('N', 'L', 'H', 'LL', 'HH', 'A'))
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_lab_result_patient_test ON lab_result_value (patient_id, test_id, tech_validated_at)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of [
      'lab_result_value',
      'lab_order_item',
      'lab_specimen',
      'lab_catalog_item',
      'lab_panel',
      'lab_test_range',
      'lab_test',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    }
  }
}
