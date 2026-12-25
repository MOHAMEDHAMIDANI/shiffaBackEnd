import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { BookingMode } from 'src/clinic_branch/booking-mode';
import { Rating } from 'src/rating/rating.entity';

export class PublicDoctorBranchDto {
  id: string;
  clinicId: string | null;
  address: string;
  wilaya: string | null;
  commune: string | null;
  phoneNumber: string | null;
  openingTime: string;
  closingTime: string;
  openDays: any;
  clinicName: string;
  clinicSubdomain: string;
  clinicLogoUrl: string | null;
  /** CLINIC | HOSPITAL: a hospital place is information only (no online booking / ticket). */
  facilityType: string | null;
  associationType: string;
  consultationFee: number | null;
  workingHours: any;
  scheduleNeedsReset: boolean;
  /** The doctor's own working days here ("HH:MM"); empty when he never set them. */
  schedule: Array<{ day: number; start: string; end: string; breakStart: string | null; breakEnd: string | null }>;
  /** Weekdays (0 = Sunday) that can have slots, by the same rule as the slots themselves. */
  bookableDays: number[];
  /** Owner's choice for this doctor here: appointments, queue tickets or both. */
  bookingMode: BookingMode;
}

export class PublicDoctorProfileDto {
  userId: string;
  id: string;
  fullName: string;
  specialization: string;
  subSpecializations: string[];
  languages: string[];
  rating: number;
  ratingCount: number;
  isVerified: boolean;
  isAvailable: boolean;
  bio: string | null;
  education: string | null;
  certifications: string | null;
  yearsOfExperience: number | null;
  profileImageUrl: string | null;
  primaryBranchCity: string | null;
  branches: PublicDoctorBranchDto[];
  availability: DoctorAvailabilityEntity[] | null;
  reviews: Array<{
    rating: number;
    comment?: string;
    createdAt: Date;
    user: {
      name: string;
      profileImageUrl: string | null;
    };
  }> | null;
}
