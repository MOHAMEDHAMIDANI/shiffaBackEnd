import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AncillaryOrderEntity } from './entity/ancillary_order.entity';
import { RadiologyOrderDetailEntity } from './entity/radiology_order_detail.entity';
import {
  ancillary_order_status,
  ancillary_order_type,
} from 'src/common/enum/all.enum';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class DicomWorklistService {
  private readonly logger = new Logger(DicomWorklistService.name);

  constructor(
    @InjectRepository(AncillaryOrderEntity)
    private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(RadiologyOrderDetailEntity)
    private readonly radiologyDetailRepo: Repository<RadiologyOrderDetailEntity>,
  ) {}

  /**
   * Generates a DICOM MWL (Modality Worklist) JSON payload for a specific facility service.
   * This endpoint is meant to be polled by a DICOM Gateway (like Orthanc or dcm4chee)
   * which converts this JSON into standard DICOM C-FIND responses for MRI/CT machines.
   */
  async getWorklistForFacility(
    serviceUnitId: string,
    dateString?: string,
  ): Promise<any[]> {
    const qb = this.orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.patient', 'patient')
      .leftJoinAndSelect('order.requester', 'requester')
      .where('order.service_unit_id = :serviceUnitId', { serviceUnitId })
      .andWhere('order.status = :status', {
        status: ancillary_order_status.SUBMITTED,
      })
      .andWhere('order.type = :type', { type: ancillary_order_type.RADIOLOGY });

    if (dateString) {
      // Very basic date filter for YYYY-MM-DD
      qb.andWhere('DATE(order.created_at) = :dateString', { dateString });
    }

    const orders = await qb.getMany();

    const mwlResponses = [];

    for (const order of orders) {
      const detail = await this.radiologyDetailRepo.findOne({
        where: { orderId: order.id },
      });
      if (!detail) continue;

      // Map to standard DICOM JSON format (Orthanc rest-api format)
      // Reference: DICOM PS3.3 C.4.12

      // We generate a deterministic Study Instance UID for the machine to use
      const generatedStudyUid = this.generateDicomUid(order.id);

      const mwlItem = {
        // Patient Module
        '0010,0010': {
          Name: 'PatientName',
          Value: this.formatDicomName(
            order.patient.firstName,
            order.patient.lastName,
          ),
        },
        '0010,0020': {
          Name: 'PatientID',
          Value: order.patient.id.substring(0, 15),
        }, // Usually hospital MRN, using UUID prefix
        '0010,0030': {
          Name: 'PatientBirthDate',
          Value: this.formatDicomDate(order.patient.dateOfBirth),
        },
        '0010,0040': {
          Name: 'PatientSex',
          Value: this.formatDicomSex(order.patient.gender),
        },

        // Patient Medical Module
        '0010,2000': {
          Name: 'MedicalAlerts',
          Value: detail.contrastAllergiesChecked
            ? 'Check Contrast Allergies'
            : '',
        },

        // General Study Module
        '0020,000D': { Name: 'StudyInstanceUID', Value: generatedStudyUid },
        '0008,0050': { Name: 'AccessionNumber', Value: order.accessionNumber },
        '0008,1030': {
          Name: 'StudyDescription',
          Value: `${detail.bodyRegion} ${detail.modality}`,
        },

        // Scheduled Procedure Step Sequence (0040,0100)
        '0040,0100': {
          Name: 'ScheduledProcedureStepSequence',
          Value: [
            {
              '0040,0001': { Name: 'ScheduledStationAETitle', Value: 'ANY' },
              '0040,0002': {
                Name: 'ScheduledProcedureStepStartDate',
                Value: this.formatDicomDate(order.createdAt),
              },
              '0040,0003': {
                Name: 'ScheduledProcedureStepStartTime',
                Value: this.formatDicomTime(order.createdAt),
              },
              '0008,0060': { Name: 'Modality', Value: detail.modality },
              '0040,0006': {
                Name: 'ScheduledPerformingPhysicianName',
                Value: '',
              },
              '0040,0007': {
                Name: 'ScheduledProcedureStepDescription',
                Value: detail.clinicalHistorySummary || 'No history provided',
              },
              '0040,0009': {
                Name: 'ScheduledProcedureStepID',
                Value: order.id.substring(0, 8),
              },
            },
          ],
        },

        // Requested Procedure Module
        '0032,1060': {
          Name: 'RequestedProcedureDescription',
          Value: `${detail.bodyRegion} ${detail.modality}`,
        },
        '0040,1001': {
          Name: 'RequestedProcedureID',
          Value: order.accessionNumber,
        },

        // Imaging Service Request Module
        '0008,0090': {
          Name: 'ReferringPhysicianName',
          Value: this.formatDicomName(
            order.requester.firstName,
            order.requester.lastName,
          ),
        },
      };

      mwlResponses.push(mwlItem);
    }

    return mwlResponses;
  }

  // --- DICOM Format Helpers ---

  private formatDicomName(first: string, last: string): string {
    return `${last || ''}^${first || ''}`;
  }

  private formatDicomDate(date: Date | string): string {
    if (!date) return '';
    const d = new Date(date);
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  private formatDicomTime(date: Date | string): string {
    if (!date) return '';
    const d = new Date(date);
    return `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  }

  private formatDicomSex(gender: string): string {
    if (!gender) return 'O';
    const g = gender.toUpperCase();
    if (g === 'MALE' || g === 'M') return 'M';
    if (g === 'FEMALE' || g === 'F') return 'F';
    return 'O';
  }

  /**
   * Generates a standard DICOM UID based on a UUID root.
   * Shiffa DICOM Root: 2.25.(UUID as integer)
   */
  private generateDicomUid(uuidString: string): string {
    // A simplified conversion from UUID to DICOM UID format
    // Real implementation would convert UUID to a large integer and prepend 2.25.
    const hex = uuidString.replace(/-/g, '');
    const result = BigInt(`0x${hex}`).toString();
    return `2.25.${result}`;
  }
}
