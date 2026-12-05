import { MigrationInterface, QueryRunner } from 'typeorm';

/** The pharmacy's own copy of each prescription it worked on (src/pharmacy/rx-copy). */
export class PharmacyRxCopy1791700000002 implements MigrationInterface {
  name = 'PharmacyRxCopy1791700000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS pharmacy_rx_copy (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        clinic_id uuid NOT NULL,
        created_by_id uuid NULL,
        updated_by_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz NULL,
        source varchar(10) NOT NULL,
        prescription_id uuid NULL,
        external_prescription_id uuid NULL,
        patient_id uuid NULL,
        patient_name varchar(150) NULL,
        prescriber_name varchar(150) NULL,
        prescription_number varchar(40) NULL,
        prescription_date date NULL,
        status varchar(12) NOT NULL DEFAULT 'OPEN',
        lines text NOT NULL,
        note text NULL,
        dispense_count int NOT NULL DEFAULT 0,
        last_dispensed_at timestamptz NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_rx_copy_rx" ON pharmacy_rx_copy (clinic_id, prescription_id) WHERE prescription_id IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_rx_copy_ext" ON pharmacy_rx_copy (clinic_id, external_prescription_id) WHERE external_prescription_id IS NOT NULL`,
    );
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_copy_patient" ON pharmacy_rx_copy (patient_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_copy_status" ON pharmacy_rx_copy (clinic_id, status)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS pharmacy_rx_copy`);
  }
}
