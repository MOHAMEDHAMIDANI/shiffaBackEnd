import { BadRequestException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiPropertyOptional, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Public } from 'src/common/decorators';
import { DataSource } from 'typeorm';
import { PharmacyMatchingService } from './pharmacy-matching.service';
import { MatchItem } from './matching-math';

class AvailabilityQueryDto {
  @ApiProperty({ description: 'Comma-separated medication names or DCIs (max 20)' })
  @IsString()
  @MaxLength(2000)
  medications: string;

  /** Without lat/lng: every pharmacy that has the medicines, any distance. */
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng?: number;
  @ApiPropertyOptional({ default: 15 }) @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(50) radiusKm?: number;
}

class OnePharmacyQueryDto {
  @ApiProperty({ description: 'Comma-separated medication names or DCIs (max 20)' })
  @IsString()
  @MaxLength(2000)
  medications: string;
}

class SuggestQueryDto {
  @ApiProperty() @IsString() @MaxLength(60) q: string;
}

/**
 * Public "which pharmacy near me has my medications" (plan step 10).
 * Signed-in patients searching from a prescription use POST /patient/rx-journey/match.
 * GET /search/pharmacy-stock stays for old clients and searches without a location.
 */
@ApiTags('Search')
@Controller('search')
export class PharmacyAvailabilityController {
  constructor(
    private readonly matching: PharmacyMatchingService,
    private readonly dataSource: DataSource,
  ) {}

  /** "Does this pharmacy have my medicines?" — used on the pharmacy's public page. */
  @Public()
  @Get('pharmacy-availability/:clinicId')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async onePharmacy(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Query() q: OnePharmacyQueryDto) {
    const names = [...new Set(q.medications.split(',').map((n) => n.trim().slice(0, 100)).filter((n) => n.length >= 2))].slice(0, 20);
    if (!names.length) throw new BadRequestException('Type at least one medication');
    const [branch] = await this.dataSource.query(
      `SELECT b.latitude AS lat, b.longitude AS lng
         FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id
        WHERE c.id = $1 AND c.facility_type = 'PHARMACY' AND b."isActive" = true AND b.latitude IS NOT NULL
        ORDER BY b."isMainBranch" DESC LIMIT 1`,
      [clinicId],
    );
    if (!branch) throw new NotFoundException('Pharmacy not found');
    const items: MatchItem[] = names.map((name) => ({ key: name, medicationId: null, dci: name, name, qty: 1, genericAllowed: true }));
    const res = await this.matching.match(items, { origin: { lat: Number(branch.lat), lng: Number(branch.lng) }, onlyClinicIds: [clinicId], limit: 1 });
    const hit = [...res.fullMatches, ...res.partialMatches].find((p) => p.id === clinicId) ?? null;
    return {
      covered: hit?.covered ?? [],
      missing: hit ? hit.missing : names,
      stockConfidence: hit?.stockConfidence ?? null,
      // Per medicine: the product found and its price (null when the pharmacy hides prices).
      items: ((hit as any)?.items ?? []).map((i: any) => ({ key: i.key, covered: i.covered, productName: i.productName, unitPrice: i.unitPrice })),
    };
  }

  /** Autocomplete for the public medication search (national catalogue, brand or DCI). */
  @Public()
  @Get('medication-suggest')
  @Throttle({ default: { limit: 90, ttl: 60_000 } })
  async suggest(@Query() q: SuggestQueryDto) {
    const term = q.q.trim();
    if (term.length < 2) return [];
    const like = term.replace(/[\\%_]/g, (c) => `\\${c}`);
    const rows: Array<{ id: string; name: string; dci: string | null; dosage: string | null; form: string | null }> = await this.dataSource.query(
      `SELECT id, nom_de_marque AS name, dci, dosage, forme AS form
         FROM medication_catalog
        WHERE "isActive" = true AND (nom_de_marque ILIKE $1 OR dci ILIKE $1)
        ORDER BY CASE WHEN nom_de_marque ILIKE $2 THEN 0 WHEN dci ILIKE $2 THEN 1 ELSE 2 END, nom_de_marque
        LIMIT 12`,
      [`%${like}%`, `${like}%`],
    );
    return rows;
  }

  @Public()
  @Get('pharmacy-availability')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async availability(@Query() q: AvailabilityQueryDto) {
    const names = [...new Set(q.medications.split(',').map((n) => n.trim().slice(0, 100)).filter((n) => n.length >= 2))].slice(0, 20);
    if (!names.length) throw new BadRequestException('Type at least one medication');
    // Free text: the name is tried as a brand and as a DCI
    const items: MatchItem[] = names.map((name) => ({ key: name, medicationId: null, dci: name, name, qty: 1, genericAllowed: true }));
    if (q.lat == null || q.lng == null) {
      return this.matching.match(items, { origin: { lat: 0, lng: 0 }, anywhere: true, limit: 30 });
    }
    return this.matching.match(items, { origin: { lat: q.lat, lng: q.lng }, radiusKm: q.radiusKm, limit: 30 });
  }
}
