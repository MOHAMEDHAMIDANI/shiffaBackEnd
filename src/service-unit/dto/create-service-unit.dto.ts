import { IsEnum, IsNotEmpty, IsString, IsUUID } from 'class-validator';
import { ServiceUnitType } from 'src/common/enum/all.enum';

export class CreateServiceUnitDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(ServiceUnitType)
  @IsNotEmpty()
  type: ServiceUnitType;

  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  @IsUUID()
  @IsNotEmpty()
  branchId: string;
}
