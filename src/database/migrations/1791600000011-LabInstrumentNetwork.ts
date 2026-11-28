import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Analyzer network settings, so the Shiffa Gateway gets its analyzer list from the API
 * after pairing (no hand-edited analyzers.json): the TCP port the gateway listens on for
 * this analyzer, or host + port when the analyzer itself is the TCP server.
 */
export class LabInstrumentNetwork1791600000011 implements MigrationInterface {
  name = 'LabInstrumentNetwork1791600000011';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE lab_instrument ADD COLUMN IF NOT EXISTS port int NULL`);
    await q.query(`ALTER TABLE lab_instrument ADD COLUMN IF NOT EXISTS host varchar(120) NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE lab_instrument DROP COLUMN IF EXISTS host`);
    await q.query(`ALTER TABLE lab_instrument DROP COLUMN IF EXISTS port`);
  }
}
