// // Example: How to use encryption transformer in your entities

// import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';

// /**
//  * IMPORTANT: To use EncryptionTransformer, you need to inject it properly.
//  * See the two approaches below.
//  */

// // ============================================
// // APPROACH 1: Direct instantiation (simpler but not recommended)
// // ============================================

// import { EncryptionTransformer } from '../encryption/encryption.transformer';
// import { EncryptionService } from '../encryption/encryption.service';
// import { ConfigService } from '@nestjs/config';

// // Create instances (not ideal - circular dependency issues)
// const configService = new ConfigService();
// const encryptionService = new EncryptionService(configService);

// @Entity('patient')
// export class Patient {
//     @PrimaryGeneratedColumn()
//     id: number;

//     @Column()
//     name: string;

//     // Automatically encrypted when saving, decrypted when loading
//     @Column({
//         type: 'text',
//         transformer: new EncryptionTransformer(encryptionService),
//     })
//     ssn: string;

//     @Column({
//         type: 'text',
//         transformer: new EncryptionTransformer(encryptionService),
//     })
//     phoneNumber: string;

//     @Column()
//     email: string;
// }

// // ============================================
// // APPROACH 2: Manual encryption in service layer (RECOMMENDED)
// // ============================================

// @Entity('medical_record')
// export class MedicalRecord {
//     @PrimaryGeneratedColumn()
//     id: number;

//     @Column()
//     patientId: number;

//     // Store encrypted data as text
//     @Column({ type: 'text' })
//     diagnosis: string; // Will be encrypted manually

//     @Column({ type: 'text' })
//     notes: string; // Will be encrypted manually

//     @Column()
//     doctorId: number;
// }

// // In your service:
// // medical-record.service.ts
// import { Injectable } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository } from 'typeorm';
// import { EncryptionService } from '../encryption/encryption.service';

// @Injectable()
// export class MedicalRecordService {
//     constructor(
//         @InjectRepository(MedicalRecord)
//         private medicalRecordRepository: Repository<MedicalRecord>,
//         private encryptionService: EncryptionService,
//     ) {}

//     async create(data: { patientId: number; diagnosis: string; notes: string; doctorId: number }) {
//         const record = new MedicalRecord();
//         record.patientId = data.patientId;
        
//         // Encrypt sensitive fields before saving
//         record.diagnosis = this.encryptionService.encrypt(data.diagnosis);
//         record.notes = this.encryptionService.encrypt(data.notes);
//         record.doctorId = data.doctorId;

//         return await this.medicalRecordRepository.save(record);
//     }

//     async findById(id: number): Promise<any> {
//         const record = await this.medicalRecordRepository.findOne({ where: { id } });
        
//         if (!record) return null;

//         // Decrypt sensitive fields after loading
//         return {
//             ...record,
//             diagnosis: this.encryptionService.decrypt(record.diagnosis),
//             notes: this.encryptionService.decrypt(record.notes),
//         };
//     }

//     async findByPatient(patientId: number): Promise<any[]> {
//         const records = await this.medicalRecordRepository.find({ 
//             where: { patientId } 
//         });

//         // Decrypt all records
//         return records.map(record => ({
//             ...record,
//             diagnosis: this.encryptionService.decrypt(record.diagnosis),
//             notes: this.encryptionService.decrypt(record.notes),
//         }));
//     }

//     async update(id: number, data: Partial<{ diagnosis: string; notes: string }>) {
//         const record = await this.medicalRecordRepository.findOne({ where: { id } });
        
//         if (!record) throw new Error('Record not found');

//         // Encrypt updated fields
//         if (data.diagnosis) {
//             record.diagnosis = this.encryptionService.encrypt(data.diagnosis);
//         }
//         if (data.notes) {
//             record.notes = this.encryptionService.encrypt(data.notes);
//         }

//         return await this.medicalRecordRepository.save(record);
//     }
// }

// // ============================================
// // APPROACH 3: Use TypeORM Subscribers (Advanced)
// // ============================================

// import { EntitySubscriberInterface, EventSubscriber, InsertEvent, LoadEvent } from 'typeorm';

// @EventSubscriber()
// export class PatientSubscriber implements EntitySubscriberInterface<Patient> {
//     constructor(private encryptionService: EncryptionService) {}

//     listenTo() {
//         return Patient;
//     }

//     // Encrypt before insert
//     beforeInsert(event: InsertEvent<Patient>) {
//         if (event.entity.ssn) {
//             event.entity.ssn = this.encryptionService.encrypt(event.entity.ssn);
//         }
//         if (event.entity.phoneNumber) {
//             event.entity.phoneNumber = this.encryptionService.encrypt(event.entity.phoneNumber);
//         }
//     }

//     // Decrypt after load
//     afterLoad(entity: Patient) {
//         if (entity.ssn) {
//             entity.ssn = this.encryptionService.decrypt(entity.ssn);
//         }
//         if (entity.phoneNumber) {
//             entity.phoneNumber = this.encryptionService.decrypt(entity.phoneNumber);
//         }
//     }
// }

// // Register subscriber in module:
// // @Module({
// //     providers: [PatientSubscriber],
// // })
