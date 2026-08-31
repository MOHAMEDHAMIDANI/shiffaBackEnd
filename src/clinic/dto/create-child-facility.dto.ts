import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { FacilityType } from 'src/common/enum/all.enum';

export class CreateChildFacilityDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(FacilityType)
  facilityType: FacilityType;

  /**
   * Optional: which branch of the parent facility this department is physically located at.
   * If null, the department is considered clinic-wide.
   */
  @IsOptional()
  @IsUUID()
  parentBranchId?: string;
}
