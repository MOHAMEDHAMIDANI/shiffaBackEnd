import {
  Injectable,
  Logger,
  BadRequestException,
  Inject,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { PrescriptionEntity } from '../entity/prescription.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { prescription_status } from 'src/common/enum/all.enum';
import { ConfigService } from '@nestjs/config';
import {
  ResolvedPrintConfig,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  PAGE_SIZES,
  buildThemeFromConfig,
  resolveLogoBuffer,
  resolveFontSet,
  san,
  hasValue,
  textH,
  calcAge,
  fmtDateShort,
  drawLetterhead,
  drawHeader,
  drawPatientBar,
  drawSectionTitle,
  drawBodyText,
  drawStampBlock,
  drawQrBlock,
  drawFooter,
  LayoutCtx,
  HeaderContext,
} from 'src/common/pdf/pdf-theme';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';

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

// ── A5 page layout ────────────────────────────────────────────────────────────
const { width: PAGE_W, height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } =
  PAGE_SIZES.A5;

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
    @Inject(PDF_LOGO_CACHE)
    private readonly logoCache: Map<string, Buffer>,
    private readonly qrService: QrBarcodeService,
    private readonly configService: ConfigService,
  ) {}

  // ═══════════════════════════════════════════════════════════════════════════
  //  PUBLIC API
  // ═══════════════════════════════════════════════════════════════════════════
  async generatePdf(
    prescription: PrescriptionEntity,
    clinicInfo: ClinicInfo,
    doctorInfo: DoctorInfo,
    isPsychotropic = false,
    printConfig?: ResolvedPrintConfig,
  ): Promise<Buffer> {

    const config = printConfig ?? DEFAULT_PRINT_CONFIG;
    const vis = config.fieldMap;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const frontendUrl =
      this.configService.get('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3001';

    // ── Logo resolution ──────────────────────────────────────────────────────
    let logoBuffer: Buffer | null = null;
    if (config.showLogo !== false) {
      const logoUrl = config.logoUrl || clinicInfo?.logoImageUrl;
      if (logoUrl) {
        logoBuffer = await resolveLogoBuffer(logoUrl, this.logoCache, this.logger);
      }
    }

    // ── Letterhead background image ──────────────────────────────────────────
    let letterheadBuffer: Buffer | null = null;
    if (config.letterheadImageUrl) {
      letterheadBuffer = await resolveLogoBuffer(
        config.letterheadImageUrl,
        this.logoCache,
        this.logger,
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

        // Apply stationery offsets: shift content start down past a pre-printed header,
        // and reserve room at the bottom for a pre-printed footer.
        // headerMarginTop / footerMarginBottom are stored in mm; 1 mm = 2.835 pt
        const MM_TO_PT = 2.835;
        const headerClearance = Math.round((config.headerMarginTop ?? 0) * MM_TO_PT);
        const footerClearance = Math.round((config.footerMarginBottom ?? 0) * MM_TO_PT);
        if (headerClearance > 0) {
          doc.y = MARGIN + headerClearance;
        }
        const effectivePageBottom = PAGE_H - MARGIN - footerClearance;

        const buffers: Uint8Array[] = [];
        doc.on('data', (c: Uint8Array) => buffers.push(c));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        // ── Resolve patient data ─────────────────────────────────────────────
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
          dateNaissance = fmtDateShort(prescription.dateNaissance);
        } else if (patient?.dateOfBirth) {
          dateNaissance = fmtDateShort(patient.dateOfBirth);
        } else if (ticket?.patientBirthDate) {
          dateNaissance = fmtDateShort(ticket.patientBirthDate);
        }

        let age: number | null = null;
        if (prescription.dateNaissance) {
          age = calcAge(new Date(prescription.dateNaissance));
        } else if (patient?.dateOfBirth) {
          age = calcAge(new Date(patient.dateOfBirth));
        } else if (ticket?.patientBirthDate) {
          age = calcAge(new Date(ticket.patientBirthDate));
        }

        let patientName = '_________________';
        if (hasValue(ticket?.patientName)) {
          patientName = san(ticket!.patientName.trim());
        } else if (hasValue(appointment?.guestName)) {
          patientName = san(appointment!.guestName.trim());
        } else if (patient && (patient.lastName || patient.firstName)) {
          patientName = san(
            `${patient.lastName ?? ''} ${patient.firstName ?? ''}`.trim(),
          );
        } else if (patientUser && patientUser.id !== prescription.doctorId) {
          patientName = san(
            `${patientUser.lastName ?? ''} ${patientUser.firstName ?? ''}`.trim(),
          );
        }

        const branchAddress = prescription.adresseBranche || '';
        const branchPhone = clinicInfo.phone || '';
        const faitA = prescription.faitA || '';
        const prescDate = prescription.createdAt ?? prescription.updatedAt;

        // ── Sort items ───────────────────────────────────────────────────────
        const sortedItems = [...(prescription.items ?? [])].sort((a, b) => {
          const diff = (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0);
          if (diff !== 0) return diff;
          return (
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        });

        // Build shared header context
        const address = branchAddress || clinicInfo.address || '_________________';
        const phone = branchPhone ? `Tél : ${san(branchPhone)}` : '';
        const headerCtx: HeaderContext = {
          clinicName: clinicInfo.name || 'CABINET MÉDICAL',
          contactLine: [address, phone].filter(Boolean).join('  ·  '),
          doctorLine: `Dr. ${san(doctorInfo.fullName)}  ·  ${san(doctorInfo.specialty || 'Médecin')}`,
          ordreNumber:
            doctorInfo.cnomNumber ||
            prescription.doctor?.ordreNumber ||
            null,
        };

        // ── Helper: draw full page header ────────────────────────────────────
        const drawPageHeader = async () => {
          if (letterheadBuffer) {
            drawLetterhead(doc, letterheadBuffer, PAGE_W, PAGE_H, this.logger);
          }
          if (vis.header) {
            await drawHeader(doc, layout, theme, headerCtx, logoBuffer, config, this.logger);
          }
          if (vis.patientBar) {
            const rightInfo = age !== null ? `Âge : ${age} ans` : '';
            drawPatientBar(doc, layout, theme, { patientName, rightInfo });
          }
        };

        // ── Page 1 header ────────────────────────────────────────────────────
        await drawPageHeader();

        const isRevoked =
          prescription.status === prescription_status.REVOKED ||
          prescription.status === prescription_status.CANCELLED;

        if (isRevoked) {
          const bannerH = 22;
          const bannerY = doc.y;
          doc.rect(MARGIN, bannerY, CONTENT_W, bannerH).fill('#fef2f2');
          doc.rect(MARGIN, bannerY, 3, bannerH).fill('#dc2626');
          doc
            .rect(MARGIN, bannerY, CONTENT_W, bannerH)
            .lineWidth(0.5)
            .strokeColor('#fecaca')
            .stroke();

          doc
            .fillColor('#dc2626')
            .fontSize(8.5)
            .font(fonts.bold)
            .text(
              'ATTENTION : ORDONNANCE RÉVOQUÉE — DOCUMENT SANS VALEUR (NE PAS DÉLIVRER)',
              MARGIN + 8,
              bannerY + 7,
              { width: CONTENT_W - 16, align: 'center' },
            );

          doc.y = bannerY + bannerH + 8;
        }

        // ── Diagnosis (first page only) ──────────────────────────────────────
        if (vis.diagnosis && hasValue(prescription.diagnosis)) {
          drawSectionTitle(doc, layout, theme, 'DIAGNOSTIC');
          drawBodyText(doc, layout, prescription.diagnosis, fonts.italic, 10);
        }

        // ── Medications — paginate across pages ──────────────────────────────
        drawSectionTitle(doc, layout, theme, 'MÉDICAMENTS');

        let remainingItems = [...sortedItems];
        let isFirstMedPage = true;

        while (remainingItems.length > 0) {
          if (!isFirstMedPage) {
            doc.addPage();
            await drawPageHeader();
            drawSectionTitle(doc, layout, theme, 'MÉDICAMENTS (suite)');
          }
          isFirstMedPage = false;

          let footerSpace = 0;
          if (vis.signature) footerSpace += 70;
          if (vis.footer) footerSpace += 35;
          const availableBottom = effectivePageBottom - footerSpace;

          const { itemsFit, itemsToRender } = this.partitionItems(
            doc,
            remainingItems,
            availableBottom,
          );

          this.drawMedications(theme, fonts, doc, itemsToRender);
          remainingItems = remainingItems.slice(itemsFit);
        }

        // ── Notes ────────────────────────────────────────────────────────────
        if (vis.notes && hasValue(prescription.notes)) {
          drawSectionTitle(doc, layout, theme, 'NOTES & OBSERVATIONS');
          drawBodyText(doc, layout, prescription.notes, fonts.regular, 10);
        }

        // ── Allergies ────────────────────────────────────────────────────────
        if (vis.allergies && hasValue(prescription.allergies)) {
          drawSectionTitle(doc, layout, theme, 'ALLERGIES');
          drawBodyText(doc, layout, prescription.allergies, fonts.regular, 10);
        }

        // ── Push cursor to bottom reserved zone ──────────────────────────────
        let totalFooterSpace = 0;
        if (vis.signature) totalFooterSpace += 70;
        if (vis.footer) totalFooterSpace += 35;
        const footerY = effectivePageBottom - totalFooterSpace;
        if (doc.y < footerY) {
          doc.y = footerY;
        }

        // ── Signature block ──────────────────────────────────────────────────
        if (vis.signature) {
          this.drawSignatureBlock(doc, layout, theme, clinicInfo, doctorInfo, prescription, faitA);
        }

        // ── QR code (bottom-left) ──────────────────────────────────────────
        // Only render verification QR code if prescription is finalized and has a verificationToken
        if (
          vis.qrCode !== false &&
          prescription.status !== prescription_status.DRAFT &&
          prescription.verificationToken
        ) {
          const qrLabel = isRevoked ? 'Statut : RÉVOQUÉE' : 'Vérifiable en ligne';
          const qrContent = `${frontendUrl}/verify/rx/${prescription.verificationToken}`;
          try {
            const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
            const qrAnchorY = effectivePageBottom - 65;
            drawQrBlock(doc, layout, qrBuffer, qrAnchorY, qrLabel, 48);
          } catch {
            /* optional — QR failure must not break the PDF */
          }
        }

        // ── Footer ───────────────────────────────────────────────────────────
        if (vis.footer) {
          drawFooter(doc, layout, {
            refText: prescription.prescriptionNumber || 'RX-000000',
            customText: isRevoked
              ? 'ORDONNANCE RÉVOQUÉE — Ce document a été officiellement annulé et ne peut faire l\'objet d\'aucune délivrance en pharmacie.'
              : 'Note : Shiffa fournit un catalogue basé sur la Nomenclature Nationale. La conformité aux réglementations ALD et le remboursement CNAS/CASNOS relèvent de la seule responsabilité du médecin prescripteur.',
          });
        }

        doc.end();
      } catch (err) {
        this.logger.error(`PDF generation failed: ${(err as Error).message}`);
        reject(err);
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  PAGINATION HELPER
  // ═══════════════════════════════════════════════════════════════════════════
  private partitionItems(
    doc: PDFKit.PDFDocument,
    items: any[],
    availableBottom: number,
  ): { itemsFit: number; itemsToRender: any[] } {
    let cursor = doc.y;
    let count = 0;

    for (const item of items) {
      const dciLine = san(
        [item.dci, item.medicationName ? `(${item.medicationName})` : '', item.dosage]
          .filter(Boolean)
          .join(' '),
      );
      const detailLine = san(this.buildDetails(item));
      const itemH =
        textH(doc, dciLine, CONTENT_W - 36, 11, 'Helvetica-Bold') +
        textH(doc, detailLine, CONTENT_W - 36, 8.5, 'Helvetica') +
        20 + 8 + 7;

      if (cursor + itemH > availableBottom && count > 0) break;
      cursor += itemH;
      count++;
    }

    if (count === 0 && items.length > 0) count = 1;
    return { itemsFit: count, itemsToRender: items.slice(0, count) };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  MEDICATIONS RENDERER
  // ═══════════════════════════════════════════════════════════════════════════
  private drawMedications(
    theme: ReturnType<typeof buildThemeFromConfig>,
    fonts: ReturnType<typeof resolveFontSet>,
    doc: PDFKit.PDFDocument,
    items: any[],
  ): void {
    items.forEach((item, idx) => {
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
        .font(fonts.bold)
        .text(String(idx + 1), circleX - 4, itemY + 4, {
          width: 8,
          align: 'center',
          lineBreak: false,
        });

      // DCI
      doc
        .fillColor(DEFAULT_PALETTE.textDark)
        .fontSize(11)
        .font(fonts.bold)
        .text(san(item.dci || 'MÉDICAMENT'), textX, itemY, {
          width: textW,
          continued: !!(item.medicationName || item.dosage),
        });

      if (item.medicationName) {
        doc
          .font(fonts.regular)
          .fontSize(10)
          .fillColor(DEFAULT_PALETTE.textMuted)
          .text(` (${san(item.medicationName)})`, {
            continued: !!item.dosage,
          });
      }

      if (item.dosage) {
        doc
          .font(fonts.regular)
          .fontSize(10)
          .fillColor(DEFAULT_PALETTE.textDark)
          .text(`  ${san(item.dosage)}`);
      } else if (item.medicationName) {
        doc.text('');
      }

      // Detail line
      doc.y += 2;
      doc
        .fillColor(DEFAULT_PALETTE.textMuted)
        .fontSize(8.5)
        .font(fonts.regular)
        .text(san(this.buildDetails(item)), textX, doc.y, { width: textW });

      doc.y += 8;

      // Dashed separator
      if (idx < items.length - 1) {
        doc
          .moveTo(textX, doc.y)
          .lineTo(MARGIN + CONTENT_W, doc.y)
          .lineWidth(0.5)
          .dash(2, { space: 3 })
          .strokeColor(DEFAULT_PALETTE.divider)
          .stroke()
          .undash();
        doc.y += 7;
      }
    });

    doc.y += 10;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  SIGNATURE BLOCK (Fait à + two stamp boxes)
  // ═══════════════════════════════════════════════════════════════════════════
  private drawSignatureBlock(
    doc: PDFKit.PDFDocument,
    layout: LayoutCtx,
    theme: ReturnType<typeof buildThemeFromConfig>,
    ci: ClinicInfo,
    di: DoctorInfo,
    prescription: PrescriptionEntity,
    faitA: string,
  ): void {
    let city = san(faitA);
    if (!hasValue(city)) {
      const branch =
        prescription.queueTicket?.queueSession?.branch ??
        prescription.doctor?.primaryBranch;
      city = san(
        hasValue(branch?.commune)
          ? branch!.commune
          : hasValue(ci.address)
            ? ci.address!
            : '____________',
      );
    }

    const { fonts } = layout;
    doc.fontSize(8.5).font(fonts.regular);
    const faitLabelW = doc.widthOfString('Fait à : ');
    const lineY = doc.y;

    doc
      .fillColor(DEFAULT_PALETTE.textMuted)
      .fontSize(8.5)
      .font(fonts.regular)
      .text('Fait à : ', MARGIN, lineY, { lineBreak: false });

    doc
      .fillColor(DEFAULT_PALETTE.textDark)
      .fontSize(8.5)
      .font(fonts.bold)
      .text(city, MARGIN + faitLabelW, lineY, { lineBreak: false });

    doc.y = lineY + 16;

    const isRevoked =
      prescription.status === prescription_status.REVOKED ||
      prescription.status === prescription_status.CANCELLED;

    if (isRevoked) {
      const boxW = (CONTENT_W - 12) / 2;
      const boxH = 58;
      const boxY = doc.y;

      // Left box: Doctor signature revoked
      doc.rect(MARGIN, boxY, boxW, boxH).fill('#fef2f2');
      doc
        .rect(MARGIN, boxY, boxW, boxH)
        .lineWidth(0.8)
        .strokeColor('#dc2626')
        .stroke();
      doc
        .fillColor('#dc2626')
        .fontSize(8.5)
        .font(fonts.bold)
        .text('SIGNATURE RÉVOQUÉE', MARGIN, boxY + 14, {
          width: boxW,
          align: 'center',
        });
      doc
        .fillColor('#b91c1c')
        .fontSize(7.5)
        .font(fonts.regular)
        .text('Ordonnance annulée par le médecin', MARGIN, boxY + 28, {
          width: boxW,
          align: 'center',
        });

      // Right box: Pharmacist cannot dispense
      const rightX = MARGIN + boxW + 12;
      doc.rect(rightX, boxY, boxW, boxH).fill('#f9fafb');
      doc
        .rect(rightX, boxY, boxW, boxH)
        .lineWidth(0.8)
        .strokeColor('#e5e7eb')
        .stroke();
      doc
        .fillColor('#9ca3af')
        .fontSize(8.5)
        .font(fonts.bold)
        .text('DISPENSATION INTERDITE', rightX, boxY + 14, {
          width: boxW,
          align: 'center',
        });
      doc
        .fillColor('#9ca3af')
        .fontSize(7.5)
        .font(fonts.regular)
        .text('Ne pas délivrer en pharmacie', rightX, boxY + 28, {
          width: boxW,
          align: 'center',
        });

      doc.y = boxY + boxH;
    } else {
      drawStampBlock(doc, layout, theme, {
        stampBoxY: doc.y,
        twoBoxes: true,
        boxH: 58,
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  HELPERS
  // ═══════════════════════════════════════════════════════════════════════════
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

// Re-export the palette for any callers that use DEFAULT_PALETTE directly
import { DEFAULT_PALETTE } from 'src/common/pdf/pdf-theme';
export { DEFAULT_PALETTE };
