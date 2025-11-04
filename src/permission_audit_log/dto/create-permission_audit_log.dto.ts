import { IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreatePermissionAuditLogDto {
    @IsUUID()
    @IsOptional()
    permissionId?: string;

    @IsString()
    @IsNotEmpty()
    action: string;

    @IsUUID()
    @IsNotEmpty()
    changedById: string;

    @IsDateString()
    @IsOptional()
    changedAt?: string;

    @IsOptional()
    oldValues?: any;

    @IsOptional()
    newValues?: any;
}


