import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { DevicePlatform } from 'src/common/enum/all.enum';

export class RegisterDeviceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  deviceToken: string;

  @IsEnum(DevicePlatform)
  platform: DevicePlatform;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  deviceName?: string;
}
