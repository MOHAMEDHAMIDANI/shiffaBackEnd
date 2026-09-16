import { role_type } from '../enum/all.enum';

export const TEST_USERS = [
  {
    role: role_type.CLINIC_OWNER,
    firstName: 'Test',
    lastName: 'ClinicOwner',
    phoneNumber: '0000000001',
    email: 'clinic_owner@test.com',
  },
  {
    role: role_type.DOCTOR,
    firstName: 'Test',
    lastName: 'Doctor',
    phoneNumber: '0000000002',
    email: 'doctor@test.com',
  },
  {
    role: role_type.CLINIC_ADMIN,
    firstName: 'Test',
    lastName: 'Staff',
    phoneNumber: '0000000003',
    email: 'staff@test.com',
  },
  {
    role: role_type.PHARMACY_OWNER,
    firstName: 'Test',
    lastName: 'PharmacyOwner',
    phoneNumber: '0000000004',
    email: 'pharmacy_owner@test.com',
  },
  {
    role: role_type.LAB_OWNER,
    firstName: 'Test',
    lastName: 'LabOwner',
    phoneNumber: '0000000005',
    email: 'lab_owner@test.com',
  },
  {
    role: role_type.PATIENT,
    firstName: 'Test',
    lastName: 'Patient',
    phoneNumber: '0000000006',
    email: 'patient@test.com',
  },
  {
    role: role_type.PATIENT,
    firstName: 'Test1',
    lastName: 'Patient1',
    phoneNumber: '0000000006',
    email: 'patient1@test.com',
  },
  {
    role: role_type.USER,
    firstName: 'Test',
    lastName: 'User',
    phoneNumber: '0000000007',
    email: 'user@test.com',
  },
];

export const TEST_USERS_EMAILS = TEST_USERS.map((u) => u.email.toLowerCase());
