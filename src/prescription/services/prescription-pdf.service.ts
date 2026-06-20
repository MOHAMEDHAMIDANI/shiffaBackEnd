import { Injectable, Logger, BadRequestException } from '@nestjs/common';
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

// ─── Layout constants ───────────────────────────────────────────────────────
const PAGE_W = 419.53; // A5 width  in points
const PAGE_H = 595.28; // A5 height in points
const MARGIN = 32; // Increased margin for more padding
const CONTENT_W = PAGE_W - MARGIN * 2;

// ─── Key helper: true only for non-empty, non-whitespace strings ────────────
// FIX 1 & 2: this replaces .filter(Boolean) which passes empty strings ""
const hasValue = (v: string | null | undefined): v is string =>
  typeof v === 'string' && v.trim().length > 0;

// ─── Colour palette ─────────────────────────────────────────────────────────
const C = {
  accent: '#0A6B52',
  accentLight: '#E6F4F0',
  accentMid: '#9FD9C9',
  textDark: '#0F1923',
  textMuted: '#6B7280',
  textLight: '#9CA3AF',
  divider: '#E5E7EB',
  stampBorder: '#CBD5E1',
};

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

  // ── Sanitise non-latin chars for PDFKit built-in fonts ──────────────────
  private san(text: string | null | undefined): string {
    if (!text) return '';
    return String(text).replace(/[^\x00-\x7F\u00C0-\u024F]/g, '?');
  }

  // ── Measure text height without moving the cursor ───────────────────────
  private textH(
    doc: PDFKit.PDFDocument,
    text: string,
    width: number,
    fontSize: number,
    font = 'Helvetica',
  ): number {
    doc.font(font).fontSize(fontSize);
    return doc.heightOfString(text, { width });
  }

  // ── Ensure vertical space; add page if needed ───────────────────────────
  private ensureSpace(doc: PDFKit.PDFDocument, needed: number): void {
    // Prevent adding a new page; just stop drawing if overflow
    if (doc.y + needed > PAGE_H - MARGIN) {
      doc.y = PAGE_H - MARGIN; // Move to bottom, but do not add a page
    }
  }

  // ── Age from DOB ─────────────────────────────────────────────────────────
  private calcAge(dob: Date): number {
    const now = new Date();
    let years = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) years--;
    return years;
  }

  // ── Format date dd/MM/yyyy ───────────────────────────────────────────────
  private fmtDate(d: Date | string | null | undefined): string {
    if (!d) return '—';
    try {
      return format(new Date(d as string), 'dd/MM/yyyy');
    } catch {
      return '—';
    }
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  PUBLIC API
  // ═════════════════════════════════════════════════════════════════════════
  async generatePdf(
    prescription: PrescriptionEntity,
    clinicInfo: ClinicInfo,
    doctorInfo: DoctorInfo,
    isPsychotropic = false,
  ): Promise<Buffer> {
    if (prescription.status !== 'FINALIZED' && prescription.status !== 'DRAFT') {
      throw new BadRequestException(
        'Seules les ordonnances finalisées ou en brouillon peuvent être imprimées.',
      );
    }

    return new Promise(async (resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: [PAGE_W, PAGE_H],
          margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          bufferPages: true,
          autoFirstPage: true,
        });

        const buffers: Uint8Array[] = [];
        doc.on('data', (c: Uint8Array) => buffers.push(c));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        // ── Resolve patient data ───────────────────────────────────────
        const patientUser = prescription.user;
        // Try to find PatientEntity: first via userId, then fall back to the loaded relation
        let patient = prescription.userId
          ? await this.patientRepository.findOne({
              where: { userId: prescription.userId },
            })
          : null;
        if (!patient && (prescription as any).patient) {
          patient = (prescription as any).patient;
        }
        if (!patient && (prescription as any).patientId) {
          patient = await this.patientRepository.findOne({
            where: { id: (prescription as any).patientId },
          });
        }
        const ticket = prescription.queueTicket;
        const appointment = prescription.appointment;

        // Use prescription.dateNaissance if present, else fallback to patient/ticket
        let dateNaissance: string | null = null;
        if (prescription.dateNaissance) {
          dateNaissance = this.fmtDate(prescription.dateNaissance);
        } else if (patient?.dateOfBirth) {
          dateNaissance = this.fmtDate(patient.dateOfBirth);
        } else if (ticket?.patientBirthDate) {
          dateNaissance = this.fmtDate(ticket.patientBirthDate);
        }

        let age: number | null = null;
        if (prescription.dateNaissance) {
          age = this.calcAge(new Date(prescription.dateNaissance));
        } else if (patient?.dateOfBirth) {
          age = this.calcAge(new Date(patient.dateOfBirth));
        } else if (ticket?.patientBirthDate) {
          age = this.calcAge(new Date(ticket.patientBirthDate));
        }

        let patientName = '_________________';
        if (hasValue(ticket?.patientName)) {
          patientName = this.san(ticket!.patientName.trim());
        } else if (hasValue(appointment?.guestName)) {
          patientName = this.san(appointment!.guestName.trim());
        } else if (patient && (patient.lastName || patient.firstName)) {
          patientName = this.san(
            `${patient.lastName ?? ''} ${patient.firstName ?? ''}`.trim(),
          );
        } else if (patientUser && patientUser.id !== prescription.doctorId) {
          patientName = this.san(
            `${patientUser.lastName ?? ''} ${patientUser.firstName ?? ''}`.trim(),
          );
        }

        // Use prescription.adresseBranche for address, and branch/clinic phone for phone number
        let branchAddress = prescription.adresseBranche || '';
        let branchPhone = '';
        if (clinicInfo.phone) {
          branchPhone = clinicInfo.phone;
        }

        // Use prescription.faitA for signature block if present
        let faitA = prescription.faitA || '';

        // FIX 5: stable sort — when sequenceNumbers tie, fall back to createdAt
        let sortedItems = [...(prescription.items ?? [])].sort((a, b) => {
          const diff = (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0);
          if (diff !== 0) return diff;
          return (
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        });
        // Limit to 5 items max
        sortedItems = sortedItems.slice(0, 5);

        const prescDate = prescription.createdAt ?? prescription.updatedAt;

        // ── Draw ──────────────────────────────────────────────────────
        await this.drawHeader(
          doc,
          clinicInfo,
          doctorInfo,
          prescription,
          branchAddress,
          branchPhone,
        );
        this.drawPatientBar(doc, patientName, age, prescDate, dateNaissance);

        if (hasValue(prescription.diagnosis)) {
          this.drawSection(doc, 'DIAGNOSTIC');
          this.drawBodyText(
            doc,
            prescription.diagnosis,
            'Helvetica-Oblique',
            10,
          );
        }

        this.drawSection(doc, 'MÉDICAMENTS');
        this.drawMedications(doc, sortedItems);

        if (hasValue(prescription.notes)) {
          this.drawSection(doc, 'NOTES & OBSERVATIONS');
          this.drawBodyText(doc, prescription.notes, 'Helvetica', 10);
        }

        // Always render signature block and footer at the bottom of a single page
        // Reserve less space for signature block + footer (e.g., 90pt)
        const reservedBottom = 105;
        // Never add a new page; if content overflows, stop before reservedBottom
        if (doc.y > PAGE_H - MARGIN - reservedBottom) {
          // Truncate content if needed
          doc.y = PAGE_H - MARGIN - reservedBottom;
        }
        // Always move to bottom for signature/footer
        doc.y = PAGE_H - MARGIN - reservedBottom;
        this.drawSignatureBlock(
          doc,
          clinicInfo,
          doctorInfo,
          prescription,
          faitA,
        );
        this.drawFooter(doc, prescription);

        doc.end();
      } catch (err) {
        this.logger.error(`PDF generation failed: ${(err as Error).message}`);
        reject(err);
      }
    });
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  HEADER
  //  FIX 1: hasValue() guards — empty string "" no longer renders a blank line
  //  FIX 2: No. Ordre pill — uses hasValue(); also falls back to
  //         prescription.doctor.ordreNumber when cnomNumber is ""
  // ═════════════════════════════════════════════════════════════════════════
  private async drawHeader(
    doc: PDFKit.PDFDocument,
    ci: ClinicInfo,
    di: DoctorInfo,
    prescription: PrescriptionEntity,
    branchAddress: string,
    branchPhone: string,
  ): Promise<void> {
    const startY = doc.y;
    // Adjust logo size for better fit (proportional to A5 header)
    const logoW = 60;
    const logoH = 42; // maintain aspect ratio for 209x148
    const logoX = MARGIN + CONTENT_W - logoW;
    const logoY = startY + 2; // center logo vertically in header area
    const textW = CONTENT_W - logoW - 12;

    // Clinic name
    doc
      .fillColor(C.textDark)
      .fontSize(13)
      .font('Helvetica-Bold')
      .text(this.san(ci.name || 'CABINET MÉDICAL'), MARGIN, startY, {
        width: textW,
      });

    // Use prescription.adresseBranche for address, and branch/clinic phone for phone number
    const address = branchAddress || ci.address || '_________________';
    const phone = branchPhone ? `Tél : ${this.san(branchPhone)}` : '';
    const contactLine = [address, phone].filter(Boolean).join('  ·  ');

    doc
      .fillColor(C.textMuted)
      .fontSize(8)
      .font('Helvetica')
      .text(contactLine, MARGIN, doc.y + 1, { width: textW });

    // Doctor name · specialty
    doc
      .fillColor(C.textDark)
      .fontSize(11)
      .font('Helvetica-Bold')
      .text(
        `Dr. ${this.san(di.fullName)}  ·  ${this.san(di.specialty || 'Médecin')}`,
        MARGIN,
        doc.y + 2,
        { width: textW },
      );

    // No. Ordre pill:
    //   1. prefer cnomNumber from DoctorInfo
    //   2. fall back to prescription.doctor.ordreNumber
    //   3. hide entirely when both are empty / blank
    const ordreValue = hasValue(di.cnomNumber)
      ? di.cnomNumber
      : hasValue(prescription.doctor?.ordreNumber)
        ? prescription.doctor!.ordreNumber
        : null;

    if (ordreValue) {
      const pillTxt = `No. Ordre : ${this.san(ordreValue)}`;
      doc.fontSize(8).font('Helvetica');
      const pillW = doc.widthOfString(pillTxt) + 16;
      const pillH = 14;
      const pillY = doc.y + 4;
      doc
        .roundedRect(MARGIN, pillY, pillW, pillH, 7)
        .fillAndStroke('#F0FAF7', '#9FD9C9');
      doc
        .fillColor(C.accent)
        .fontSize(8)
        .font('Helvetica')
        .text(pillTxt, MARGIN + 8, pillY + 3, { width: pillW - 16 });
      doc.y = pillY + pillH;
    }

    // Logo: rounded, centered vertically, proportional
    if (hasValue(ci.logoImageUrl)) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000); // 3 second timeout
        const res = await fetch(ci.logoImageUrl!, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          doc.save();
          // Draw a rounded rectangle for the logo background
          doc.roundedRect(logoX, logoY, logoW, logoH, 14).clip();
          doc.image(buf, logoX, logoY, { width: logoW, height: logoH });
          doc.restore();
        }
      } catch {
        /* silent — logo is decorative */
      }
    }

    doc.y = Math.max(doc.y, startY + logoH) + 10;

    // Horizontal rule
    doc
      .moveTo(MARGIN, doc.y)
      .lineTo(MARGIN + CONTENT_W, doc.y)
      .lineWidth(1)
      .strokeColor(C.accentMid)
      .stroke();

    doc.y += 8;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  PATIENT BAR
  //  FIX 3: measure ALL strings first, then draw left-to-right in a single
  //         pass so PDFKit's cursor never causes right-side text to appear
  //         before the left-side text in the output stream
  // ═════════════════════════════════════════════════════════════════════════
  private drawPatientBar(
    doc: PDFKit.PDFDocument,
    patientName: string,
    age: number | null,
    prescDate: Date | string | null | undefined,
    dateNaissance: string | null,
  ): void {
    const barH = 26;
    const barY = doc.y;

    // Background + accent stripe — rect() does NOT move doc.y
    doc.rect(MARGIN, barY, CONTENT_W, barH).fill(C.accentLight);
    doc.rect(MARGIN, barY, 3, barH).fill(C.accent);

    // Center vertically: calculate vertical center for text
    const centerY = barY + barH / 2;

    // ── Step 1: measure everything at correct font sizes ─────────────────
    doc.fontSize(7.5).font('Helvetica-Bold');
    const patLabelW = doc.widthOfString('PATIENT') + 5;

    // ── Step 2: draw left (PATIENT label + name) centered vertically ─────
    doc
      .fillColor(C.accent)
      .fontSize(9)
      .font('Helvetica-Bold')
      .text('Patient :', MARGIN + 10, centerY - 2, { lineBreak: false });

    doc
      .fillColor(C.textDark)
      .fontSize(11)
      .font('Helvetica-Bold')
      .text(patientName.toUpperCase(), MARGIN + 10 + patLabelW, centerY - 3, {
        lineBreak: false,
      });

    // ── Step 3: draw right (Age) right-aligned, centered vertically ─────

    // Show only age (Âge : XX ans) if available
    let rightInfo = '';
    if (age !== null) {
      rightInfo = `Âge : ${age} ans`;
    }
    doc.fontSize(9).font('Helvetica-Bold');
    const rightW = doc.widthOfString(rightInfo);
    const rightX = MARGIN + CONTENT_W - 8 - rightW;
    if (rightInfo) {
      doc
        .fillColor(C.accent)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text(rightInfo, rightX, centerY - 4, { lineBreak: false });
    }

    // ── Advance cursor past the bar ───────────────────────────────────────
    doc.y = barY + barH + 10;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  SECTION HEADER
  // ═════════════════════════════════════════════════════════════════════════
  private drawSection(doc: PDFKit.PDFDocument, title: string): void {
    this.ensureSpace(doc, 22);
    const y = doc.y;
    // rect() does NOT move doc.y
    doc.rect(MARGIN, y + 1, 2, 10).fill(C.accent);
    // text() DOES move doc.y — only add a small extra gap after
    doc
      .fillColor(C.accent)
      .fontSize(8.5)
      .font('Helvetica-Bold')
      .text(title, MARGIN + 7, y + 2);
    doc.y += 3;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  BODY TEXT
  // ═════════════════════════════════════════════════════════════════════════
  private drawBodyText(
    doc: PDFKit.PDFDocument,
    text: string,
    font: string,
    size: number,
  ): void {
    const s = this.san(text);
    this.ensureSpace(doc, this.textH(doc, s, CONTENT_W, size, font) + 12);
    doc
      .fillColor(C.textDark)
      .fontSize(size)
      .font(font)
      .text(s, MARGIN, doc.y, { width: CONTENT_W });
    doc.y += 10;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  MEDICATIONS
  // ═════════════════════════════════════════════════════════════════════════
  private drawMedications(doc: PDFKit.PDFDocument, items: any[]): void {
    items.forEach((item, idx) => {
      const dciLine = this.san(
        [
          item.dci,
          item.medicationName ? `(${item.medicationName})` : '',
          item.dosage,
        ]
          .filter(Boolean)
          .join(' '),
      );
      const detailLine = this.san(this.buildDetails(item));
      const itemH =
        this.textH(doc, dciLine, CONTENT_W - 36, 11, 'Helvetica-Bold') +
        this.textH(doc, detailLine, CONTENT_W - 36, 8.5, 'Helvetica') +
        20;

      this.ensureSpace(doc, itemH);

      const itemY = doc.y;
      const circleX = MARGIN + 9;
      const textX = MARGIN + 26;
      const textW = CONTENT_W - 28;

      // Number circle
      doc
        .circle(circleX, itemY + 8, 8)
        .lineWidth(1)
        .strokeColor(C.accent)
        .fillAndStroke(C.accentLight, C.accent);

      doc
        .fillColor(C.accent)
        .fontSize(8)
        .font('Helvetica-Bold')
        .text(String(idx + 1), circleX - 4, itemY + 4, {
          width: 8,
          align: 'center',
          lineBreak: false,
        });

      // DCI
      doc
        .fillColor(C.textDark)
        .fontSize(11)
        .font('Helvetica-Bold')
        .text(this.san(item.dci || 'MÉDICAMENT'), textX, itemY, {
          width: textW,
          continued: !!(item.medicationName || item.dosage),
        });

      if (item.medicationName) {
        doc
          .font('Helvetica')
          .fontSize(10)
          .fillColor(C.textMuted)
          .text(` (${this.san(item.medicationName)})`, {
            continued: !!item.dosage,
          });
      }

      if (item.dosage) {
        doc
          .font('Helvetica')
          .fontSize(10)
          .fillColor(C.textDark)
          .text(`  ${this.san(item.dosage)}`);
      } else if (item.medicationName) {
        doc.text('');
      }

      // Detail line
      doc.y += 2;
      doc
        .fillColor(C.textMuted)
        .fontSize(8.5)
        .font('Helvetica')
        .text(detailLine, textX, doc.y, { width: textW });

      doc.y += 8;

      // Dashed separator between items
      if (idx < items.length - 1) {
        doc
          .moveTo(textX, doc.y)
          .lineTo(MARGIN + CONTENT_W, doc.y)
          .lineWidth(0.5)
          .dash(2, { space: 3 })
          .strokeColor(C.divider)
          .stroke()
          .undash();
        doc.y += 7;
      }
    });

    doc.y += 10;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  SIGNATURE BLOCK
  //  FIX 4 (retained): capture lineY before any drawing — no back-calc
  // ═════════════════════════════════════════════════════════════════════════
  private drawSignatureBlock(
    doc: PDFKit.PDFDocument,
    ci: ClinicInfo,
    di: DoctorInfo,
    prescription: PrescriptionEntity,
    faitA: string,
  ): void {
    const STAMP_H = 58;
    const STAMP_W = (CONTENT_W - 12) / 2;

    this.ensureSpace(doc, STAMP_H + 40);

    // Use faitA if present, else fallback to branch/clinic
    let city = this.san(faitA);
    if (!hasValue(city)) {
      const branch =
        prescription.queueTicket?.queueSession?.branch ??
        prescription.doctor?.primaryBranch;
      city = this.san(
        hasValue(branch?.commune)
          ? branch!.commune
          : hasValue(ci.address)
            ? ci.address!
            : '____________',
      );
    }

    const doctorName = hasValue(di.fullName)
      ? `Dr. ${this.san(di.fullName)}`
      : '____________';

    // ── Measure ALL strings before drawing ───────────────────────────────
    doc.fontSize(8.5).font('Helvetica');
    const faitLabelW = doc.widthOfString('Fait à : ');

    // ── Capture Y once, before any drawing ───────────────────────────────
    const lineY = doc.y;

    // Left: label
    doc
      .fillColor(C.textMuted)
      .fontSize(8.5)
      .font('Helvetica')
      .text('Fait à : ', MARGIN, lineY, { lineBreak: false });

    // Left: city
    doc
      .fillColor(C.textDark)
      .fontSize(8.5)
      .font('Helvetica-Bold')
      .text(city, MARGIN + faitLabelW, lineY, { lineBreak: false });

    // Advance cursor past line manually
    doc.y = lineY + 16;

    // Stamp boxes
    const boxY = doc.y;

    doc
      .roundedRect(MARGIN, boxY, STAMP_W, STAMP_H, 4)
      .lineWidth(0.8)
      .strokeColor(C.stampBorder)
      .stroke();
    doc
      .fillColor(C.textLight)
      .fontSize(7.5)
      .font('Helvetica')
      .text('Cachet du médecin', MARGIN, boxY + 8, {
        width: STAMP_W,
        align: 'center',
      });

    const rightStampX = MARGIN + STAMP_W + 12;
    doc
      .roundedRect(rightStampX, boxY, STAMP_W, STAMP_H, 4)
      .lineWidth(0.8)
      .strokeColor(C.stampBorder)
      .stroke();
    doc
      .fillColor(C.textLight)
      .fontSize(7.5)
      .font('Helvetica')
      .text('Cachet du pharmacien', rightStampX, boxY + 8, {
        width: STAMP_W,
        align: 'center',
      });

    doc.y = boxY + STAMP_H + 10;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  FOOTER
  // ═════════════════════════════════════════════════════════════════════════
  private drawFooter(
    doc: PDFKit.PDFDocument,
    prescription: PrescriptionEntity,
  ): void {
    // Draw a divider at the bottom
    doc
      .moveTo(MARGIN, doc.y)
      .lineTo(MARGIN + CONTENT_W, doc.y)
      .lineWidth(0.4)
      .strokeColor(C.divider)
      .stroke();
    doc.y += 5;

    // Note (fixed at bottom left)
    doc
      .fillColor(C.textLight)
      .fontSize(6.5)
      .font('Helvetica-Oblique')
      .text(
        'Note : Shiffa fournit un catalogue basé sur la Nomenclature Nationale. La conformité aux réglementations ALD et le remboursement CNAS/CASNOS relèvent de la seule responsabilité du médecin prescripteur.',
        MARGIN,
        doc.y,
        { width: CONTENT_W, align: 'left' },
      );

    doc.y += 10;
    const rowY = doc.y;

    // RX number — LEFT (no continued)
    doc
      .fillColor(C.textLight)
      .fontSize(7.5)
      .font('Courier')
      .text(prescription.prescriptionNumber || 'RX-000000', MARGIN, rowY, {
        lineBreak: false,
      });

    // Timestamp — RIGHT (fixed at bottom right)
    const stamp = `Impression : ${format(new Date(), 'dd/MM/yyyy HH:mm')}`;
    doc.fontSize(7.5).font('Helvetica');
    const stampW = doc.widthOfString(stamp);
    doc.fillColor(C.textLight).text(stamp, MARGIN + CONTENT_W - stampW, rowY, {
      lineBreak: false,
    });
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  HELPERS
  // ═════════════════════════════════════════════════════════════════════════
  private buildDetails(item: any): string {
    const clean = (v: any): string => {
      if (v == null) return '—';
      const s = String(v).trim();
      return s === '' ? '—' : s;
    };
    const qty =
      item.quantity != null
        ? `${Math.floor(item.quantity)} ${item.quantityUnit ?? 'boîte'}`
        : '—';
    const dur = item.durationDays != null ? `${item.durationDays} j` : '—';
    return [
      `Qté : ${qty}`,
      `Fréquence : ${clean(item.frequency)}`,
      `Durée : ${dur}`,
      `Inst : ${clean(item.instructions)}`,
    ].join('  |  ');
  }
}
