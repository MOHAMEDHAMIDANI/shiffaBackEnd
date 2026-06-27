import {
  AppointmentPreferences,
  BranchService,
  ClinicFAQ,
} from '../entity/clinic_branch.entity';

export class PublicBranchDoctorDto {
  id: string;
  fullName: string;
  specialization: string;
  subSpecializations: string[];
  rating: number;
  ratingCount: number;
  isVerified: boolean;
  isAvailable: boolean;
  yearsOfExperience: number | null;
  profileImageUrl: string | null;
  associationType: string;
  consultationFee: number | null;
  availability?: any[];
}

export class PublicSiblingBranchDto {
  id: string;
  address: string;
  wilaya: string | null;
  commune: string | null;
  phoneNumber: string | null;
  email: string | null;
  rating: number;
  ratingCount: number;
  isMainBranch: boolean;
  openingTime: string;
  closingTime: string;
  openDays: any;
  openState: boolean;
  appointmentPreferences: AppointmentPreferences | null;
}

export class PublicBranchClinicDto {
  id: string;
  name: string;
  description: string;
  type: string;
  logoImageUrl: string | null;
  bannerImageUrl: string | null;
  faqs: any[] | null;
  biography: string | null;
  isVerified: boolean;
  subdomain: string;
}

export class PublicBranchProfileDto {
  id: string;
  address: string;
  wilaya: string | null;
  commune: string | null;
  phoneNumber: string | null;
  email: string | null;
  rating: number;
  ratingCount: number;
  isMainBranch: boolean;
  openingTime: string;
  closingTime: string;
  openDays: any;
  closedDays: any;
  openState: boolean;
  acceptedInsurance: string[];
  logoImageUrl: string | null;
  bannerImageUrl: string | null;
  services: BranchService[] | null;
  appointmentPreferences: AppointmentPreferences | null;
  clinic: PublicBranchClinicDto;
  siblingBranches: PublicSiblingBranchDto[];
  doctors: PublicBranchDoctorDto[];
  reviews?: any[];
  faqs?: ClinicFAQ[];
  avgTime: string | null;
}
