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
  drawStampRow,
  drawFooter,
  LayoutCtx,
  HeaderContext,
} from 'src/common/pdf/pdf-theme';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { DoctorSignatureAssetsService } from 'src/doctor/doctor-signature-assets.service';
import { FacilityStampService } from 'src/clinic/facility-stamp.service';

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
    private readonly doctorAssets: DoctorSignatureAssetsService,
    private readonly facilityStamps: FacilityStampService,
  ) {}

  /**
   * Marks printed on a SIGNED, valid prescription: the doctor's stamp +
   * handwritten signature, and the facility stamp (cachet de l'établissement,
   * the parent hospital's for an internal facility). A draft, an unsigned or a
   * revoked prescription never carries them.
   */
  private async signatureMarks(prescription: PrescriptionEntity): Promise<SignatureMarks | null> {
    const revoked =
      prescription.status === prescription_status.REVOKED ||
      prescription.status === prescription_status.CANCELLED;
    if (revoked || !prescription.rxSignature || !prescription.signedAt) return null;
    const [doctorStamp, doctorSignature, facility] = await Promise.all([
      prescription.doctorId ? this.doctorAssets.readForDoctor(prescription.doctorId, 'stamp') : null,
      prescription.doctorId ? this.doctorAssets.readForDoctor(prescription.doctorId, 'signature') : null,
      this.facilityStamps.readForFacility(prescription.branchId ?? prescription.clinicId),
    ]);
    return { doctorStamp, doctorSignature, facilityStamp: facility?.buffer ?? null };
  }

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

    const marks = await this.signatureMarks(prescription).catch((e) => {
      this.logger.warn(`Could not load signature images: ${e.message}`);
      return null;
    });

    return new Promise(async (resolve, reject) => {
      try {
        const doc = embedFonts(new PDFDocument({
          size: [PAGE_W, PAGE_H],
          margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          bufferPages: true,
          autoFirstPage: true,
        }));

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

        // ── Measured heights of everything drawn after the medication list ──
        // (used so pagination never pushes the footer onto an empty page)
        const footerText = isRevoked
          ? 'ORDONNANCE RÉVOQUÉE — Ce document a été officiellement annulé et ne peut faire l\'objet d\'aucune délivrance en pharmacie.'
          : [
              hasValue(config.footerText) ? san(config.footerText!) : '',
              'Note : Shiffa fournit un catalogue basé sur la Nomenclature Nationale. La conformité aux réglementations ALD et le remboursement CNAS/CASNOS relèvent de la seule responsabilité du médecin prescripteur.',
            ]
              .filter(Boolean)
              .join('\n');
        const footerH = vis.footer
          ? 5 + textH(doc, footerText, CONTENT_W, 6.5, fonts.italic) + 8 + 10
          : 0;
        // ── Verification QR (signed prescriptions only) ─────────────────────
        // Generated up-front so its space is known before pagination. It is
        // drawn inside the stamp row (left of the stamp boxes), never floating
        // over the page bottom where it used to overlap the stamps and push
        // the footer onto an extra page.
        let qr: { buffer: Buffer; label: string } | null = null;
        if (
          vis.qrCode !== false &&
          prescription.status !== prescription_status.DRAFT &&
          prescription.verificationToken
        ) {
          try {
            qr = {
              buffer: await this.qrService.generateQrBuffer(
                `${frontendUrl}/verify/rx/${prescription.verificationToken}`,
              ),
              label: isRevoked ? 'RÉVOQUÉE' : 'Vérifiable en ligne',
            };
          } catch {
            /* optional — QR failure must not break the PDF */
          }
        }

        // Stamp row = "Fait à" line (16) + 58pt boxes (+4 gap). Without a stamp
        // row, a lone QR still needs QR_ROW_H.
        const signatureH = vis.signature
          ? 16 + 58 + 4
          : qr
            ? PrescriptionPdfService.QR_ROW_H
            : 0;
        const sectionH = (text: string, font: string, size: number) =>
          2.5 + textH(doc, 'X', CONTENT_W, 8.5, fonts.bold) + 8 +
          textH(doc, san(text), CONTENT_W, size, font) + 10;
        const tailH =
          (vis.notes && hasValue(prescription.notes)
            ? sectionH(prescription.notes, fonts.regular, 10)
            : 0) +
          (vis.allergies && hasValue(prescription.allergies)
            ? sectionH(prescription.allergies, fonts.regular, 10)
            : 0);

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

          const footerReserve = footerH;
          const signatureReserve = signatureH + tailH;

          // 1) Try to fit every remaining item on this page together with the
          //    notes/allergies + signature block (which only appear on the last page).
          let { itemsFit } = this.partitionItems(
            doc,
            fonts,
            remainingItems,
            effectivePageBottom - footerReserve - signatureReserve,
          );

          if (itemsFit < remainingItems.length) {
            // 2) Not the last page: no signature here, so use that space too,
            //    but keep at least one item for the page that holds the signature.
            itemsFit = this.partitionItems(
              doc,
              fonts,
              remainingItems,
              effectivePageBottom - footerReserve,
            ).itemsFit;
            itemsFit = Math.max(1, Math.min(itemsFit, remainingItems.length - 1));
          }

          this.drawMedications(
            theme,
            fonts,
            doc,
            remainingItems.slice(0, itemsFit),
            sortedItems.length - remainingItems.length,
          );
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
        const footerY = effectivePageBottom - signatureH - footerH;
        if (doc.y < footerY) {
          doc.y = footerY;
        }

        // ── Signature block ──────────────────────────────────────────────────
        if (vis.signature) {
          this.drawSignatureBlock(doc, layout, theme, clinicInfo, doctorInfo, prescription, faitA, qr, marks);
        } else if (qr) {
          const y = doc.y;
          this.drawQr(doc, qr, MARGIN, y);
          doc.y = y + PrescriptionPdfService.QR_ROW_H;
        }

        // ── Footer ───────────────────────────────────────────────────────────
        if (vis.footer) {
          drawFooter(doc, layout, {
            refText: prescription.prescriptionNumber || 'RX-000000',
            customText: footerText,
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
    fonts: ReturnType<typeof resolveFontSet>,
    items: any[],
    availableBottom: number,
  ): { itemsFit: number } {
    let cursor = doc.y;
    let count = 0;

    for (let i = 0; i < items.length; i++) {
      const itemH = this.measureItem(doc, fonts, items[i], i < items.length - 1);
      if (cursor + itemH > availableBottom && count > 0) break;
      cursor += itemH;
      count++;
    }

    // Trailing gap added after the list by drawMedications.
    if (count === 0 && items.length > 0) count = 1;
    return { itemsFit: count };
  }

  /** Verification QR: 48pt code + caption = 58pt, the stamp-box height. */
  private static readonly QR_SIZE = 48;
  private static readonly QR_ROW_H = 62;

  private drawQr(
    doc: PDFKit.PDFDocument,
    qr: { buffer: Buffer; label: string },
    x: number,
    y: number,
  ): void {
    const size = PrescriptionPdfService.QR_SIZE;
    const savedY = doc.y;
    doc.image(qr.buffer, x, y, { width: size, height: size });
    doc
      .fillColor(DEFAULT_PALETTE.textLight)
      .fontSize(5.5)
      .font('Helvetica')
      .text(qr.label, x - 4, y + size + 1, {
        width: size + 8,
        align: 'center',
        lineBreak: false,
      });
    // Captions must never move the layout cursor (that is what used to push
    // the footer onto a new page).
    doc.y = savedY;
  }

  // Layout constants shared by measureItem() and drawMedications() so the
  // pagination estimate always matches what is actually drawn.
  private static readonly MED = {
    titleSize: 10,
    dosageSize: 9,
    detailSize: 8.5,
    gapAfterTitle: 1.5,
    gapAfterDetail: 4,
    gapAfterSeparator: 5,
    textIndent: 24,
  };

  private itemTitle(item: any): string {
    const name = san(item.medicationName || '');
    const dci = san(item.dci || '');
    if (dci && name && !name.toLowerCase().includes(dci.toLowerCase())) {
      return `${dci} (${name})`;
    }
    return name || dci || 'MÉDICAMENT';
  }

  private itemDetail(item: any): string {
    const parts: string[] = [];
    if (hasValue(item.frequency)) parts.push(san(String(item.frequency).trim()));
    if (item.durationDays != null) parts.push(`${item.durationDays} j`);
    if (item.quantity != null) {
      parts.push(`Qté : ${Math.floor(item.quantity)} ${item.quantityUnit ?? 'boîte'}`);
    }
    return parts.join('  ·  ');
  }

  private itemInstructions(item: any): string {
    return hasValue(item.instructions) ? san(String(item.instructions).trim()) : '';
  }

  private measureItem(
    doc: PDFKit.PDFDocument,
    fonts: ReturnType<typeof resolveFontSet>,
    item: any,
    hasSeparator: boolean,
  ): number {
    const M = PrescriptionPdfService.MED;
    const textW = CONTENT_W - M.textIndent;
    const dosage = hasValue(item.dosage) ? `  ${san(item.dosage)}` : '';

    // Title + dosage measured in bold (slightly wider than the regular dosage
    // run) so the estimate is never smaller than the drawn height.
    let h = textH(doc, this.itemTitle(item) + dosage, textW, M.titleSize, fonts.bold);

    const detail = this.itemDetail(item);
    const instr = this.itemInstructions(item);
    const detailLine = [detail, instr].filter(Boolean).join('  —  ');
    if (detailLine) {
      h += M.gapAfterTitle + textH(doc, detailLine, textW, M.detailSize, fonts.regular);
    }

    h += M.gapAfterDetail;
    if (hasSeparator) h += M.gapAfterSeparator;
    return h;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  MEDICATIONS RENDERER
  // ═══════════════════════════════════════════════════════════════════════════
  private drawMedications(
    theme: ReturnType<typeof buildThemeFromConfig>,
    fonts: ReturnType<typeof resolveFontSet>,
    doc: PDFKit.PDFDocument,
    items: any[],
    startIndex = 0,
  ): void {
    const M = PrescriptionPdfService.MED;
    items.forEach((item, idx) => {
      const itemY = doc.y;
      const circleX = MARGIN + 8;
      const textX = MARGIN + M.textIndent;
      const textW = CONTENT_W - M.textIndent;
      const number = startIndex + idx + 1;

      // Number circle
      doc
        .circle(circleX, itemY + 6, 7)
        .lineWidth(1)
        .strokeColor(theme.accent)
        .fillAndStroke(theme.accentLight, theme.accent);

      doc
        .fillColor(theme.accent)
        .fontSize(7.5)
        .font(fonts.bold)
        .text(String(number), circleX - 6, itemY + 2.5, {
          width: 12,
          align: 'center',
          lineBreak: false,
        });

      // Title (DCI / brand) + dosage on the same run
      const hasDosage = hasValue(item.dosage);
      doc
        .fillColor(DEFAULT_PALETTE.textDark)
        .fontSize(M.titleSize)
        .font(fonts.bold)
        .text(this.itemTitle(item), textX, itemY, {
          width: textW,
          continued: hasDosage,
        });
      if (hasDosage) {
        doc
          .font(fonts.regular)
          .fontSize(M.dosageSize)
          .fillColor(DEFAULT_PALETTE.textMuted)
          .text(`  ${san(item.dosage)}`);
      }

      // Detail line: frequency · duration · qty  —  instructions (italic accent)
      const detail = this.itemDetail(item);
      const instr = this.itemInstructions(item);
      if (detail || instr) {
        doc.y += M.gapAfterTitle;
        doc
          .fillColor(DEFAULT_PALETTE.textMuted)
          .fontSize(M.detailSize)
          .font(fonts.regular)
          .text(detail + (detail && instr ? '  —  ' : ''), textX, doc.y, {
            width: textW,
            continued: !!instr,
          });
        if (instr) {
          doc.font(fonts.italic).fillColor(theme.accent).text(instr);
        }
      }

      doc.y += M.gapAfterDetail;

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
        doc.y += M.gapAfterSeparator;
      }
    });

    doc.y += 8;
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
    qr: { buffer: Buffer; label: string } | null = null,
    marks: SignatureMarks | null = null,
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

    // When signed, the verification QR takes a column on the left of the
    // stamp row and the two stamp boxes share the remaining width.
    const rowY = doc.y;
    const qrCol = qr ? PrescriptionPdfService.QR_SIZE + 12 : 0;
    const startX = MARGIN + qrCol;
    const rowW = CONTENT_W - qrCol;
    if (qr) this.drawQr(doc, qr, MARGIN, rowY + 2);
    doc.y = rowY;

    if (isRevoked) {
      const boxW = (rowW - 12) / 2;
      const boxH = 58;
      const boxY = doc.y;

      // Left box: Doctor signature revoked
      doc.rect(startX, boxY, boxW, boxH).fill('#fef2f2');
      doc
        .rect(startX, boxY, boxW, boxH)
        .lineWidth(0.8)
        .strokeColor('#dc2626')
        .stroke();
      doc
        .fillColor('#dc2626')
        .fontSize(8.5)
        .font(fonts.bold)
        .text('SIGNATURE RÉVOQUÉE', startX, boxY + 14, {
          width: boxW,
          align: 'center',
        });
      doc
        .fillColor('#b91c1c')
        .fontSize(7.5)
        .font(fonts.regular)
        .text('Ordonnance annulée par le médecin', startX, boxY + 28, {
          width: boxW,
          align: 'center',
        });

      // Right box: Pharmacist cannot dispense
      const rightX = startX + boxW + 12;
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
      const hasMarks = !!(marks && (marks.doctorStamp || marks.doctorSignature || marks.facilityStamp));
      if (!hasMarks) {
        drawStampBlock(doc, { ...layout, margin: startX, contentW: rowW }, theme, {
          signature: prescription.rxSignature && prescription.signedAt ? { signedAt: prescription.signedAt } : null,
          stampBoxY: doc.y,
          twoBoxes: true,
          boxH: 58,
        });
      } else {
        // Doctor (stamp + signature) | facility stamp | pharmacist (filled at the pharmacy)
        drawStampRow(
          doc,
          { ...layout, margin: startX, contentW: rowW },
          [
            {
              label: 'Cachet et signature du médecin',
              images: [marks!.doctorStamp, marks!.doctorSignature],
              signedAt: prescription.signedAt,
            },
            ...(marks!.facilityStamp
              ? [{ label: "Cachet de l'établissement", images: [marks!.facilityStamp] }]
              : []),
            { label: 'Cachet du pharmacien' },
          ],
          { y: doc.y, boxH: 58, gap: 8 },
        );
      }
    }
  }
}

// Re-export the palette for any callers that use DEFAULT_PALETTE directly
import { DEFAULT_PALETTE } from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';
export { DEFAULT_PALETTE };

interface SignatureMarks {
  doctorStamp: Buffer | null;
  doctorSignature: Buffer | null;
  facilityStamp: Buffer | null;
}
