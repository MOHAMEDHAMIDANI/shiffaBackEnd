import { Controller, Get, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from 'src/common/decorators/public.decorator';
import {
  PrescriptionSigningService,
  VerificationResult,
} from './services/prescription-signing.service';

@Controller('prescriptions')
export class PrescriptionVerifyController {
  constructor(private readonly signingService: PrescriptionSigningService) {}

  /**
   * GET /prescriptions/verify/:token
   * Public read-only endpoint for pharmacists and patients to verify prescription authenticity.
   * Rate-limited to 10 requests/min per IP.
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Get('verify/:token')
  async verify(@Param('token') token: string): Promise<VerificationResult> {
    return this.signingService.verifyToken(token);
  }
}


