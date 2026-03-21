import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { PrescriptionEntity } from '../entity/prescription.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';

interface ClinicInfo {
  name: string;
  nameAr?: string;
  specialty?: string;
  specialtyAr?: string;
  address?: string;
  phone?: string;
  logoPath?: string;
}

interface DoctorInfo {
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

  private readonly BLUE = '#1a56db';

  /**
   * Strip non-Latin characters that PDFKit Helvetica cannot render.
   */
  private sanitizeForPdf(text: string): string {
    return text.replace(/[^\x00-\x7F\u00C0-\u024F]/g, '?');
  }
  // A5 dimensions: 148mm × 210mm ≈ 419.53pt × 595.28pt
  private readonly PAGE_WIDTH = 419.53;
  private readonly PAGE_HEIGHT = 595.28;
  private readonly MARGIN = 42.5; // ~1.5cm

  /**
   * Generates an Algerian-format prescription PDF (Ordonnance)
   * A5 format — bilingual header, QR code, numbered medications,
   * blank signature/stamp area.
   */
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
        });

        const buffers: Uint8Array[] = [];
        doc.on('data', (chunk: Uint8Array) => buffers.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const contentWidth = this.PAGE_WIDTH - this.MARGIN * 2;

        // ── Load patient user, doctor, and patient record explicitly ──
        const patientUser = prescription.userId
          ? await this.userRepository.findOne({
              where: { id: prescription.userId },
            })
          : null;

        const doctor = prescription.doctorId
          ? await this.doctorRepository.findOne({
              where: { id: prescription.doctorId },
              relations: ['user'],
            })
          : null;

        const patient = prescription.userId
          ? await this.patientRepository.findOne({
              where: { userId: prescription.userId },
            })
          : null;

        const age = patient?.dateOfBirth
          ? Math.floor(
              (Date.now() - new Date(patient.dateOfBirth).getTime()) /
                (365.25 * 24 * 60 * 60 * 1000),
            )
          : null;

        this.drawHeader(doc, clinicInfo, doctorInfo, contentWidth);

        this.drawPatientBar(
          doc,
          contentWidth,
          patientUser,
          prescription.prescriptionDate,
          age,
        );
        this.drawTitle(doc, isPsychotropic, contentWidth);
        const medCount = this.drawMedications(doc, prescription, contentWidth);
        this.drawDiagnosis(doc, prescription, contentWidth);
        this.drawFooter(doc, prescription, medCount, contentWidth);

        doc.end();
      } catch (error) {
        this.logger.error(`PDF generation failed: ${error.message}`);
        reject(error);
      }
    });
  }

  // ─── Header ─────────────────────────────────────────────────

  private drawHeader(
    doc: PDFKit.PDFDocument,
    clinicInfo: ClinicInfo,
    doctorInfo: DoctorInfo,
    contentWidth: number,
  ): void {
    const left = this.MARGIN;
    const startY = this.MARGIN;

    // ── Clinic name — centered, bold ──
    doc
      .fontSize(12)
      .font('Helvetica-Bold')
      .fillColor('#000000')
      .text(
        this.sanitizeForPdf(
          (clinicInfo.name || 'CABINET MÉDICAL').toUpperCase(),
        ),
        left,
        startY,
        { width: contentWidth, align: 'center' },
      );

    doc.moveDown(0.3);
    const threeColY = doc.y;

    const colWidth = (contentWidth - 40) / 2; // recalc for two columns + center cross

    // ── Left column: French doctor info ──
    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .text('DOCTEUR', left, threeColY, { width: colWidth });
    doc
      .fontSize(8)
      .font('Helvetica')
      .text(this.sanitizeForPdf(doctorInfo.fullName), left, doc.y, {
        width: colWidth,
      });
    if (doctorInfo.specialty) {
      doc.text(this.sanitizeForPdf(doctorInfo.specialty), { width: colWidth });
    }
    if (doctorInfo.cnomNumber) {
      doc.text(`N° d'ordre: ${doctorInfo.cnomNumber}`, { width: colWidth });
    }
    if (doctorInfo.address || clinicInfo.address) {
      doc.text(
        `Adresse: ${this.sanitizeForPdf(doctorInfo.address || clinicInfo.address || '')}`,
        {
          width: colWidth,
        },
      );
    }
    if (doctorInfo.phone || clinicInfo.phone) {
      doc.text(`Mob: ${doctorInfo.phone || clinicInfo.phone}`, {
        width: colWidth,
      });
    }

    // ── Center: Medical cross drawn with PDFKit primitives ──
    const centerX = left + colWidth;
    const crossCenterX = centerX + 20; // center of the 40pt gap
    const crossCenterY = threeColY + 15;
    const crossSize = 20;
    const crossThickness = 6;
    doc.save();
    doc.fillColor(this.BLUE);
    // Vertical bar
    doc
      .rect(
        crossCenterX - crossThickness / 2,
        crossCenterY - crossSize / 2,
        crossThickness,
        crossSize,
      )
      .fill();
    // Horizontal bar
    doc
      .rect(
        crossCenterX - crossSize / 2,
        crossCenterY - crossThickness / 2,
        crossSize,
        crossThickness,
      )
      .fill();
    doc.restore();
    doc.fillColor('#000000');

    // ── Right column: Doctor info (French/Latin only) ──
    const rightX = left + colWidth + 40;
    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .text(this.sanitizeForPdf(doctorInfo.fullName), rightX, threeColY, {
        width: colWidth,
        align: 'right',
      });
    doc.fontSize(8).font('Helvetica');
    if (doctorInfo.specialty) {
      doc.text(this.sanitizeForPdf(doctorInfo.specialty), {
        width: colWidth,
        align: 'right',
      });
    }
    if (doctorInfo.phone || clinicInfo.phone) {
      doc.text(doctorInfo.phone || clinicInfo.phone || '', {
        width: colWidth,
        align: 'right',
      });
    }

    // ── Blue horizontal rule ──
    const ruleY = Math.max(doc.y, threeColY + 55) + 5;
    doc
      .strokeColor(this.BLUE)
      .lineWidth(1.5)
      .moveTo(left, ruleY)
      .lineTo(left + contentWidth, ruleY)
      .stroke();

    doc.y = ruleY + 8;
  }

  // ─── Patient Bar ────────────────────────────────────────────

  private drawPatientBar(
    doc: PDFKit.PDFDocument,
    contentWidth: number,
    patientUser: UserEntity | null,
    prescriptionDate: Date | null,
    age: number | null,
  ): void {
    const left = this.MARGIN;
    const barY = doc.y;

    // ── Date + Age — right-aligned, full width ──
    const prescDate = prescriptionDate
      ? this.formatDateFr(new Date(prescriptionDate))
      : this.formatDateFr(new Date());

    doc
      .fontSize(9)
      .font('Helvetica')
      .fillColor('#000000')
      .text(`Le: ${prescDate}`, left, barY, {
        width: contentWidth,
        align: 'right',
      });

    doc.text(age !== null ? `Âge: ${age} ans` : 'Âge: N/A', {
      width: contentWidth,
      align: 'right',
    });

    // ── Patient full name — full-width row below ──
    doc.moveDown(0.3);
    const patientName = patientUser
      ? `${patientUser.lastName} ${patientUser.firstName}`.toUpperCase()
      : '___________________________';

    doc
      .fontSize(10)
      .font('Helvetica-Bold')
      .text('Nom et prénom: ', left, doc.y, { continued: true })
      .font('Helvetica')
      .text(this.sanitizeForPdf(patientName));

    // ── Thin horizontal rule ──
    doc.moveDown(0.3);
    const lineY = doc.y;
    doc
      .strokeColor('#cccccc')
      .lineWidth(0.5)
      .moveTo(left, lineY)
      .lineTo(left + contentWidth, lineY)
      .stroke();

    doc.y = lineY + 6;
  }

  // ─── Title ──────────────────────────────────────────────────

  private drawTitle(
    doc: PDFKit.PDFDocument,
    isPsychotropic: boolean,
    contentWidth: number,
  ): void {
    doc.moveDown(0.5);

    const title = isPsychotropic
      ? 'ORDONNANCE DE MÉDICAMENTS PSYCHOTROPES'
      : 'ORDONNANCE';

    doc
      .fontSize(isPsychotropic ? 11 : 14)
      .font('Helvetica-Bold')
      .fillColor(this.BLUE)
      .text(title, this.MARGIN, doc.y, {
        width: contentWidth,
        align: 'center',
      })
      .fillColor('#000000');

    doc.moveDown(0.8);
  }

  // ─── Medications ────────────────────────────────────────────

  private drawMedications(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
    contentWidth: number,
  ): number {
    const items = prescription.items || [];
    const left = this.MARGIN;

    const sortedItems = [...items].sort(
      (a, b) => (a.sequenceNumber || 0) - (b.sequenceNumber || 0),
    );

    sortedItems.forEach((item, index) => {
      // Line 1: number + drug name — bold, 11pt
      const medLabel = this.sanitizeForPdf(this.formatMedicationLabel(item));
      doc
        .fontSize(11)
        .font('Helvetica-Bold')
        .fillColor('#000000')
        .text(`${index + 1}.  ${medLabel}`, left, doc.y);

      // Line 2: dosage details — regular, 9pt
      const details = this.sanitizeForPdf(this.buildDetailsLine(item));
      if (details) {
        doc
          .fontSize(9)
          .font('Helvetica')
          .text(`     ${details}`, left + 10);
      }

      doc.moveDown(0.6);
    });

    return sortedItems.length;
  }

  // ─── Diagnosis ──────────────────────────────────────────────

  private drawDiagnosis(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
    contentWidth: number,
  ): void {
    if (!prescription.diagnosis) return;

    doc.moveDown(0.5);
    doc
      .fontSize(9)
      .font('Helvetica-Oblique')
      .fillColor('#000000')
      .text(
        `Diagnostic: ${this.sanitizeForPdf(prescription.diagnosis)}`,
        this.MARGIN,
        doc.y,
        {
          width: contentWidth * 0.7,
        },
      );
  }

  // ─── Footer ─────────────────────────────────────────────────

  private drawFooter(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
    medicationCount: number,
    contentWidth: number,
  ): void {
    const left = this.MARGIN;
    const pageBottom = this.PAGE_HEIGHT - this.MARGIN;

    // ── Medication count line ──
    const countY = Math.max(doc.y + 15, pageBottom - 160);
    const countText = this.numberToFrenchWord(medicationCount);
    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .fillColor('#000000')
      .text(
        `Arrêté la présente ordonnance à ${countText} médicament${medicationCount > 1 ? 's' : ''}.`,
        left,
        countY,
      );

    // ── Legal Disclaimer ──
    doc.moveDown(0.5);
    doc
      .fontSize(7)
      .font('Helvetica-Oblique')
      .fillColor('#666666')
      .text(
        'Note : Shiffa fournit un catalogue basé sur la Nomenclature Nationale. La conformité aux réglementations ALD et le remboursement CNAS/CASNOS relèvent de la seule responsabilité du médecin prescripteur.',
        left,
        doc.y,
        { width: contentWidth, align: 'left' },
      );
    doc.fillColor('#000000');

    // Renewal info
    doc.moveDown(0.3);
    doc.fontSize(8).font('Helvetica');
    if (prescription.isRenewable && prescription.numberOfRenewals > 0) {
      doc.text(
        `Renouvelable: ${prescription.numberOfRenewals} fois | Validité: ${prescription.validityPeriodDays} jours`,
      );
    }

    if (prescription.notes) {
      doc.moveDown(0.2);
      doc.font('Helvetica-Oblique').text(`Obs: ${prescription.notes}`, {
        width: contentWidth * 0.5,
      });
    }

    // ── "Le Médecin ," — right-aligned with blank space above for stamp ──
    const sigY = pageBottom - 80;
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#000000')
      .text('Le Médecin ,', left + contentWidth - 100, sigY, {
        width: 100,
        align: 'right',
      });

    // ── Serial number + Shiffa branding — bottom center ──
    doc
      .fontSize(7)
      .font('Helvetica')
      .fillColor('#999999')
      .text(
        `${prescription.prescriptionNumber} | Shiffa`,
        left,
        pageBottom - 15,
        { width: contentWidth, align: 'center' },
      )
      .fillColor('#000000');
  }

  // ─── Helpers ────────────────────────────────────────────────

  private formatMedicationLabel(item: any): string {
    const brand = item.medicationName?.toUpperCase() || '';
    const dci = item.dci ? `(${item.dci})` : '';
    const form = item.medicationForm || '';
    const dosage = item.dosage || '';

    const parts = [brand];
    if (dci) parts.push(dci);
    if (form) parts.push(form);
    if (dosage) parts.push(dosage);

    return parts.filter(Boolean).join(' ');
  }

  private buildDetailsLine(item: any): string {
    const parts: string[] = [];
    if (item.dosage) parts.push(`Dosage: ${item.dosage}`);
    if (item.frequency) parts.push(`Fréquence: ${item.frequency}`);
    if (item.durationDays) parts.push(`Durée: ${item.durationDays}j`);
    if (item.quantity) {
      const unit = item.unit || 'boîtes';
      parts.push(`Qté: ${item.quantity} ${unit}`);
    }
    if (item.instructions) parts.push(item.instructions);
    return parts.join(' — ');
  }

  private formatQuantity(item: any): string {
    if (item.qsp) return `Qté: ${item.qsp}`;
    if (item.durationDays && item.durationDays > 30) {
      const months = Math.ceil(item.durationDays / 30);
      return `Qté: QSP ${String(months).padStart(2, '0')} MOIS`;
    }
    const unit = item.unit || 'BOITES';
    return `Qté: ${String(item.quantity).padStart(2, '0')} ${unit.toUpperCase()}`;
  }

  private formatDateFr(date: Date): string {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  }

  private calculateAge(dob: Date): { years: number; months: number } {
    const now = new Date();
    let years = now.getFullYear() - dob.getFullYear();
    let months = now.getMonth() - dob.getMonth();
    if (months < 0 || (months === 0 && now.getDate() < dob.getDate())) {
      years--;
      months += 12;
    }
    if (now.getDate() < dob.getDate()) months--;
    if (months < 0) months = 0;
    return { years, months };
  }

  private numberToFrenchWord(n: number): string {
    const words = [
      '',
      'un',
      'deux',
      'trois',
      'quatre',
      'cinq',
      'six',
      'sept',
      'huit',
      'neuf',
      'dix',
      'onze',
      'douze',
      'treize',
      'quatorze',
      'quinze',
      'seize',
      'dix-sept',
      'dix-huit',
      'dix-neuf',
      'vingt',
    ];
    const numStr = String(n).padStart(2, '0');
    if (n >= 1 && n <= 20) {
      return `${numStr} (${words[n]})`;
    }
    return numStr;
  }
}
