import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateNotificationDto {
    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    type: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    category: string;

    @IsString()
    @IsOptional()
    title?: string;

    @IsString()
    @IsOptional()
    message?: string;

    @IsOptional()
    data?: any;

    @IsBoolean()
    @IsOptional()
    isRead?: boolean;
}


