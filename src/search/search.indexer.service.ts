import { Inject, Injectable, Logger } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { REDIS_CLIENTS } from 'src/redis/redis.module';
import { ClinicRepository } from 'src/clinic/clinic.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { ELASTIC_CLIENT } from './search.service';

@Injectable()
export class SearchIndexerService {
  private readonly logger = new Logger(SearchIndexerService.name);
  private readonly clinicIndex: string;
  private readonly doctorIndex: string;
  private readonly branchIndex: string;
  private readonly geoBranchKey: string;

  constructor(
    @Inject(ELASTIC_CLIENT) private readonly elastic: Client,
    @Inject(REDIS_CLIENTS.GEO) private readonly geoRedis: Redis,
    private readonly clinicRepository: ClinicRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly configService: ConfigService,
  ) {
    this.clinicIndex = this.configService.get<string>('ELASTICSEARCH_CLINIC_INDEX', 'clinics');
    this.doctorIndex = this.configService.get<string>('ELASTICSEARCH_DOCTOR_INDEX', 'doctors');
    this.branchIndex = this.configService.get<string>('ELASTICSEARCH_BRANCH_INDEX', 'branches');
    this.geoBranchKey = this.configService.get<string>('REDIS_GEO_BRANCH_KEY', 'geo:clinic_branch');
  }

  async reindexAll() {
    // Delete existing indices and recreate with correct mappings
    // This ensures geo_point and field types are correct even if data shape changed
    await Promise.all([
      this.recreateIndex(this.clinicIndex),
      this.recreateIndex(this.doctorIndex),
      this.recreateIndex(this.branchIndex, {
        properties: {
          location: { type: 'geo_point' },
          openDays: { type: 'object', enabled: false },
          closedDays: { type: 'object', enabled: false },
        },
      }),
    ]);

    const [clinics, doctors, branches, geo] = await Promise.allSettled([
      this.reindexClinics(),
      this.reindexDoctors(),
      this.reindexBranches(),
      this.populateGeoBranches(),
    ]);

    await this.elastic.indices.refresh({
      index: [this.clinicIndex, this.doctorIndex, this.branchIndex],
      ignore_unavailable: true,
    });

    return {
      message: 'Reindex completed',
      clinics: clinics.status === 'fulfilled' ? clinics.value : { error: clinics.reason?.message },
      doctors: doctors.status === 'fulfilled' ? doctors.value : { error: doctors.reason?.message },
      branches: branches.status === 'fulfilled' ? branches.value : { error: branches.reason?.message },
      geo: geo.status === 'fulfilled' ? geo.value : { error: geo.reason?.message },
    };
  }

  async reindexClinics() {
    await this.ensureIndex(this.clinicIndex);
    const clinics = await this.clinicRepository.findAllWithBranches();

    const body = clinics.flatMap((clinic) => {
      const doc = this.buildClinicDoc(clinic);

      return [
        { update: { _index: this.clinicIndex, _id: clinic.id } },
        { doc, doc_as_upsert: true },
      ];
    });

    if (body.length === 0) {
      return { indexed: 0 };
    }

    const response = await this.elastic.bulk({ refresh: false, body });
    if (response.errors) {
      this.logBulkErrors('clinic', response);
    }

    return { indexed: clinics.length };
  }

  async reindexDoctors() {
    await this.ensureIndex(this.doctorIndex);
    const doctors = await this.doctorRepository.findAllActive();

    const body = doctors.flatMap((doctor) => {
      const doc = this.buildDoctorDoc(doctor);

      return [
        { update: { _index: this.doctorIndex, _id: doctor.id } },
        { doc, doc_as_upsert: true },
      ];
    });

    if (body.length === 0) {
      return { indexed: 0 };
    }

    const response = await this.elastic.bulk({ refresh: false, body });
    if (response.errors) {
      this.logBulkErrors('doctor', response);
    }

    return { indexed: doctors.length };
  }

  async reindexBranches() {
    await this.ensureIndex(this.branchIndex, {
      properties: {
        location: { type: 'geo_point' },
      },
    });
    const branches = await this.clinicBranchRepository.findAllWithClinic();

    const body = branches.flatMap((branch) => {
      const doc = this.buildBranchDoc(branch);

      return [
        { update: { _index: this.branchIndex, _id: branch.id } },
        { doc, doc_as_upsert: true },
      ];
    });

    if (body.length === 0) {
      return { indexed: 0 };
    }

    const response = await this.elastic.bulk({ refresh: false, body });
    if (response.errors) {
      this.logBulkErrors('branch', response);
    }

    return { indexed: branches.length };
  }

  async populateGeoBranches() {
    const branches = await this.clinicBranchRepository.findAllWithClinic();
    await this.geoRedis.del(this.geoBranchKey);

    const pipeline = this.geoRedis.pipeline();
    for (const branch of branches) {
      if (branch.longitude == null || branch.latitude == null) {
        continue;
      }
      pipeline.geoadd(
        this.geoBranchKey,
        branch.longitude,
        branch.latitude,
        branch.id,
      );
    }

    await pipeline.exec();
    return { indexed: branches.length };
  }

  async reindexClinicById(clinicId: string) {
    const clinic = await this.clinicRepository.findByIdWithBranches(clinicId);
    if (!clinic) return { indexed: 0 };

    await this.elastic.update({
      index: this.clinicIndex,
      id: clinic.id,
      doc: this.buildClinicDoc(clinic),
      doc_as_upsert: true,
      refresh: true,
      retry_on_conflict: 3,
    });

    await this.reindexDoctorsByClinicId(clinicId);
    return { indexed: 1 };
  }

  async reindexDoctorById(doctorId: string) {
    const doctor = await this.doctorRepository.findWithBranches(doctorId);
    if (!doctor) return { indexed: 0 };

    await this.ensureIndex(this.doctorIndex);
    await this.elastic.update({
      index: this.doctorIndex,
      id: doctor.id,
      doc: this.buildDoctorDoc(doctor),
      doc_as_upsert: true,
      refresh: true,
      retry_on_conflict: 3,
    });

    return { indexed: 1 };
  }

  async reindexBranchById(branchId: string, clinicId?: string) {
    const branch = await this.clinicBranchRepository.findById(branchId);
    if (branch) {
      await this.ensureIndex(this.branchIndex, {
        properties: {
          location: { type: 'geo_point' },
        },
      });
      await this.elastic.update({
        index: this.branchIndex,
        id: branch.id,
        doc: this.buildBranchDoc(branch),
        doc_as_upsert: true,
        refresh: true,
        retry_on_conflict: 3,
      });
    }

    await this.updateBranchGeo(branchId);

    if (clinicId) {
      await this.reindexClinicById(clinicId);
    } else {
      if (branch?.clinicId) {
        await this.reindexClinicById(branch.clinicId);
      }
    }

    await this.reindexDoctorsByBranchId(branchId);
    return { indexed: 1 };
  }

  async removeClinicById(clinicId: string, branchIds: string[] = []) {
    await this.safeDelete(this.clinicIndex, clinicId);
    if (branchIds.length) {
      await this.removeBranchIds(branchIds);
    }
    return { removed: 1 };
  }

  async removeDoctorById(doctorId: string) {
    await this.safeDelete(this.doctorIndex, doctorId);
    return { removed: 1 };
  }

  async removeBranchById(branchId: string, clinicId?: string) {
    await this.safeDelete(this.branchIndex, branchId);
    await this.removeBranchIds([branchId]);
    if (clinicId) {
      await this.reindexClinicById(clinicId);
    }
    await this.reindexDoctorsByBranchId(branchId);
    return { removed: 1 };
  }

  private async reindexDoctorsByClinicId(clinicId: string) {
    const doctorIds = await this.doctorRepository.findIdsByClinicIds([clinicId]);
    await Promise.all(doctorIds.map((id) => this.reindexDoctorById(id)));
  }

  private async reindexDoctorsByBranchId(branchId: string) {
    const doctorIds = await this.doctorRepository.findIdsByBranchIds([branchId]);
    await Promise.all(doctorIds.map((id) => this.reindexDoctorById(id)));
  }

  private async updateBranchGeo(branchId: string) {
    const branch = await this.clinicBranchRepository.findById(branchId);
    if (!branch || branch.longitude == null || branch.latitude == null) {
      await this.removeBranchIds([branchId]);
      return;
    }
    await this.geoRedis.geoadd(
      this.geoBranchKey,
      branch.longitude,
      branch.latitude,
      branch.id,
    );
  }

  private async removeBranchIds(branchIds: string[]) {
    if (!branchIds.length) return;
    await Promise.all([
      this.geoRedis.zrem(this.geoBranchKey, ...branchIds),
      ...branchIds.map((id) => this.safeDelete(this.branchIndex, id)),
    ]);
  }

  private async safeDelete(index: string, id: string) {
    try {
      await this.elastic.delete({ index, id, refresh: true });
    } catch (error: any) {
      if (error?.meta?.statusCode !== 404) {
        throw error;
      }
    }
  }

  private async ensureIndex(
    index: string,
    mappings?: Record<string, any>,
  ) {
    const existsResponse = await this.elastic.indices.exists({ index });
    const exists =
      typeof existsResponse === 'boolean'
        ? existsResponse
        : (existsResponse as any)?.body;
    if (!exists) {
      if (mappings) {
        await this.elastic.indices.create({ index, mappings });
      } else {
        await this.elastic.indices.create({ index });
      }
    }
  }

  /**
   * Delete and recreate an index with the given mappings.
   * Used by reindexAll to ensure mappings are always correct.
   */
  private async recreateIndex(
    index: string,
    mappings?: Record<string, any>,
  ) {
    try {
      const existsResponse = await this.elastic.indices.exists({ index });
      const exists =
        typeof existsResponse === 'boolean'
          ? existsResponse
          : (existsResponse as any)?.body;
      if (exists) {
        await this.elastic.indices.delete({ index });
        this.logger.log(`Deleted index: ${index}`);
      }
    } catch (err) {
      this.logger.warn(`Could not delete index ${index}: ${err?.message}`);
    }
    if (mappings) {
      await this.elastic.indices.create({ index, mappings });
    } else {
      await this.elastic.indices.create({ index });
    }
    this.logger.log(`Created index: ${index}`);
  }

  private buildClinicDoc(clinic: any) {
    const branchIds = clinic.branches?.map((b) => b.id) ?? [];
    const branchWilayas = (clinic.branches ?? [])
      .map((b) => b.wilaya)
      .filter(Boolean);
    const branchNames = (clinic.branches ?? [])
      .map((b) => b.address)
      .filter(Boolean);

    return {
      clinicId: clinic.id,
      clinicName: clinic.name,
      name: clinic.name,
      subdomain: clinic.subdomain,
      description: clinic.description,
      type: clinic.type,
      services: clinic.services ?? [],
      branchIds,
      branchWilayas,
      branchNames,
      isActive: clinic.isActive,
    };
  }

  private buildDoctorDoc(doctor: any) {
    const doctorName = doctor.user
      ? `${doctor.user.firstName ?? ''} ${doctor.user.lastName ?? ''}`.trim()
      : '';

    const branches = doctor.associations?.map((a) => a.branch).filter(Boolean) ?? [];
    const branchIds = branches.map((b) => b.id);
    const branchWilayas = branches.map((b) => b.wilaya).filter(Boolean);
    const clinicNames = branches
      .map((b) => b.clinic?.name)
      .filter(Boolean);
    const clinicTypes = branches
      .map((b) => b.clinic?.type)
      .filter(Boolean);
    const branchName = branches.map((b) => b.address).filter(Boolean);

    const primaryBranch = doctor.primaryBranch;
    const primaryBranchId = primaryBranch?.id ?? branchIds[0] ?? null;
    const primaryBranchSubdomain = primaryBranch?.clinic?.subdomain
      ?? branches[0]?.clinic?.subdomain
      ?? null;

    return {
      doctorId: doctor.id,
      doctorName,
      name: doctorName,
      specialization: doctor.specialization,
      clinicName: clinicNames,
      clinicType: clinicTypes,
      clinicBranchId: branchIds,
      branchWilayas,
      branchName,
      primaryBranchId,
      primaryBranchSubdomain,
      isVerified: doctor.isVerified,
      isAvailable: doctor.isAvailable,
    };
  }

  /**
   * Log details of failed bulk operations so we can see exactly which docs failed and why.
   */
  private logBulkErrors(type: string, response: any) {
    const failed = (response.items ?? []).filter((item: any) => {
      const action = item.update || item.index || item.delete;
      return action?.error;
    });
    this.logger.warn(
      `${failed.length} ${type} document(s) failed to index`,
    );
    for (const item of failed.slice(0, 5)) {
      const action = item.update || item.index || item.delete;
      this.logger.warn(
        `  [${type}] id=${action?._id} — ${action?.error?.type}: ${action?.error?.reason}`,
      );
    }
    if (failed.length > 5) {
      this.logger.warn(`  ... and ${failed.length - 5} more`);
    }
  }

  /**
   * Validate that lat/lon are within valid ranges for a geo_point.
   */
  /**
   * Convert openDays/closedDays from {mon: true, tue: false, wed: true} → ['mon', 'wed']
   */
  private extractActiveDays(days: any): string[] {
    if (!days || typeof days !== 'object') return [];
    if (Array.isArray(days)) return days.map(String);
    return Object.entries(days)
      .filter(([, active]) => active)
      .map(([day]) => day.toLowerCase());
  }

  private isValidGeoPoint(lat: any, lon: any): boolean {
    const la = Number(lat);
    const lo = Number(lon);
    return (
      !isNaN(la) && !isNaN(lo) &&
      la >= -90 && la <= 90 &&
      lo >= -180 && lo <= 180 &&
      !(la === 0 && lo === 0) // skip 0,0 — almost certainly bad data
    );
  }

  private buildBranchDoc(branch: any) {
    const clinicName = branch.clinic?.name;
    const clinicType = branch.clinic?.type;

    const hasValidLocation = this.isValidGeoPoint(branch.latitude, branch.longitude);
    if (branch.latitude != null && branch.longitude != null && !hasValidLocation) {
      this.logger.warn(
        `Branch ${branch.id} has invalid coordinates: lat=${branch.latitude}, lon=${branch.longitude} — skipping geo_point`,
      );
    }

    // Convert openDays object {mon: true, tue: true} → ['mon', 'tue'] for ES text compatibility
    const openDaysList = this.extractActiveDays(branch.openDays);
    const closedDaysList = this.extractActiveDays(branch.closedDays);

    const clinicSubdomain = branch.clinic?.subdomain;

    return {
      branchId: branch.id,
      clinicId: branch.clinicId,
      clinicName,
      clinicType,
      clinicSubdomain,
      address: branch.address,
      wilaya: branch.wilaya,
      commune: branch.commune,
      // Only index public contact info — no internal fields
      phoneNumber: branch.phoneNumber,
      email: branch.email,
      isMainBranch: branch.isMainBranch,
      isActive: branch.isActive,
      rating: branch.rating,
      ratingCount: branch.ratingCount,
      openDays: openDaysList,
      closedDays: closedDaysList,
      openingTime: branch.openingTime,
      closingTime: branch.closingTime,
      openState: branch.openState,
      openStatus: branch.openStatus,
      onlineBookingEnabled: branch.onlineBookingEnabled,
      location: hasValidLocation
        ? { lat: Number(branch.latitude), lon: Number(branch.longitude) }
        : undefined,
    };
  }
}
