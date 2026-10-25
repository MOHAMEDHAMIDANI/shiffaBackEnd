import { IsString, IsNotEmpty } from 'class-validator';

export class RespondCommunityRequestDto {
  @IsString()
  @IsNotEmpty()
  message: string;

  @IsString()
  @IsNotEmpty({ message: 'contact-phone is required' })
  contactPhone: string;
}

