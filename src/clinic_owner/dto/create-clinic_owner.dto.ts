import {
  IsString,
  IsBoolean,
  IsOptional,
  IsInt,
  Min,
  IsNotEmpty,
} from 'class-validator';
import { createUserDto } from 'src/auth/dto/auth.dto';

export class CreateClinicOwnerDto {
  @IsString()
  @IsOptional()
  businessLicense?: string;

  @IsNotEmpty()
  user: createUserDto;
}
