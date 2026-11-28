import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

export type BookletSource = 'SELF' | 'FAMILY' | 'DOCTOR' | 'FACILITY' | 'LEGACY_IMPORT';
export type ConditionKind = 'CHRONIC' | 'ALLERGY' | 'ANTECEDENT_MEDICAL' | 'ANTECEDENT_SURGICAL' | 'FAMILY_HISTORY';

@Entity('vaccine')
export class VaccineEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 30, unique: true }) code: string;
  @Column({ name: 'name_fr', type: 'varchar', length: 160 }) nameFr: string;
  @Column({ name: 'name_en', type: 'varchar', length: 160, nullable: true }) nameEn: string | null;
  @Column({ name: 'name_ar', type: 'varchar', length: 160, nullable: true }) nameAr: string | null;
  @Column({ type: 'text', array: true, default: '{}' }) diseases: string[];
  @Column({ name: 'is_national', type: 'boolean', default: false }) isNational: boolean;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @Column({ type: 'int', default: 0 }) sort: number;
}

@Entity('vaccine_schedule_dose')
export class VaccineScheduleDoseEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'schedule_code', type: 'varchar', length: 20, default: 'DZ_PEV' }) scheduleCode: string;
  @Column({ type: 'varchar', length: 40 }) code: string;
  @Column({ name: 'vaccine_id', type: 'uuid' }) vaccineId: string;
  @Column({ name: 'dose_label', type: 'varchar', length: 60 }) doseLabel: string;
  @Column({ name: 'age_days', type: 'int' }) ageDays: number;
  @Column({ name: 'age_max_days', type: 'int', nullable: true }) ageMaxDays: number | null;
  @Column({ type: 'varchar', length: 1, nullable: true }) sex: 'M' | 'F' | null;
  @Column({ type: 'varchar', length: 12, default: 'CHILD' }) context: string;
  @Column({ name: 'repeat_every_days', type: 'int', nullable: true }) repeatEveryDays: number | null;
  @Column({ type: 'boolean', default: true }) active: boolean;
}

@Entity('patient_immunization')
export class PatientImmunizationEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ name: 'vaccine_id', type: 'uuid', nullable: true }) vaccineId: string | null;
  @Column({ name: 'schedule_dose_id', type: 'uuid', nullable: true }) scheduleDoseId: string | null;
  @Column({ name: 'free_label', type: 'text', nullable: true, transformer: getEncryptionTransformer() }) freeLabel: string | null;
  @Column({ name: 'administered_on', type: 'date' }) administeredOn: string;
  @Column({ name: 'lot_number', type: 'text', nullable: true, transformer: getEncryptionTransformer() }) lotNumber: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) site: string | null;
  @Column({ name: 'facility_id', type: 'uuid', nullable: true }) facilityId: string | null;
  @Column({ name: 'doctor_id', type: 'uuid', nullable: true }) doctorId: string | null;
  @Column({ name: 'visit_id', type: 'uuid', nullable: true }) visitId: string | null;
  @Column({ type: 'varchar', length: 16, default: 'SELF' }) source: BookletSource;
  @Column({ type: 'boolean', default: false }) verified: boolean;
  @Column({ name: 'document_id', type: 'uuid', nullable: true }) documentId: string | null;
  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true }) recordedByUserId: string | null;
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() }) note: string | null;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('growth_measurement')
export class GrowthMeasurementEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ name: 'measured_on', type: 'date' }) measuredOn: string;
  @Column({ name: 'weight_kg', type: 'numeric', precision: 6, scale: 3, nullable: true }) weightKg: string | null;
  @Column({ name: 'height_cm', type: 'numeric', precision: 6, scale: 2, nullable: true }) heightCm: string | null;
  @Column({ name: 'head_cm', type: 'numeric', precision: 5, scale: 2, nullable: true }) headCm: string | null;
  @Column({ type: 'varchar', length: 16, default: 'SELF' }) source: BookletSource;
  @Column({ type: 'boolean', default: false }) verified: boolean;
  @Column({ name: 'visit_id', type: 'uuid', nullable: true }) visitId: string | null;
  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true }) recordedByUserId: string | null;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('patient_condition')
export class PatientConditionEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ type: 'varchar', length: 24 }) kind: ConditionKind;
  @Column({ type: 'varchar', length: 30, nullable: true }) code: string | null;
  @Column({ type: 'text', transformer: getEncryptionTransformer() }) label: string;
  @Column({ type: 'varchar', length: 20, nullable: true }) relative: string | null;
  @Column({ name: 'onset_date', type: 'date', nullable: true }) onsetDate: string | null;
  @Column({ type: 'varchar', length: 12, default: 'ACTIVE' }) status: 'ACTIVE' | 'RESOLVED';
  @Column({ type: 'varchar', length: 12, nullable: true }) severity: string | null;
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() }) reaction: string | null;
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() }) note: string | null;
  @Column({ type: 'varchar', length: 16, default: 'SELF' }) source: BookletSource;
  @Column({ type: 'boolean', default: false }) verified: boolean;
  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true }) recordedByUserId: string | null;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('screening_rule')
export class ScreeningRuleEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 40, unique: true }) code: string;
  @Column({ name: 'name_fr', type: 'varchar', length: 160 }) nameFr: string;
  @Column({ name: 'name_en', type: 'varchar', length: 160, nullable: true }) nameEn: string | null;
  @Column({ name: 'name_ar', type: 'varchar', length: 160, nullable: true }) nameAr: string | null;
  @Column({ type: 'varchar', length: 1, nullable: true }) sex: 'M' | 'F' | null;
  @Column({ name: 'age_min_years', type: 'int', default: 0 }) ageMinYears: number;
  @Column({ name: 'age_max_years', type: 'int', nullable: true }) ageMaxYears: number | null;
  @Column({ name: 'interval_months', type: 'int' }) intervalMonths: number;
  @Column({ name: 'condition_codes', type: 'text', array: true, default: '{}' }) conditionCodes: string[];
  @Column({ name: 'lab_test_codes', type: 'text', array: true, default: '{}' }) labTestCodes: string[];
  @Column({ type: 'boolean', default: true }) active: boolean;
  @Column({ type: 'int', default: 0 }) sort: number;
}

@Entity('patient_screening')
export class PatientScreeningEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ name: 'rule_id', type: 'uuid' }) ruleId: string;
  @Column({ name: 'done_on', type: 'date' }) doneOn: string;
  @Column({ name: 'result_note', type: 'text', nullable: true, transformer: getEncryptionTransformer() }) resultNote: string | null;
  @Column({ name: 'lab_order_id', type: 'uuid', nullable: true }) labOrderId: string | null;
  @Column({ type: 'varchar', length: 16, default: 'SELF' }) source: BookletSource;
  @Column({ type: 'boolean', default: false }) verified: boolean;
  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true }) recordedByUserId: string | null;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('pregnancy')
export class PregnancyEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ name: 'lmp_date', type: 'date' }) lmpDate: string;
  @Column({ type: 'date' }) edd: string;
  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' }) status: 'ACTIVE' | 'DELIVERED' | 'ENDED';
  @Column({ type: 'int', nullable: true }) gravida: number | null;
  @Column({ type: 'int', nullable: true }) para: number | null;
  @Column({ name: 'risk_note', type: 'text', nullable: true, transformer: getEncryptionTransformer() }) riskNote: string | null;
  @Column({ name: 'ended_on', type: 'date', nullable: true }) endedOn: string | null;
  @Column({ type: 'varchar', length: 20, nullable: true }) outcome: string | null;
  @Column({ name: 'baby_patient_id', type: 'uuid', nullable: true }) babyPatientId: string | null;
  @Column({ type: 'varchar', length: 16, default: 'SELF' }) source: BookletSource;
  @Column({ type: 'boolean', default: false }) verified: boolean;
  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true }) recordedByUserId: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('who_growth_lms')
export class WhoGrowthLmsEntity {
  @PrimaryColumn({ type: 'varchar', length: 8 }) indicator: string;
  @PrimaryColumn({ type: 'varchar', length: 1 }) sex: string;
  @PrimaryColumn({ name: 'age_days', type: 'int' }) ageDays: number;
  @Column({ type: 'numeric', precision: 12, scale: 6 }) l: string;
  @Column({ type: 'numeric', precision: 12, scale: 6 }) m: string;
  @Column({ type: 'numeric', precision: 12, scale: 6 }) s: string;
}
