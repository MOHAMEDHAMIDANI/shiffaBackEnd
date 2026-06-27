import { Injectable } from '@nestjs/common';
import { medical_specialty } from '../common/enum/all.enum';

/**
 * Configuration for a specialty that may have a dedicated page.
 */
export interface SpecialtyConfig {
  /** Enum key (matches medical_specialty) */
  key: medical_specialty;
  /** URL-safe slug used in API routes and frontend routing */
  slug: string;
  /** Whether this specialty has a dedicated page with structured modules */
  hasDedicatedPage: boolean;
}

/**
 * Central registry that determines which specialties have dedicated pages.
 *
 * This is the single authoritative source on the backend.
 * The frontend has a mirror registry in `useSpecialtyRegistry.ts`.
 *
 * Future: load from a config table for per-clinic subscription gating.
 */
@Injectable()
export class SpecialtyRegistryService {
  private readonly registry: Map<string, SpecialtyConfig>;

  constructor() {
    const configs: SpecialtyConfig[] = [
      { key: medical_specialty.DENTAL, slug: 'dental', hasDedicatedPage: true },
      {
        key: medical_specialty.CARDIOLOGY,
        slug: 'cardiology',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.NEUROLOGY,
        slug: 'neurology',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.ORTHOPEDICS,
        slug: 'orthopedics',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.OPHTHALMOLOGY,
        slug: 'ophthalmology',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.DERMATOLOGY,
        slug: 'dermatology',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.GYNECOLOGY,
        slug: 'gynecology',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.PEDIATRICS,
        slug: 'pediatrics',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.PULMONOLOGY,
        slug: 'pulmonology',
        hasDedicatedPage: true,
      },
      {
        key: medical_specialty.PSYCHIATRY,
        slug: 'psychiatry',
        hasDedicatedPage: true,
      },
    ];

    this.registry = new Map(configs.map((c) => [c.key, c]));
  }

  /** Get config for a specialty enum key */
  getConfig(specialty: medical_specialty): SpecialtyConfig | undefined {
    return this.registry.get(specialty);
  }

  /** Get config by URL slug */
  getConfigBySlug(slug: string): SpecialtyConfig | undefined {
    return Array.from(this.registry.values()).find((c) => c.slug === slug);
  }

  /** Check if a specialty has a dedicated page */
  hasDedicatedPage(specialty: medical_specialty): boolean {
    return this.registry.get(specialty)?.hasDedicatedPage ?? false;
  }

  /** Get all specialties that have dedicated pages */
  getAllDedicatedSpecialties(): SpecialtyConfig[] {
    return Array.from(this.registry.values()).filter((c) => c.hasDedicatedPage);
  }

  /** Get slug for a specialty enum key */
  getSlug(specialty: medical_specialty): string | undefined {
    return this.registry.get(specialty)?.slug;
  }
}
