import {
  IsOptional,
  IsString,
  IsInt,
  Min,
  Max,
  IsIn,
  IsEnum,
} from 'class-validator';
import { Type } from 'class-transformer';
import { community_request_urgency } from 'src/common/enum/all.enum';
import { ALLOWED_CATEGORIES } from './create-community-request.dto';

export class SearchCommunityRequestDto {
  @IsIn(ALLOWED_CATEGORIES)
  @IsOptional()
  category?: string;

  @IsEnum(community_request_urgency)
  @IsOptional()
  urgency?: community_request_urgency;

  /** Search query text (searches title, description, locationLabel, metadata) */
  @IsString()
  @IsOptional()
  q?: string;

  @IsString()
  @IsOptional()
  search?: string;

  /** Wilaya code, name, or "code - name" — normalized server-side */
  @IsString()
  @IsOptional()
  wilaya?: string;

  @IsOptional()
  lat?: string;

  @IsOptional()
  lng?: string;

  @IsOptional()
  radius?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  @IsOptional()
  limit?: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  offset?: number;
}
