import { IsEnum, IsNotEmpty, IsString } from 'class-validator';
import { FacilityType } from 'src/common/enum/all.enum';

export class CreateChildFacilityDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(FacilityType)
  facilityType: FacilityType;
}
