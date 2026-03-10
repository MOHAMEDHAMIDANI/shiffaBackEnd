import { Module, Global } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from '../auth/auth.module';
import { EncryptionService } from './encryption.service';
import { FileEncryptionService } from './file-encryption.service';
import { KeyRotationService } from './key-rotation.service';
import { KeyRotationController } from './key-rotation.controller';
import { EncryptionController } from './encryption.controller';
import { JwtModule } from '@nestjs/jwt';

@Global()
@Module({
    imports: [
        ScheduleModule.forRoot(),
        AuthModule,
        JwtModule
    ],
    providers: [
        EncryptionService, 
        FileEncryptionService,
        KeyRotationService,
    ],
    controllers: [
        KeyRotationController,
        EncryptionController,
    ],
    exports: [
        EncryptionService, 
        FileEncryptionService,
        KeyRotationService,
    ],
})
export class EncryptionModule { }