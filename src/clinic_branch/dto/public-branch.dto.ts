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
  phones?: Array<{ number: string; label: string; isPrimary: boolean; whatsapp: boolean }> | null;
  email: string | null;
  rating: number;
  ratingCount: number;
  isMainBranch: boolean;
  openingTime: string;
  closingTime: string;
  openDays: any;
  openState: boolean;
  /** Open right now (Algeria time, opening days and hours) */
  openNow?: boolean;
  /** closed today (vacation, holiday, suspension): shown as a banner; null when open */
  closure?: { reason?: string; until: string | null; kind: string | null; note: string | null } | null;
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
  /** CLINIC | HOSPITAL | PHARMACY | LABORATORY | RADIOLOGY — picks the public page layout */
  facilityType?: string;
}

/** Public services of a pharmacy (only for facilityType PHARMACY). */
export class PublicPharmacyInfoDto {
  acceptsRequests: boolean;
  deliveryEnabled: boolean;
  deliveryRadiusKm: number | null;
  deliveryFee: number | null;
  chifaEnabled: boolean;
}

export class PublicDepartmentDto {
  id: string;
  name: string;
  facilityType: string;
  image: string | null;
  address: string | null;
  commune: string | null;
  phoneNumber: string | null;
  openingTime: string | null;
  closingTime: string | null;
  openDays: unknown;
  openNow: boolean;
  /** Active tests / exams, and the first three (with a price first) */
  offerCount: number;
  offers: { nameFr: string; nameEn: string | null; nameAr: string | null; price: number | null }[];
}

export class PublicBranchProfileDto {
  id: string;
  address: string;
  wilaya: string | null;
  commune: string | null;
  phoneNumber: string | null;
  phones?: Array<{ number: string; label: string; isPrimary: boolean; whatsapp: boolean }> | null;
  email: string | null;
  rating: number;
  ratingCount: number;
  isMainBranch: boolean;
  openingTime: string;
  closingTime: string;
  openDays: any;
  closedDays: any;
  openState: boolean;
  openNow?: boolean;
  /** closed today (vacation, holiday, suspension): shown as a banner; null when open */
  closure?: { reason?: string; until: string | null; kind: string | null; note: string | null } | null;
  acceptedInsurance: string[];
  logoImageUrl: string | null;
  bannerImageUrl: string | null;
  services: BranchService[] | null;
  appointmentPreferences: AppointmentPreferences | null;
  /** PER_DOCTOR: pick a doctor to book / queue. SHARED: one book + one queue for the branch. */
  schedulingMode?: 'PER_DOCTOR' | 'SHARED';
  /** Public queue options. */
  queue?: { onlineJoinEnabled: boolean; maxQueueSize: number | null };
  clinic: PublicBranchClinicDto;
  siblingBranches: PublicSiblingBranchDto[];
  doctors: PublicBranchDoctorDto[];
  reviews?: any[];
  faqs?: ClinicFAQ[];
  avgTime: string | null;
  pharmacy?: PublicPharmacyInfoDto | null;
  /** Internal departments (radiology, lab, pharmacy) of this facility, for the "Departments" section. */
  departments?: PublicDepartmentDto[];
  /** Set when this facility is an internal department: the facility it belongs to. */
  parent?: { id: string; name: string; subdomain: string; path: string | null; logoImageUrl: string | null; facilityType: string } | null;
  /** Public position of the branch (map + directions on the public page) */
  latitude?: number | null;
  longitude?: number | null;
}
