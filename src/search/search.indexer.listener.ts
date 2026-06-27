import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SearchIndexerService } from './search.indexer.service';

@Injectable()
export class SearchIndexerListener {
  private readonly logger = new Logger(SearchIndexerListener.name);

  constructor(private readonly indexer: SearchIndexerService) {}

  @OnEvent('clinic.created')
  async handleClinicCreated(payload: { clinicId: string }) {
    this.logger.debug(`Indexing clinic created: ${payload.clinicId}`);
    await this.indexer.reindexClinicById(payload.clinicId);
  }

  @OnEvent('clinic.updated')
  async handleClinicUpdated(payload: { clinicId: string }) {
    this.logger.debug(`Indexing clinic updated: ${payload.clinicId}`);
    await this.indexer.reindexClinicById(payload.clinicId);
  }

  @OnEvent('clinic.deleted')
  async handleClinicDeleted(payload: {
    clinicId: string;
    branchIds?: string[];
  }) {
    this.logger.debug(`Removing clinic from index: ${payload.clinicId}`);
    await this.indexer.removeClinicById(
      payload.clinicId,
      payload.branchIds ?? [],
    );
  }

  @OnEvent('branch.created')
  async handleBranchCreated(payload: { branchId: string; clinicId: string }) {
    this.logger.debug(`Indexing branch created: ${payload.branchId}`);
    await this.indexer.reindexBranchById(payload.branchId, payload.clinicId);
  }

  @OnEvent('branch.updated')
  async handleBranchUpdated(payload: { branchId: string; clinicId: string }) {
    this.logger.debug(`Indexing branch updated: ${payload.branchId}`);
    await this.indexer.reindexBranchById(payload.branchId, payload.clinicId);
  }

  @OnEvent('branch.deleted')
  async handleBranchDeleted(payload: { branchId: string; clinicId: string }) {
    this.logger.debug(`Removing branch from geo index: ${payload.branchId}`);
    await this.indexer.removeBranchById(payload.branchId, payload.clinicId);
  }

  @OnEvent('doctor.created')
  async handleDoctorCreated(payload: { doctorId: string }) {
    this.logger.debug(`Indexing doctor created: ${payload.doctorId}`);
    await this.indexer.reindexDoctorById(payload.doctorId);
  }

  @OnEvent('doctor.updated')
  async handleDoctorUpdated(payload: { doctorId: string }) {
    this.logger.debug(`Indexing doctor updated: ${payload.doctorId}`);
    await this.indexer.reindexDoctorById(payload.doctorId);
  }

  @OnEvent('doctor.deleted')
  async handleDoctorDeleted(payload: { doctorId: string }) {
    this.logger.debug(`Removing doctor from index: ${payload.doctorId}`);
    await this.indexer.removeDoctorById(payload.doctorId);
  }
}
