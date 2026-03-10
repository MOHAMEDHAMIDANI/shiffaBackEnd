// src/encryption/dto/key-rotation.dto.ts
import { IsString, IsArray, IsNotEmpty, ArrayMinSize } from 'class-validator';

export class RotateFilesDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsString({ each: true })
    @IsNotEmpty()
    filePaths: string[];
}

export class EncryptTextDto {
    @IsString()
    @IsNotEmpty()
    text: string;
}

export class DecryptTextDto {
    @IsString()
    @IsNotEmpty()
    encryptedText: string;
}
