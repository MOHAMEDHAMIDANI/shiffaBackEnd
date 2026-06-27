import { Injectable, Logger } from '@nestjs/common';

/**
 * ============================================================================
 * SearchIndexerService — STUBBED FOR COST OPTIMIZATION (POSTGRES SEARCH)
 * ============================================================================
 * This service previously managed Elasticsearch indices and Redis GEO keys.
 * Since we moved to PostgreSQL FTS and SQL-based geo-search, this indexing
 * logic is no longer needed.
 *
 * Methods are preserved as no-ops to maintain compatibility with existing
 * event listeners and services.
 * ============================================================================
 */
@Injectable()
export class SearchIndexerService {
  private readonly logger = new Logger(SearchIndexerService.name);

  constructor() {
    this.logger.log(
      'SearchIndexerService initialized in STUB mode (using Postgres Search)',
    );
  }

  async reindexAll() {
    this.logger.log(
      'reindexAll: Skipping (Postgres search is direct-to-database)',
    );
    return { message: 'Reindex skipped (using Postgres search)' };
  }

  async reindexClinics() {
    return { indexed: 0 };
  }
  async reindexDoctors() {
    return { indexed: 0 };
  }
  async reindexBranches() {
    return { indexed: 0 };
  }
  async populateGeoBranches() {
    return { indexed: 0 };
  }

  async reindexClinicById(clinicId: string) {
    this.logger.debug(`Indexing skipped for clinic ${clinicId}`);
    return { indexed: 0 };
  }

  async reindexDoctorById(doctorId: string) {
    this.logger.debug(`Indexing skipped for doctor ${doctorId}`);
    return { indexed: 0 };
  }

  async reindexBranchById(branchId: string, clinicId?: string) {
    this.logger.debug(`Indexing skipped for branch ${branchId}`);
    return { indexed: 0 };
  }

  async removeClinicById(clinicId: string, branchIds: string[] = []) {
    return { removed: 0 };
  }
  async removeDoctorById(doctorId: string) {
    return { removed: 0 };
  }
  async removeBranchById(branchId: string, clinicId?: string) {
    return { removed: 0 };
  }
}
