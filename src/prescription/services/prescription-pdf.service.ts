import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { PrescriptionEntity } from '../entity/prescription.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { format } from 'date-fns';

export interface ClinicInfo {
  name: string;
  nameAr?: string;
  specialty?: string;
  specialtyAr?: string;
  address?: string;
  phone?: string;
  logoImageUrl?: string;
}

export interface DoctorInfo {
  fullName: string;
  fullNameAr?: string;
  specialty: string;
  specialtyAr?: string;
  cnomNumber?: string;
  address?: string;
  phone?: string;
}

@Injectable()
export class PrescriptionPdfService {
  private readonly logger = new Logger(PrescriptionPdfService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(DoctorEntity)
    private readonly doctorRepository: Repository<DoctorEntity>,
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>,
  ) {}

  private readonly ACCENT = '#0F6E56';
  private readonly TEXT_DARK = '#111827';
  private readonly TEXT_MUTED = '#6B7280';
  private readonly LIGHT_BG = '#F3F4F6';

  private sanitizeForPdf(text: string): string {
    if (!text) return '';
    return text.replace(/[^\x00-\x7F\u00C0-\u024F]/g, '?');
  }

  // A5 format: 148 x 210 mm
  private readonly PAGE_WIDTH = 419.53;
  private readonly PAGE_HEIGHT = 595.28;
  private readonly MARGIN = 40;

  async generatePdf(
    prescription: PrescriptionEntity,
    clinicInfo: ClinicInfo,
    doctorInfo: DoctorInfo,
    isPsychotropic = false,
  ): Promise<Buffer> {
    return new Promise(async (resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: [this.PAGE_WIDTH, this.PAGE_HEIGHT],
          margins: {
            top: this.MARGIN,
            bottom: this.MARGIN,
            left: this.MARGIN,
            right: this.MARGIN,
          },
          bufferPages: true,
        });

        const buffers: Uint8Array[] = [];
        doc.on('data', (chunk: Uint8Array) => buffers.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const contentWidth = this.PAGE_WIDTH - this.MARGIN * 2;

        const patientUser = prescription.user;
        const patient = prescription.userId
          ? await this.patientRepository.findOne({
              where: { userId: prescription.userId },
            })
          : null;

        const ticket = prescription.queueTicket;
        const appointment = prescription.appointment;

        let age: number | null = null;
        if (patient?.dateOfBirth) {
          const { years } = this.calculateAge(new Date(patient.dateOfBirth));
          age = years;
        } else if (ticket?.patientBirthDate) {
          const { years } = this.calculateAge(
            new Date(ticket.patientBirthDate),
          );
          age = years;
        }

        let patientName = '_________________';

        if (ticket?.patientName) {
          patientName = this.sanitizeForPdf(
            ticket.patientName.trim().toUpperCase(),
          );
        } else if (appointment?.guestName) {
          patientName = this.sanitizeForPdf(
            appointment.guestName.trim().toUpperCase(),
          );
        } else if (patient && (patient.lastName || patient.firstName)) {
          patientName = this.sanitizeForPdf(
            `${patient.lastName || ''} ${patient.firstName || ''}`
              .trim()
              .toUpperCase(),
          );
        } else if (patientUser && patientUser.id !== prescription.doctorId) {
          patientName = this.sanitizeForPdf(
            `${patientUser.lastName || ''} ${patientUser.firstName || ''}`
              .trim()
              .toUpperCase(),
          );
        }

        await this.drawHeader(doc, clinicInfo, contentWidth);
        this.drawDoctorBar(doc, doctorInfo, contentWidth, prescription);
        this.drawPatientRow(
          doc,
          patientName,
          prescription,
          patient,
          age,
          contentWidth,
        );

        if (prescription.diagnosis) {
          this.drawDiagnosis(doc, prescription.diagnosis, contentWidth);
        }

        this.drawMedications(doc, prescription, contentWidth);

        if (prescription.notes) {
          this.drawNotes(doc, prescription.notes, contentWidth);
        }

        this.drawSignatureBlock(
          doc,
          clinicInfo,
          doctorInfo,
          contentWidth,
          prescription,
        );
        this.drawFooter(doc, prescription, contentWidth);

        doc.end();
      } catch (error) {
        this.logger.error(`PDF generation failed: ${error.message}`);
        reject(error);
      }
    });
  }

  private async drawHeader(
    doc: PDFKit.PDFDocument,
    clinicInfo: ClinicInfo,
    contentWidth: number,
  ) {
    const startY = doc.y;
    const left = this.MARGIN;
    const rightMost = this.MARGIN + contentWidth;

    let logoDrawn = false;
    const logoSize = 40;
    if (clinicInfo.logoImageUrl) {
      try {
        const res = await fetch(clinicInfo.logoImageUrl);
        if (res.ok) {
          const buffer = Buffer.from(await res.arrayBuffer());
          doc.image(buffer, rightMost - logoSize, startY, {
            width: logoSize,
            height: logoSize,
            fit: [logoSize, logoSize],
            align: 'center',
            valign: 'center',
          });
          logoDrawn = true;
        }
      } catch (e) {
        this.logger.warn('Failed to fetch clinic logo ' + e.message);
      }
    }

    // Medical Rx symbol (℞) as fallback if no logo
    if (!logoDrawn) {
      doc
        .fillColor(this.ACCENT)
        .fontSize(24)
        .font('Helvetica-Bold')
        .text('℞', rightMost - logoSize, startY, {
          width: logoSize,
          align: 'center',
        });
    }

    doc
      .fillColor(this.TEXT_DARK)
      .fontSize(14)
      .font('Helvetica-Bold')
      .text(
        this.sanitizeForPdf(clinicInfo.name || 'CABINET MÉDICAL'),
        left,
        startY,
      );

    doc.moveDown(0.2);
    doc.fillColor(this.TEXT_MUTED).fontSize(9).font('Helvetica');
    if (clinicInfo.address) doc.text(this.sanitizeForPdf(clinicInfo.address));
    if (clinicInfo.phone)
      doc.text(`Tél: ${this.sanitizeForPdf(clinicInfo.phone)}`);

    doc.y = Math.max(doc.y, startY + logoSize) + 15;
  }

  private drawDoctorBar(
    doc: PDFKit.PDFDocument,
    doctorInfo: DoctorInfo,
    contentWidth: number,
    prescription: PrescriptionEntity,
  ) {
    const startY = doc.y;
    const barHeight = 24;
    doc.rect(this.MARGIN, startY, contentWidth, barHeight).fill(this.LIGHT_BG);

    doc.fillColor(this.TEXT_DARK).fontSize(8).font('Helvetica');

    const colWidth = contentWidth / 4;

    // Only show No. Ordre if present and non-empty
    let ordreNumber = prescription.doctor?.ordreNumber;
    let ordreText =
      ordreNumber && ordreNumber.trim() ? `No. Ordre: ${ordreNumber}` : '';

    const parts = [
      { text: `Dr. ${doctorInfo.fullName}`, font: 'Helvetica-Bold' },
      { text: doctorInfo.specialty || 'Médecin', font: 'Helvetica' },
      { text: ordreText, font: 'Helvetica' },
      { text: doctorInfo.phone || '', font: 'Helvetica' },
    ];

    let col = 0;
    parts.forEach((part, index) => {
      if (part.text) {
        doc
          .font(part.font)
          .text(
            this.sanitizeForPdf(part.text),
            this.MARGIN + colWidth * col + 2,
            startY + 7,
            { width: colWidth - 4, align: 'center', lineBreak: false },
          );
        if (col < parts.length - 1) {
          doc
            .moveTo(this.MARGIN + colWidth * (col + 1), startY + 4)
            .lineTo(this.MARGIN + colWidth * (col + 1), startY + barHeight - 4)
            .lineWidth(0.5)
            .stroke('#D1D5DB');
        }
        col++;
      }
    });

    doc.y = startY + barHeight + 15;
  }

  private drawPatientRow(
    doc: PDFKit.PDFDocument,
    patientName: string,
    prescription: PrescriptionEntity,
    patient: PatientEntity | null,
    age: number | null,
    contentWidth: number,
  ) {
    // Format: Patient: [full name] · [age] ans
    const patientDisplay =
      age !== null ? `${patientName} · ${age} ans` : patientName;

    doc.fillColor(this.TEXT_DARK).fontSize(10).font('Helvetica');
    doc.text(`Patient: `, this.MARGIN, doc.y, { continued: true });
    doc.font('Helvetica-Bold').text(this.sanitizeForPdf(patientDisplay));

    doc.y = doc.y + 10;
  }

  private drawSectionHeader(
    doc: PDFKit.PDFDocument,
    title: string,
    contentWidth: number,
  ) {
    doc
      .fillColor(this.ACCENT)
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(title.toUpperCase(), this.MARGIN, doc.y);
    doc.moveDown(0.2);
    doc
      .moveTo(this.MARGIN, doc.y)
      .lineTo(this.MARGIN + contentWidth, doc.y)
      .lineWidth(0.5)
      .stroke(this.ACCENT);
    doc.moveDown(0.5);
  }

  private drawDiagnosis(
    doc: PDFKit.PDFDocument,
    diagnosis: string,
    contentWidth: number,
  ) {
    this.drawSectionHeader(doc, 'DIAGNOSTIC', contentWidth);
    doc
      .fillColor(this.TEXT_DARK)
      .fontSize(9)
      .font('Helvetica-Oblique')
      .text(this.sanitizeForPdf(diagnosis), this.MARGIN, doc.y, {
        width: contentWidth,
      });
    doc.moveDown(1.5);
  }

  private drawNotes(
    doc: PDFKit.PDFDocument,
    notes: string,
    contentWidth: number,
  ) {
    doc.moveDown(0.5);
    this.drawSectionHeader(doc, 'NOTES & OBSERVATIONS', contentWidth);
    doc
      .fillColor(this.TEXT_DARK)
      .fontSize(9)
      .font('Helvetica')
      .text(this.sanitizeForPdf(notes), this.MARGIN, doc.y, {
        width: contentWidth,
      });
    doc.moveDown(1);
  }

  private drawMedications(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
    contentWidth: number,
  ) {
    this.drawSectionHeader(doc, 'MÉDICAMENTS', contentWidth);

    const items = prescription.items || [];
    const sortedItems = [...items].sort(
      (a, b) => (a.sequenceNumber || 0) - (b.sequenceNumber || 0),
    );

    sortedItems.forEach((item, idx) => {
      const currentY = doc.y;

      doc
        .circle(this.MARGIN + 6, currentY + 6, 6)
        .lineWidth(1)
        .stroke(this.ACCENT);
      doc
        .fillColor(this.ACCENT)
        .fontSize(8)
        .font('Helvetica-Bold')
        .text((idx + 1).toString(), this.MARGIN, currentY + 3, {
          width: 12,
          align: 'center',
        });

      // Medication name: DCI bold, brand in parentheses
      const dciStr = item.dci ? item.dci.toUpperCase() : 'MÉDICAMENT';
      const brandStr = item.medicationName
        ? `(${item.medicationName.toUpperCase()})`
        : '';
      const dosageStr = item.dosage || '';
      const formStr = item.dosageForm || '';

      doc.fillColor(this.TEXT_DARK).fontSize(10).font('Helvetica-Bold');
      doc.text(this.sanitizeForPdf(dciStr), this.MARGIN + 20, currentY, {
        continued: true,
      });
      doc
        .font('Helvetica')
        .text(this.sanitizeForPdf(` ${brandStr}`), { continued: true });
      doc.fontSize(9).text(this.sanitizeForPdf(` ${dosageStr} ${formStr}`));

      const detailsY = doc.y;
      const details = this.sanitizeForPdf(this.buildDetailsLine(item));
      doc.moveDown(0.2);
      doc
        .fillColor(this.TEXT_MUTED)
        .fontSize(8)
        .font('Helvetica')
        .text(details, this.MARGIN + 20, doc.y, { width: contentWidth - 110 });

      doc.y = Math.max(doc.y, detailsY + 15) + 10;

      if (idx < sortedItems.length - 1) {
        doc
          .moveTo(this.MARGIN + 20, doc.y)
          .lineTo(this.MARGIN + contentWidth, doc.y)
          .lineWidth(0.5)
          .dash(2, { space: 2 })
          .stroke('#E5E7EB')
          .undash();
        doc.moveDown(0.5);
      }
    });

    doc.moveDown(1);
  }

  private drawSignatureBlock(
    doc: PDFKit.PDFDocument,
    clinicInfo: ClinicInfo,
    doctorInfo: DoctorInfo,
    contentWidth: number,
    prescription: PrescriptionEntity,
  ) {
    if (doc.y > this.PAGE_HEIGHT - this.MARGIN - 150) {
      doc.addPage();
    } else {
      doc.y = Math.max(doc.y, this.PAGE_HEIGHT - this.MARGIN - 150);
    }

    const startY = doc.y;
    const boxWidth = 110;
    const boxHeight = 80;

    // Stamp Zone: Two solid thin rectangles
    doc.lineWidth(0.5).strokeColor('#9CA3AF');
    // Cachet médecin
    doc.rect(this.MARGIN, startY + 30, boxWidth, boxHeight).stroke();
    doc
      .fillColor('#9CA3AF')
      .fontSize(7)
      .text('Cachet du médecin', this.MARGIN, startY + 35, {
        width: boxWidth,
        align: 'center',
      });

    // Cachet pharmacien
    doc
      .rect(
        this.MARGIN + contentWidth - boxWidth,
        startY + 30,
        boxWidth,
        boxHeight,
      )
      .stroke();
    doc
      .fillColor('#9CA3AF')
      .fontSize(7)
      .text(
        'Cachet du pharmacien',
        this.MARGIN + contentWidth - boxWidth,
        startY + 35,
        { width: boxWidth, align: 'center' },
      );

    // Fait à: Populate from branch commune if available
    let cityStr = '____________';
    const branch =
      prescription.queueTicket?.queueSession?.branch ||
      prescription.doctor?.primaryBranch;
    if (branch?.commune) {
      cityStr = branch.commune;
    } else if (clinicInfo.address) {
      // Fallback: try to guess city from address if it's there? No, just use address as before if needed.
      cityStr = clinicInfo.address;
    }

    doc
      .fillColor(this.TEXT_DARK)
      .fontSize(9)
      .font('Helvetica')
      .text(`Fait à: `, this.MARGIN, startY, { continued: true });
    doc.font('Helvetica-Bold').text(this.sanitizeForPdf(cityStr));
    doc
      .moveTo(this.MARGIN, startY + 12)
      .lineTo(this.MARGIN + 120, startY + 12)
      .lineWidth(0.5)
      .stroke(this.TEXT_DARK);

    // Le Médecin: [name] on same line
    const doctorNameStr = doctorInfo.fullName
      ? `Dr. ${doctorInfo.fullName}`
      : '____________';
    const ordreNum = prescription.doctor?.ordreNumber || '--';

    doc
      .font('Helvetica')
      .text(`Le Médecin: `, this.MARGIN + contentWidth - 150, startY, {
        continued: true,
      });
    doc.font('Helvetica-Bold').text(this.sanitizeForPdf(doctorNameStr));
  }

  private drawFooter(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
    contentWidth: number,
  ) {
    const bottomY = this.PAGE_HEIGHT - this.MARGIN;

    doc
      .fillColor(this.TEXT_MUTED)
      .fontSize(7)
      .font('Helvetica-Oblique')
      .text(
        'Note : Shiffa fournit un catalogue basé sur la Nomenclature Nationale. La conformité aux réglementations ALD et le remboursement CNAS/CASNOS relèvent de la seule responsabilité du médecin prescripteur.',
        this.MARGIN,
        bottomY - 30,
        { width: contentWidth, align: 'center' },
      );

    const statusText = prescription.status
      ? prescription.status.toUpperCase()
      : 'NOUVELLE';

    // Only show prescription number, not No. Ordre
    doc
      .fillColor(this.TEXT_MUTED)
      .fontSize(8)
      .font('Courier')
      .text(
        prescription.prescriptionNumber || 'RX-000000',
        this.MARGIN,
        bottomY - 10,
      );

    const now = format(new Date(), 'dd/MM/yyyy HH:mm');
    doc
      .font('Helvetica')
      .text(`Impression: ${now}`, this.MARGIN, bottomY - 10, {
        width: contentWidth,
        align: 'center',
      });

    doc.font('Helvetica-Bold');
    const badgeW = doc.widthOfString(` ${statusText} `) + 10;
    const rightMost = this.MARGIN + contentWidth;
    doc.lineWidth(1).strokeColor(this.ACCENT);
    doc.rect(rightMost - badgeW, bottomY - 12, badgeW, 12).stroke();
    doc
      .fillColor(this.ACCENT)
      .text(statusText, rightMost - badgeW, bottomY - 10, {
        width: badgeW,
        align: 'center',
      });
  }

  private formatMedicationLabel(item: any): string {
    const brand = item.medicationName?.toUpperCase() || '';
    const dci = item.dci ? `(${item.dci})` : '';
    const form = item.dosageForm || '';
    const dosage = item.dosage || '';
    return [brand, dci, form, dosage].filter(Boolean).join(' ').trim();
  }

  private buildDetailsLine(item: any): string {
    const parts: string[] = [];

    const clean = (val: any) => {
      if (val == null) return '-';
      const s = String(val).trim();
      return s === '' ? '-' : s;
    };

    // Qté render fix: no duplicates, use quantityUnit
    parts.push(`Qté: ${this.formatQuantity(item)}`);
    parts.push(`Fréquence: ${clean(item.frequency)}`);

    const duration = clean(item.durationDays);
    parts.push(`Durée: ${duration !== '-' ? duration + 'j' : '-'}`);

    parts.push(`Inst: ${clean(item.instructions)}`);
    return parts.join(' | ');
  }

  private formatQuantity(item: any): string {
    if (item.quantity == null) return '-';
    // Unit enum usage
    const unit = item.quantityUnit || item.unit || 'boite';
    return `${Math.floor(item.quantity)} ${unit}`;
  }

  private formatDateFr(date: Date): string {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  }

  private calculateAge(dob: Date): { years: number; months: number } {
    const now = new Date();
    let years = now.getFullYear() - dob.getFullYear();
    let months = now.getMonth() - dob.getMonth();
    if (months < 0 || (months === 0 && now.getDate() < dob.getDate())) {
      years--;
      months += 12;
    }
    return { years, months };
  }
}
