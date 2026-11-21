import { Module, Global } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EncryptionService } from './encryption.service';
import { FileEncryptionService } from './file-encryption.service';
import { KeyRotationService } from './key-rotation.service';
import { KeyRotationController } from './key-rotation.controller';
import { EncryptionController } from './encryption.controller';
import { JwtModule } from '@nestjs/jwt';
import { KeyManagementService } from './key-management.service';
import { EncryptionUsageService } from './encryption-usage.service';
import { FileRekeyService } from './file-rekey.service';
import { CacheModule } from '@nestjs/cache-manager';

@Global()
@Module({
  imports: [AuthModule, JwtModule, CacheModule.register()],
  providers: [
    KeyManagementService,
    EncryptionService,
    FileEncryptionService,
    EncryptionUsageService,
    FileRekeyService,
    KeyRotationService,
  ],
  controllers: [KeyRotationController, EncryptionController],
  exports: [
    KeyManagementService,
    EncryptionService,
    FileEncryptionService,
    EncryptionUsageService,
    FileRekeyService,
    KeyRotationService,
  ],
})
export class EncryptionModule {}
