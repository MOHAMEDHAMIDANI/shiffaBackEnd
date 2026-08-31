import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { PrescriptionEntity } from '../entity/prescription.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { format } from 'date-fns';
import {
  ResolvedPrintConfig,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';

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
const MARGIN = 32;
const CONTENT_W = PAGE_W - MARGIN * 2;

// Height reserved at the bottom of each page for signature + footer
// Now dynamically calculated.

// ─── Key helper: true only for non-empty, non-whitespace strings ────────────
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

  /**
   * In-memory logo cache keyed by URL.
   * Populated on first PDF render for a given clinic URL.
   * Lives for the lifetime of the server process — cheap and fast.
   * To invalidate (e.g. after clinic logo update) simply restart the server
   * or call clearLogoCache().
   */
  private readonly logoCache = new Map<string, Buffer>();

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
    printConfig?: ResolvedPrintConfig,
  ): Promise<Buffer> {
    if (
      prescription.status !== 'FINALIZED' &&
      prescription.status !== 'DRAFT'
    ) {
      throw new BadRequestException(
        'Seules les ordonnances finalisées ou en brouillon peuvent être imprimées.',
      );
    }

    // Resolve config — use provided or fall back to show-everything default
    const config = printConfig ?? DEFAULT_PRINT_CONFIG;
    const vis = config.fieldMap;
    const theme = {
      accent: config.primaryColor || C.accent,
      accentLight: config.secondaryColor
        ? config.secondaryColor.startsWith('#') &&
          config.secondaryColor.length === 7
          ? `${config.secondaryColor}1F`
          : config.secondaryColor
        : C.accentLight,
      accentMid: config.secondaryColor || C.accentMid,
    };

    let logoBuffer: Buffer | null = null;
    // Only fetch logo if the doctor opted in AND the clinic has a URL
    if (config.showLogo !== false) {
      const logoUrl = clinicInfo?.logoImageUrl;
      if (logoUrl) {
        logoBuffer = await this.resolveLogoBuffer(logoUrl);
      }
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

        const branchAddress = prescription.adresseBranche || '';
        let branchPhone = '';
        if (clinicInfo.phone) {
          branchPhone = clinicInfo.phone;
        }
        const faitA = prescription.faitA || '';
        const prescDate = prescription.createdAt ?? prescription.updatedAt;

        // ── Sort items — no hard cap, full list ────────────────────────
        const sortedItems = [...(prescription.items ?? [])].sort((a, b) => {
          const diff = (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0);
          if (diff !== 0) return diff;
          return (
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        });

        // ── Helper: draw page header (used on first and continuation pages) ──
        const drawPageHeader = async () => {
          if (vis.header) {
            await this.drawHeader(
              theme,
              logoBuffer,
              doc,
              clinicInfo,
              doctorInfo,
              prescription,
              branchAddress,
              branchPhone,
            );
          }
          if (vis.patientBar) {
            this.drawPatientBar(
              theme,
              doc,
              patientName,
              age,
              prescDate,
              dateNaissance,
            );
          }
        };

        // ── Page 1 header ──────────────────────────────────────────────
        await drawPageHeader();

        // ── Diagnosis (first page only) ────────────────────────────────
        if (vis.diagnosis && hasValue(prescription.diagnosis)) {
          this.drawSection(theme, doc, 'DIAGNOSTIC');
          this.drawBodyText(
            doc,
            prescription.diagnosis,
            'Helvetica-Oblique',
            10,
          );
        }

        // ── Medications — paginate across pages ────────────────────────
        this.drawSection(theme, doc, 'MÉDICAMENTS');

        let remainingItems = [...sortedItems];
        let isFirstMedPage = true;

        while (remainingItems.length > 0) {
          if (!isFirstMedPage) {
            // Start a new page and repeat full header
            doc.addPage();
            await drawPageHeader();
            this.drawSection(theme, doc, 'MÉDICAMENTS (suite)');
          }
          isFirstMedPage = false;

          let footerSpace = 0;
          if (vis.signature) footerSpace += 70;
          if (vis.footer) footerSpace += 35;
          const availableBottom = PAGE_H - MARGIN - footerSpace;

          const { itemsFit, itemsToRender } = this.partitionItems(
            doc,
            remainingItems,
            availableBottom,
          );

          this.drawMedications(theme, doc, itemsToRender);
          remainingItems = remainingItems.slice(itemsFit);
        }

        // ── Notes (last content page) ──────────────────────────────────
        if (vis.notes && hasValue(prescription.notes)) {
          this.drawSection(theme, doc, 'NOTES & OBSERVATIONS');
          this.drawBodyText(doc, prescription.notes, 'Helvetica', 10);
        }

        // ── Allergies ──────────────────────────────────────────────────
        if (vis.allergies && hasValue(prescription.allergies)) {
          this.drawSection(theme, doc, 'ALLERGIES');
          this.drawBodyText(doc, prescription.allergies, 'Helvetica', 10);
        }

        // ── Push cursor to bottom reserved zone ────────────────────────
        let totalFooterSpace = 0;
        if (vis.signature) totalFooterSpace += 70;
        if (vis.footer) totalFooterSpace += 35;
        const footerY = PAGE_H - MARGIN - totalFooterSpace;

        if (doc.y > footerY) {
          doc.y = footerY;
        }
        doc.y = footerY;

        // ── Signature block ────────────────────────────────────────────
        if (vis.signature) {
          this.drawSignatureBlock(
            doc,
            clinicInfo,
            doctorInfo,
            prescription,
            faitA,
          );
        }

        // ── Footer ────────────────────────────────────────────────────
        if (vis.footer) {
          this.drawFooter(doc, prescription);
        }

        doc.end();
      } catch (err) {
        this.logger.error(`PDF generation failed: ${(err as Error).message}`);
        reject(err);
      }
    });
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  PAGINATION HELPER
  //  Returns how many items fit before availableBottom and the slice to draw.
  // ═════════════════════════════════════════════════════════════════════════
  private partitionItems(
    doc: PDFKit.PDFDocument,
    items: any[],
    availableBottom: number,
  ): { itemsFit: number; itemsToRender: any[] } {
    let cursor = doc.y;
    let count = 0;

    for (const item of items) {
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
        20 + // padding
        8 + // separator gap
        7; // margin between items

      if (cursor + itemH > availableBottom && count > 0) {
        // This item doesn't fit; stop here
        break;
      }
      cursor += itemH;
      count++;
    }

    // Always render at least 1 item to prevent infinite loop
    if (count === 0 && items.length > 0) count = 1;

    return { itemsFit: count, itemsToRender: items.slice(0, count) };
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  LOGO RESOLVER  (cache-first, network fallback)
  // ═════════════════════════════════════════════════════════════════════════
  /**
   * Returns a Buffer for the given logo URL.
   * - First call for a URL: fetches via HTTP and stores in logoCache.
   * - All subsequent calls: returns the cached Buffer immediately (< 1 ms).
   * - On fetch failure: logs a warning and returns null (PDF renders without logo).
   */
  private async resolveLogoBuffer(url: string): Promise<Buffer | null> {
    // Cache hit — instant return
    if (this.logoCache.has(url)) {
      return this.logoCache.get(url)!;
    }

    try {
      this.logger.log(`[Logo] Cache miss — fetching: ${url}`);
      const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) {
        this.logger.warn(`[Logo] Fetch returned ${resp.status} for ${url}`);
        return null;
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      this.logoCache.set(url, buf);
      this.logger.log(
        `[Logo] Cached (${Math.round(buf.length / 1024)} KB) for ${url}`,
      );
      return buf;
    } catch (err) {
      this.logger.warn(
        `[Logo] Fetch failed for ${url}: ${(err as Error).message}`,
      );
      return null;
    }
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  HEADER
  // ═════════════════════════════════════════════════════════════════════════
  private async drawHeader(
    theme: any,
    logoBuffer: Buffer | null,
    doc: PDFKit.PDFDocument,
    ci: ClinicInfo,
    di: DoctorInfo,
    prescription: PrescriptionEntity,
    branchAddress: string,
    branchPhone: string,
  ): Promise<void> {
    const startY = doc.y;
    const logoW = 60;
    const logoH = 42;
    const logoX = MARGIN + CONTENT_W - logoW;
    const logoY = startY + 2;
    const textW = CONTENT_W - logoW - 12;

    // Clinic name
    doc
      .fillColor(C.textDark)
      .fontSize(13)
      .font('Helvetica-Bold')
      .text(this.san(ci.name || 'CABINET MÉDICAL'), MARGIN, startY, {
        width: textW,
      });

    const address = branchAddress || ci.address || '_________________';
    const phone = branchPhone ? `Tél : ${this.san(branchPhone)}` : '';
    const contactLine = [address, phone].filter(Boolean).join('  ·  ');

    doc
      .fillColor(C.textMuted)
      .fontSize(8)
      .font('Helvetica')
      .text(contactLine, MARGIN, doc.y + 1, { width: textW });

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
        .fillAndStroke(theme.accentLight, theme.accentMid);
      doc
        .fillColor(theme.accent)
        .fontSize(8)
        .font('Helvetica')
        .text(pillTxt, MARGIN + 8, pillY + 3, { width: pillW - 16 });
      doc.y = pillY + pillH;
    }

    doc.y = Math.max(doc.y, startY + logoH) + 10;

    // Draw logo if provided
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, logoX, logoY, {
          width: logoW,
          height: logoH,
          fit: [logoW, logoH],
          align: 'center',
          valign: 'center',
        });
      } catch (e) {
        this.logger.warn(`Failed to draw logo PDF: ${(e as Error).message}`);
      }
    }

    doc
      .moveTo(MARGIN, doc.y)
      .lineTo(MARGIN + CONTENT_W, doc.y)
      .lineWidth(1)
      .strokeColor(theme.accentMid)
      .stroke();

    doc.y += 8;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  PATIENT BAR
  // ═════════════════════════════════════════════════════════════════════════
  private drawPatientBar(
    theme: any,
    doc: PDFKit.PDFDocument,
    patientName: string,
    age: number | null,
    prescDate: Date | string | null | undefined,
    dateNaissance: string | null,
  ): void {
    const barH = 26;
    const barY = doc.y;

    doc.rect(MARGIN, barY, CONTENT_W, barH).fill(theme.accentLight);
    doc.rect(MARGIN, barY, 3, barH).fill(theme.accent);

    const centerY = barY + barH / 2;

    doc
      .fillColor(theme.accent)
      .fontSize(9)
      .font('Helvetica-Bold')
      .text(`Patient(e) : ${patientName}`, MARGIN + 12, centerY - 4, {
        baseline: 'middle',
      });

    let rightInfo = '';
    if (age !== null) {
      rightInfo = `Âge : ${age} ans`;
    }

    if (rightInfo) {
      doc
        .fillColor(theme.accent)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text(rightInfo, MARGIN, centerY - 4, {
          align: 'right',
          width: CONTENT_W - 12,
          baseline: 'middle',
        });
    }

    doc.y = barY + barH + 10;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  SECTION HEADER
  // ═════════════════════════════════════════════════════════════════════════
  private drawSection(
    theme: any,
    doc: PDFKit.PDFDocument,
    title: string,
  ): void {
    const y = doc.y;
    doc.rect(MARGIN, y + 1, 2, 10).fill(theme.accent);
    doc
      .fillColor(theme.accent)
      .fontSize(8.5)
      .font('Helvetica-Bold')
      .text(title, MARGIN + 8, y + 2.5);
    doc.y += 8;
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
  private drawMedications(
    theme: any,
    doc: PDFKit.PDFDocument,
    items: any[],
  ): void {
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

      const itemY = doc.y;
      const circleX = MARGIN + 9;
      const textX = MARGIN + 26;
      const textW = CONTENT_W - 28;

      // Number circle
      doc
        .circle(circleX, itemY + 8, 8)
        .lineWidth(1)
        .strokeColor(theme.accent)
        .fillAndStroke(theme.accentLight, theme.accent);

      doc
        .fillColor(theme.accent)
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

    doc.fontSize(8.5).font('Helvetica');
    const faitLabelW = doc.widthOfString('Fait à : ');
    const lineY = doc.y;

    doc
      .fillColor(C.textMuted)
      .fontSize(8.5)
      .font('Helvetica')
      .text('Fait à : ', MARGIN, lineY, { lineBreak: false });

    doc
      .fillColor(C.textDark)
      .fontSize(8.5)
      .font('Helvetica-Bold')
      .text(city, MARGIN + faitLabelW, lineY, { lineBreak: false });

    doc.y = lineY + 16;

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
    doc
      .moveTo(MARGIN, doc.y)
      .lineTo(MARGIN + CONTENT_W, doc.y)
      .lineWidth(0.4)
      .strokeColor(C.divider)
      .stroke();
    doc.y += 5;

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

    doc
      .fillColor(C.textLight)
      .fontSize(7.5)
      .font('Courier')
      .text(prescription.prescriptionNumber || 'RX-000000', MARGIN, rowY, {
        lineBreak: false,
      });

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
