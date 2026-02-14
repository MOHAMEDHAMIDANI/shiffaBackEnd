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
    await Promise.all([
      this.ensureIndex(this.clinicIndex),
      this.ensureIndex(this.doctorIndex),
      this.ensureIndex(this.branchIndex, {
        properties: {
          location: { type: 'geo_point' },
        },
      }),
    ]);

    await Promise.all([
      this.reindexClinics(),
      this.reindexDoctors(),
      this.reindexBranches(),
      this.populateGeoBranches(),
    ]);

    await this.elastic.indices.refresh({
      index: [this.clinicIndex, this.doctorIndex, this.branchIndex],
      ignore_unavailable: true,
    });

    return { message: 'Reindex completed' };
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
      this.logger.warn('Some clinic documents failed to index');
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
      this.logger.warn('Some doctor documents failed to index');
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
      this.logger.warn('Some branch documents failed to index');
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
    });

    await this.reindexDoctorsByClinicId(clinicId);
    return { indexed: 1 };
  }

  async reindexDoctorById(doctorId: string) {
    const doctor = await this.doctorRepository.findWithBranches(doctorId);
    if (!doctor) return { indexed: 0 };

    await this.elastic.update({
      index: this.doctorIndex,
      id: doctor.id,
      doc: this.buildDoctorDoc(doctor),
      doc_as_upsert: true,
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
    await this.geoRedis.zrem(this.geoBranchKey, ...branchIds);
  }

  private async safeDelete(index: string, id: string) {
    try {
      await this.elastic.delete({ index, id });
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
      isVerified: doctor.isVerified,
      isAvailable: doctor.isAvailable,
    };
  }

  private buildBranchDoc(branch: any) {
    const clinicName = branch.clinic?.name;
    const clinicType = branch.clinic?.type;

    return {
      branchId: branch.id,
      clinicId: branch.clinicId,
      clinicName,
      clinicType,
      address: branch.address,
      wilaya: branch.wilaya,
      commune: branch.commune,
      email: branch.email,
      phoneNumber: branch.phoneNumber,
      isMainBranch: branch.isMainBranch,
      isActive: branch.isActive,
      rating: branch.rating,
      ratingCount: branch.ratingCount,
      openDays: branch.openDays,
      closedDays: branch.closedDays,
      openingTime: branch.openingTime,
      closingTime: branch.closingTime,
      openState: branch.openState,
      openStatus: branch.openStatus,
      onlineBookingEnabled: branch.onlineBookingEnabled,
      defaultSlotDuration: branch.defaultSlotDuration,
      maxDailyAppointments: branch.maxDailyAppointments,
      maxPatientsPerSlot: branch.maxPatientsPerSlot,
      maxDoctors: branch.maxDoctors,
      location:
        branch.latitude != null && branch.longitude != null
          ? { lat: branch.latitude, lon: branch.longitude }
          : undefined,
    };
  }
}
