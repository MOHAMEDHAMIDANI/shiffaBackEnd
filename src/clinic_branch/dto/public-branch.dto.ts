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
    onlineBookingEnabled: boolean;
}

export class PublicBranchClinicDto {
    id: string;
    name: string;
    description: string;
    type: string;
    logoImageUrl: string | null;
    bannerImageUrl: string | null;
    services: string[];
    services_data: any[] | null;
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
    onlineBookingEnabled: boolean;
    acceptedInsurance: string[];
    clinic: PublicBranchClinicDto;
    siblingBranches: PublicSiblingBranchDto[];
    doctors: PublicBranchDoctorDto[];
}
