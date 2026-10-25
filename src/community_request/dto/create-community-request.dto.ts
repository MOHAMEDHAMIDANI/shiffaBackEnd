import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsObject,
  IsIn,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { community_request_urgency } from 'src/common/enum/all.enum';

/** Categories allowed for creation and search. ORGAN_PLASMA and MEDICAL_TRANSPORT are intentionally excluded. */
export const ALLOWED_CATEGORIES = [
  'BLOOD_DONATION',
  'MEDICINE_GIVEAWAY',
  'RARE_MEDICINE_SEARCH',
  'EQUIPMENT_LENDING',
  'CAREGIVER_HELP',
  'EXPIRING_MEDICINE',
] as const;

export type AllowedCategory = (typeof ALLOWED_CATEGORIES)[number];

export class CreateCommunityRequestDto {
  @IsIn(ALLOWED_CATEGORIES, {
    message: `category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`,
  })
  category: AllowedCategory;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(community_request_urgency)
  @IsOptional()
  urgency?: community_request_urgency;

  @IsInt()
  @Min(1, { message: 'peopleNeeded must be at least 1' })
  @Max(100, { message: 'peopleNeeded cannot exceed 100' })
  @IsOptional()
  peopleNeeded?: number;

  /** Wilaya code (e.g. "16") — normalized server-side */
  @IsString()
  @IsOptional()
  wilaya?: string;

  @IsOptional()
  latitude?: number | null;

  @IsOptional()
  longitude?: number | null;

  @IsString()
  @IsOptional()
  locationLabel?: string;

  /**
   * Category-specific metadata.
   * Allowed keys are whitelisted per category in the service.
   * When sent as multipart/form-data, this arrives as a JSON string
   * and is parsed to an object by the Transform decorator.
   */
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch {
        return {};
      }
    }
    return value ?? {};
  })
  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}
