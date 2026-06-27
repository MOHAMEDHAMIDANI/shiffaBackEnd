import { IsString, IsEnum, IsArray, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { staff_permission } from 'src/common/enum/all.enum';

export class CreateClinicRoleDto {
  @ApiProperty({
    description: 'Name of the custom role (e.g., Physiotherapist)',
  })
  @IsString()
  name: string;

  @ApiPropertyOptional({
    enum: staff_permission,
    isArray: true,
    description: 'Permissions granted to this role',
  })
  @IsOptional()
  @IsArray()
  @IsEnum(staff_permission, { each: true })
  permissions?: staff_permission[];

  @ApiProperty({ description: 'ID of the clinic this role belongs to' })
  @IsString()
  clinicId: string;
}
