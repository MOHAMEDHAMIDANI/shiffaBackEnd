import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DispensePrescriptionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  dispensedBy: string;
}
