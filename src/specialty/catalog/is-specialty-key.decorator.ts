import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn } from 'class-validator';
import { SPECIALTY_KEYS } from './specialties.data';
import { resolveSpecialty } from './specialty-catalog.service';

/**
 * A specialty field: accepts a catalog key or any known alias/label
 * ("Cardiologue", "PNEUMOLOGY") and stores the canonical key. Unknown text
 * is rejected.
 */
export function IsSpecialtyKey() {
  return applyDecorators(
    Transform(({ value }) => (typeof value === 'string' ? resolveSpecialty(value) ?? value : value)),
    IsIn(SPECIALTY_KEYS, { message: 'Unknown specialty' }),
  );
}
