import { DoctorAvailabilityEntity } from "src/doctor_availability/entity/doctor_availability.entity";
import { Rating } from "src/rating/rating.entity";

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
    associationType: string;
    consultationFee: number | null;
    workingHours: any;
    scheduleNeedsReset: boolean;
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
    availability:DoctorAvailabilityEntity[] | null;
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
