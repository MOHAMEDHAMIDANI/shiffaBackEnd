import { Injectable, Logger } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import { PrescriptionEntity } from '../entity/prescription.entity';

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
  specialty: string;
}

@Injectable()
export class PrescriptionPdfService {
  private readonly logger = new Logger(PrescriptionPdfService.name);

  /**
   * Generates an Algerian-format prescription PDF (Ordonnance)
   * matching the standard cabinet médical layout.
   *
   * @param isPsychotropic If true, uses "ORDONNANCE DE MÉDICAMENTS PSYCHOTROPES" title
   */
  async generatePdf(
    prescription: PrescriptionEntity,
    clinicInfo: ClinicInfo,
    doctorInfo: DoctorInfo,
    isPsychotropic = false,
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: 'A4',
          margins: { top: 40, bottom: 40, left: 50, right: 50 },
        });

        const buffers: Uint8Array[] = [];
        doc.on('data', (chunk: Uint8Array) => buffers.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        this.drawHeader(doc, clinicInfo, doctorInfo);
        this.drawPatientInfo(doc, prescription);
        this.drawTitle(doc, isPsychotropic);
        const medCount = this.drawMedications(doc, prescription);
        this.drawFooter(doc, prescription, medCount);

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
  ): void {
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Clinic name (centered, bold)
    doc
      .fontSize(13)
      .font('Helvetica-Bold')
      .text(clinicInfo.name.toUpperCase(), doc.page.margins.left, 45, {
        width: pageWidth,
        align: 'center',
      });

    if (clinicInfo.specialty) {
      doc
        .fontSize(10)
        .font('Helvetica')
        .text(clinicInfo.specialty.toUpperCase(), {
          width: pageWidth,
          align: 'center',
        });
    }

    if (clinicInfo.address) {
      doc.fontSize(9).text(clinicInfo.address, {
        width: pageWidth,
        align: 'center',
      });
    }

    if (clinicInfo.phone) {
      doc.fontSize(9).text(`Tél: ${clinicInfo.phone}`, {
        width: pageWidth,
        align: 'center',
      });
    }

    // Separator line
    doc.moveDown(0.5);
    const lineY = doc.y;
    doc
      .strokeColor('#0077B6')
      .lineWidth(1.5)
      .moveTo(doc.page.margins.left, lineY)
      .lineTo(doc.page.margins.left + pageWidth, lineY)
      .stroke();

    // Doctor info
    doc.moveDown(0.6);
    doc
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(`Docteur: ${doctorInfo.fullName}`, doc.page.margins.left);
    doc
      .fontSize(9)
      .font('Helvetica')
      .text(`Spécialité: ${doctorInfo.specialty}`);

    doc.moveDown(0.5);
  }

  // ─── Patient Info ───────────────────────────────────────────

  private drawPatientInfo(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
  ): void {
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const y = doc.y;

    const patientName = prescription.user
      ? `${prescription.user.lastName} ${prescription.user.firstName}`.toUpperCase()
      : '___________________________';

    doc
      .fontSize(10)
      .font('Helvetica-Bold')
      .text('Nom et prénom: ', doc.page.margins.left, y, { continued: true })
      .font('Helvetica')
      .text(patientName);

    // Date (right side)
    const prescDate = prescription.prescriptionDate
      ? this.formatDateFr(new Date(prescription.prescriptionDate))
      : this.formatDateFr(new Date());

    doc
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(`Le: ${prescDate}`, doc.page.margins.left, y, {
        width: pageWidth,
        align: 'right',
      });

    // Separator
    doc.moveDown(0.5);
    const lineY = doc.y;
    doc
      .strokeColor('#cccccc')
      .lineWidth(0.5)
      .moveTo(doc.page.margins.left, lineY)
      .lineTo(doc.page.margins.left + pageWidth, lineY)
      .stroke();
  }

  // ─── Title ──────────────────────────────────────────────────

  private drawTitle(doc: PDFKit.PDFDocument, isPsychotropic: boolean): void {
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;

    doc.moveDown(1);

    const title = isPsychotropic
      ? 'ORDONNANCE DE MÉDICAMENTS PSYCHOTROPES'
      : 'ORDONNANCE';

    doc
      .fontSize(isPsychotropic ? 13 : 16)
      .font('Helvetica-Bold')
      .text(title, doc.page.margins.left, doc.y, {
        width: pageWidth,
        align: 'center',
      });

    doc.moveDown(1);
  }

  // ─── Medications ────────────────────────────────────────────

  /**
   * Draws numbered medication list with QSP/Qté calculation.
   * Returns the total medication count for the footer line.
   */
  private drawMedications(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
  ): number {
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const items = prescription.items || [];
    const leftMargin = doc.page.margins.left;
    const qtyColumnX = doc.page.margins.left + pageWidth - 140;

    const sortedItems = [...items].sort(
      (a, b) => a.sequenceNumber - b.sequenceNumber,
    );

    sortedItems.forEach((item, index) => {
      const itemY = doc.y;

      // Medication number + name (bold)
      const medLabel = this.formatMedicationLabel(item);
      doc
        .fontSize(11)
        .font('Helvetica-Bold')
        .text(`${index + 1}. `, leftMargin, itemY, { continued: true })
        .text(medLabel);

      // Posology / dosage line
      const posology = this.buildPosology(item);
      if (posology) {
        doc
          .fontSize(10)
          .font('Helvetica')
          .text(`    ${posology}`, leftMargin + 15);
      }

      // Quantity (right-aligned)
      const qtyText = this.formatQuantity(item);
      doc.fontSize(10).font('Helvetica-Bold').text(qtyText, qtyColumnX, itemY, {
        width: 140,
        align: 'right',
      });

      doc.moveDown(0.8);
    });

    return sortedItems.length;
  }

  // ─── Footer ─────────────────────────────────────────────────

  private drawFooter(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
    medicationCount: number,
  ): void {
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Position footer at a sensible location
    const bottomY = doc.page.height - doc.page.margins.bottom - 200;
    const currentY = Math.max(doc.y + 30, bottomY);

    // ── Total line count (prevents manual additions) ──
    const countText = this.numberToFrenchWord(medicationCount);
    doc
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(
        `Arrêté la présente ordonnance à ${countText} médicament${medicationCount > 1 ? 's' : ''}.`,
        doc.page.margins.left,
        currentY,
      );

    // ── Renewal info ──
    doc.moveDown(0.5);
    doc.fontSize(9).font('Helvetica');
    if (prescription.isRenewable && prescription.numberOfRenewals > 0) {
      doc.text(
        `Renouvelable: ${prescription.numberOfRenewals} fois | Validité: ${prescription.validityPeriodDays} jours`,
      );
    } else {
      doc.text('Non renouvelable');
    }

    if ((prescription as any).isALD) {
      doc
        .font('Helvetica-Bold')
        .text('ALD (Affection de Longue Durée)', { underline: true });
    }

    // ── Notes ──
    if (prescription.notes) {
      doc.moveDown(0.3);
      doc
        .fontSize(9)
        .font('Helvetica-Oblique')
        .text(
          `Observations: ${prescription.notes}`,
          doc.page.margins.left,
          doc.y,
          { width: pageWidth * 0.55 },
        );
    }

    // ── Griffe Box: 10cm × 5cm at bottom right ──
    // 10cm ≈ 283pt, 5cm ≈ 142pt
    const griffeW = 283;
    const griffeH = 142;
    const griffeX = doc.page.margins.left + pageWidth - griffeW;
    const griffeY = doc.page.height - doc.page.margins.bottom - griffeH - 30;

    doc
      .strokeColor('#999999')
      .lineWidth(0.5)
      .rect(griffeX, griffeY, griffeW, griffeH)
      .stroke();

    doc
      .fontSize(9)
      .font('Helvetica')
      .fillColor('#999999')
      .text(
        'Cachet et Signature du Médecin',
        griffeX,
        griffeY + griffeH / 2 - 5,
        {
          width: griffeW,
          align: 'center',
        },
      )
      .fillColor('#000000');

    // ── Prescription number (bottom left) ──
    doc
      .fontSize(8)
      .font('Helvetica')
      .fillColor('#666666')
      .text(
        `N° ${prescription.prescriptionNumber}`,
        doc.page.margins.left,
        griffeY + griffeH - 15,
      )
      .fillColor('#000000');

    // ── Bottom line ──
    const finalLineY = griffeY + griffeH + 15;
    doc
      .strokeColor('#0077B6')
      .lineWidth(1)
      .moveTo(doc.page.margins.left, finalLineY)
      .lineTo(doc.page.margins.left + pageWidth, finalLineY)
      .stroke();
  }

  // ─── Helpers ────────────────────────────────────────────────

  private formatMedicationLabel(item: any): string {
    const parts = [item.medicationName?.toUpperCase()];
    if (item.dosage) parts[0] += ` ${item.dosage}`;
    return parts.join(' ');
  }

  /**
   * Builds the posology line using French clinical terminology.
   *
   * Format: "X prises par jour pendant Y jours (QSP Z unités)"
   */
  private buildPosology(item: any): string {
    const parts: string[] = [];

    if (item.frequency) {
      parts.push(item.frequency);
    }

    if (item.instructions) parts.push(item.instructions);

    if (item.route && item.route.toLowerCase() !== 'orale') {
      parts.push(`(${item.route})`);
    }

    return parts.join(' - ');
  }

  /**
   * QSP/Qté Calculation:
   * - For durations > 30 days: "Qté: QSP XX MOIS"
   * - Otherwise: "Qté: XX UNITÉ"
   * - If item has explicit qsp field, use that directly
   */
  private formatQuantity(item: any): string {
    // Explicit QSP from the item
    if (item.qsp) {
      return `Qté: ${item.qsp}`;
    }

    // Calculate QSP for long durations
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

  /**
   * Converts a number (1-20) to a French word for the footer line.
   * e.g. 3 → "03 (trois)"
   */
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
