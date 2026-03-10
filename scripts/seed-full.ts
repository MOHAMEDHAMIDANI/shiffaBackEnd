/**
 * Full System Seed
 *
 * Seeds a comprehensive set of test data including:
 * - Clinic Owners
 * - Clinics with multiple branches
 * - Doctors with various specializations
 * - Patients (including the one requested by the user)
 * - Clinic Staff (Receptionists, Nurses)
 * - All necessary associations
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/seed-full.ts
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';

import { UserEntity } from '../src/user/entity/user.entity';
import { DoctorEntity } from '../src/doctor/entity/doctor.entity';
import { PatientEntity } from '../src/patient/entity/patient.entity';
import { ClinicEntity } from '../src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from '../src/clinic_branch/entity/clinic_branch.entity';
import { ClinicOwnerEntity } from '../src/clinic_owner/entity/clinic_owner.entity';
import { DoctorBranchAssociationEntity } from '../src/doctor-branch-association/doctor_branch_associations.entity';
import { ClinicStaffEntity } from '../src/clinic_staff/entity/clinic_staff.entity';

import {
  role_type,
  gender_type,
  blood_type,
  staff_role_type,
  staff_status,
  employment_type,
} from '../src/common/enum/all.enum';

async function seed() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const ds = app.get(DataSource);

  const userRepo = ds.getRepository(UserEntity);
  const doctorRepo = ds.getRepository(DoctorEntity);
  const patientRepo = ds.getRepository(PatientEntity);
  const clinicRepo = ds.getRepository(ClinicEntity);
  const branchRepo = ds.getRepository(ClinicBranchEntity);
  const ownerRepo = ds.getRepository(ClinicOwnerEntity);
  const assocRepo = ds.getRepository(DoctorBranchAssociationEntity);
  const staffRepo = ds.getRepository(ClinicStaffEntity);

  console.log('\n🌱 Starting Full System Seeding...');

  // 1. Create Clinic Owners
  console.log('👥 Creating Clinic Owners...');
  const ownersData = [
    {
      firstName: 'Chems',
      lastName: 'Owner',
      email: 'chems@shiffa.dz',
      phone: '+213555000001',
    },
    {
      firstName: 'Mohamed',
      lastName: 'Admin',
      email: 'mohamed@shiffa.dz',
      phone: '+213555000002',
    },
  ];

  const createdOwners = [];
  for (const data of ownersData) {
    let user = await userRepo.findOne({
      where: [{ email: data.email }, { phoneNumber: data.phone }],
    });
    if (!user) {
      user = (await userRepo.save(
        userRepo.create({
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          phoneNumber: data.phone,
          role: role_type.CLINIC_OWNER,
          isActive: true,
          isEmailVerified: true,
          isPhoneVerified: true,
        } as any),
      )) as unknown as UserEntity;
    }

    let owner = await ownerRepo.findOne({ where: { userId: user.id } });
    if (!owner) {
      owner = await ownerRepo.save(
        ownerRepo.create({
          userId: user.id,
          isVerified: true,
          maxClinics: 5,
        }),
      );
    }
    createdOwners.push(owner);
  }

  // 2. Create Clinics & Branches
  console.log('🏥 Creating Clinics & Branches...');
  const clinicsData = [
    {
      name: 'Algiers Heart Center',
      subdomain: 'heart-center',
      ownerIndex: 0,
      branches: [
        {
          name: 'Main Branch - Algiers Center',
          address: 'Didouche Mourad St',
          wilaya: 'Algiers',
          commune: "Sidi M'Hamed",
          phone: '021666777',
        },
        {
          name: 'West Branch - Zeralda',
          address: 'Route de Zeralda',
          wilaya: 'Algiers',
          commune: 'Zeralda',
          phone: '021888999',
        },
      ],
    },
    {
      name: 'City Orthopedic Clinic',
      subdomain: 'ortho-city',
      ownerIndex: 1,
      branches: [
        {
          name: 'Oran Branch',
          address: "Place d'Armes",
          wilaya: 'Oran',
          commune: 'Oran Center',
          phone: '041222333',
        },
      ],
    },
  ];

  const createdBranches = [];
  for (const data of clinicsData) {
    let clinic = await clinicRepo.findOne({
      where: { subdomain: data.subdomain },
    });
    if (!clinic) {
      clinic = (await clinicRepo.save(
        clinicRepo.create({
          name: data.name,
          subdomain: data.subdomain,
          ownerId: createdOwners[data.ownerIndex].id,
          isActive: true,
          maxBranches: 10,
          description: `Professional care at ${data.name}`,
        } as any),
      )) as unknown as ClinicEntity;
    }

    for (const bData of data.branches) {
      let branch = await branchRepo.findOne({
        where: { phoneNumber: bData.phone },
      });
      if (!branch) {
        branch = (await branchRepo.save(
          branchRepo.create({
            clinicId: clinic.id,
            name: bData.name,
            address: bData.address,
            wilaya: bData.wilaya,
            commune: bData.commune,
            phoneNumber: bData.phone,
            email: `contact@${data.subdomain}.dz`,
            isActive: true,
            isMainBranch: data.branches.indexOf(bData) === 0,
            latitude: 36.75,
            longitude: 3.05,
          } as any),
        )) as unknown as ClinicBranchEntity;
      }
      createdBranches.push(branch);
    }
  }

  // 3. Create Doctors
  console.log('🩺 Creating Doctors...');
  const doctorsData = [
    {
      firstName: 'Sarah',
      lastName: 'Johnson',
      email: 'dr.sarah@shiffa.dz',
      phone: '+213555111222',
      specialization: 'Cardiology',
      branchIndex: 0,
    },
    {
      firstName: 'Karim',
      lastName: 'Benali',
      email: 'dr.karim@shiffa.dz',
      phone: '+213555111333',
      specialization: 'Orthopedics',
      branchIndex: 2,
    },
  ];

  for (const data of doctorsData) {
    let user = await userRepo.findOne({
      where: [{ email: data.email }, { phoneNumber: data.phone }],
    });
    if (!user) {
      user = (await userRepo.save(
        userRepo.create({
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          phoneNumber: data.phone,
          role: role_type.DOCTOR,
          isActive: true,
          isEmailVerified: true,
          isPhoneVerified: true,
        } as any),
      )) as unknown as UserEntity;
    }

    let doctor = await doctorRepo.findOne({ where: { userId: user.id } });
    if (!doctor) {
      doctor = (await doctorRepo.save(
        doctorRepo.create({
          userId: user.id,
          specialization: data.specialization,
          isAvailable: true,
          isVerified: true,
          primaryBranchId: createdBranches[data.branchIndex].id,
        } as any),
      )) as unknown as DoctorEntity;
    }

    // Association
    let assoc = await assocRepo.findOne({
      where: {
        doctorId: doctor.id,
        branchId: createdBranches[data.branchIndex].id,
      },
    });
    if (!assoc) {
      await assocRepo.save(
        assocRepo.create({
          doctorId: doctor.id,
          branchId: createdBranches[data.branchIndex].id,
          associationType: 'PRIMARY',
          employmentType: 'FULL_TIME',
          isActive: true,
          consultationFee: 2000,
        }),
      );
    }
  }

  // 4. Create Patients
  console.log('👤 Creating Patients...');
  const patientsData = [
    {
      firstName: 'Yassine',
      lastName: 'Ouali',
      email: 'patient.yassine@example.com',
      phone: '+213555601004',
      gender: gender_type.MALE,
      birth: '1990-05-15',
    },
    {
      firstName: 'Amel',
      lastName: 'Kassa',
      email: 'patient.amel@example.com',
      phone: '+213555601005',
      gender: gender_type.FEMALE,
      birth: '1985-11-20',
    },
  ];

  for (const data of patientsData) {
    let user = await userRepo.findOne({
      where: [{ email: data.email }, { phoneNumber: data.phone }],
    });
    if (!user) {
      user = (await userRepo.save(
        userRepo.create({
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          phoneNumber: data.phone,
          role: role_type.PATIENT,
          isActive: true,
          isPhoneVerified: true,
          isEmailVerified: true,
        } as any),
      )) as unknown as UserEntity;
    }

    let patient = await patientRepo.findOne({ where: { userId: user.id } });
    if (!patient) {
      await patientRepo.save(
        patientRepo.create({
          userId: user.id,
          firstName: data.firstName,
          lastName: data.lastName,
          dateOfBirth: new Date(data.birth),
          gender: data.gender,
          bloodType: blood_type.A_POSITIVE,
          address: 'Test Patient Address 123',
        } as any),
      );
    }
  }

  // 5. Create Clinic Staff
  console.log('🧑‍💼 Creating Clinic Staff...');
  const staffData = [
    {
      firstName: 'Nadia',
      lastName: 'Receptionist',
      email: 'nadia@heart-center.dz',
      phone: '+213555222333',
      role: staff_role_type.RECEPTIONIST,
      branchIndex: 0,
    },
    {
      firstName: 'Omar',
      lastName: 'Nurse',
      email: 'omar@heart-center.dz',
      phone: '+213555222444',
      role: staff_role_type.NURSE,
      branchIndex: 0,
    },
  ];

  for (const data of staffData) {
    let user = await userRepo.findOne({
      where: [{ email: data.email }, { phoneNumber: data.phone }],
    });
    if (!user) {
      user = (await userRepo.save(
        userRepo.create({
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          phoneNumber: data.phone,
          role:
            data.role === staff_role_type.RECEPTIONIST
              ? role_type.RECEPTIONIST
              : role_type.NURSE,
          isActive: true,
          isPhoneVerified: true,
          isEmailVerified: true,
        } as any),
      )) as unknown as UserEntity;
    }

    let staff = await staffRepo.findOne({ where: { userId: user.id } });
    if (!staff) {
      await staffRepo.save(
        staffRepo.create({
          clinicId: createdBranches[data.branchIndex].clinicId,
          userId: user.id,
          branchId: createdBranches[data.branchIndex].id,
          role: data.role,
          status: staff_status.ACTIVE,
          employmentType: employment_type.FULL_TIME,
        }),
      );
    }
  }

  console.log('✅ Full System Seeding Complete!');

  try {
    await app.close();
  } catch (err) {
    // NestJS shutdown can sometimes fail if DataSource is being cleaned up out of order
    // but the data is already saved.
  }

  process.exit(0);
}

seed().catch((err) => {
  console.error('❌ Seeding failed:', err);
  process.exit(1);
});
