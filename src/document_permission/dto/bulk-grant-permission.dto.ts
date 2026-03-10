import { IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { GrantPermissionDto } from './grant-permission.dto';

export class BulkGrantPermissionDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GrantPermissionDto)
  grants: GrantPermissionDto[];
}
