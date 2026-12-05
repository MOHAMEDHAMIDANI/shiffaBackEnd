import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import { DataSource } from 'typeorm';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as PDFDocument from 'pdfkit';
import { VisitLetterEntity } from '../entity/visit_letter.entity';
import { UpdatePrescriptionPrintConfigDto } from 'src/prescription_print_config/dto/update-print-config.dto';
import { letterCanonical, shouldPrintQr, signatureState } from 'src/common/signing/canonical';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import {
  PrescriptionPrintConfigService,
  ResolvedPrintConfig,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  PAGE_SIZES,
  buildThemeFromConfig,
  resolveLogoBuffer,
  resolveFontSet,
  san,
  hasValue,
  calcAge,
  drawLetterhead,
  drawHeader,
  drawPatientBar,
  drawStampBlock,
  drawQrBlock,
  drawFooter,
  LayoutCtx,
  HeaderContext,
  DEFAULT_PALETTE,
} from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

// ── A5 page layout ────────────────────────────────────────────────────────────
const { width: PAGE_W, height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } =
  PAGE_SIZES.A5;

@Injectable()
export class VisitLetterPdfService {
  private readonly logger = new Logger(VisitLetterPdfService.name);

  constructor(
    private readonly qrService: QrBarcodeService,
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly configService: ConfigService,
    @Inject(PDF_LOGO_CACHE)
    private readonly logoCache: Map<string, Buffer>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * @param letter  saved letter, or an unsaved in-memory one (live preview)
   * @param opts.printConfig  unsaved print settings to apply (live preview)
   */
  async generatePdf(
    letter: VisitLetterEntity,
    opts: { printConfig?: Partial<UpdatePrescriptionPrintConfigDto> | null } = {},
  ): Promise<Buffer> {
    const doctorId = letter.doctorId || letter.doctor?.id;
    const config: ResolvedPrintConfig =
      await this.printConfigService.findEffectiveConfigWithOverride(
        doctorId,
        opts.printConfig,
      );

    const vis = config.fieldMap;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const clinic = letter.visit?.clinic || (letter as any).clinic;
    const fallbackPhone = await facilityMainPhone(this.dataSource, clinic?.id);
    const branch = letter.visit?.branch || letter.doctor?.primaryBranch;
    const logoUrl =
      config.logoUrl || branch?.logoImageUrl || clinic?.logoImageUrl;
    let logoBuffer: Buffer | null = null;
    if (config.showLogo !== false && logoUrl) {
      logoBuffer = await resolveLogoBuffer(logoUrl, this.logoCache, this.logger);
    }

    let letterheadBuffer: Buffer | null = null;
    if (config.letterheadImageUrl) {
      letterheadBuffer = await resolveLogoBuffer(
        config.letterheadImageUrl,
        this.logoCache,
        this.logger,
      );
    }

    const frontendUrl =
      this.configService.get('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3001';

    return new Promise(async (resolve, reject) => {
      try {
        const doc = embedFonts(new PDFDocument({
          size: [PAGE_W, PAGE_H],
          margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          bufferPages: true,
          autoFirstPage: true,
          info: {
            Title: letter.title || 'Certificat Médical',
            Author: letter.doctor?.user
              ? `Dr. ${letter.doctor.user.firstName} ${letter.doctor.user.lastName}`
              : 'Médecin',
            Subject: letter.title,
          },
        }));

        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const doctorName = letter.doctor?.user
          ? `Dr. ${san(letter.doctor.user.firstName)} ${san(letter.doctor.user.lastName)}`
          : 'Docteur';
        const specialty =
          specialtyPractitioner(letter.doctor?.specialization) ||
          (letter.doctor as any)?.specialty ||
          'Médecin';

        let patientName = 'Patient(e)';
        if (letter.patient) {
          patientName =
            `${letter.patient.firstName || ''} ${letter.patient.lastName || ''}`.trim();
        }
        patientName = san(patientName);

        let age: number | null = null;
        if (letter.patient?.dateOfBirth) {
          age = calcAge(new Date(letter.patient.dateOfBirth));
        }

        const clinicName = san(
          (letter.visit?.branch as any)?.name ||
            clinic?.name ||
            'CABINET MÉDICAL',
        );
        const branchAddress = san(
          letter.visit?.branch?.address ||
            letter.doctor?.primaryBranch?.address ||
            (clinic as any)?.address ||
            clinic?.description ||
            '',
        );
        const branchPhone = san(
          letter.visit?.branch?.phoneNumber || fallbackPhone || '',
        );

        const headerCtx: HeaderContext = {
          clinicName,
          contactLine: [
            branchAddress,
            branchPhone ? `Tél : ${branchPhone}` : '',
          ]
            .filter(Boolean)
            .join('  ·  '),
          doctorLine: `${doctorName}  ·  ${san(specialty)}`,
          ordreNumber: letter.doctor?.ordreNumber ?? null,
        };

        // ── 0. Letterhead background ─────────────────────────────────────────
        if (letterheadBuffer) {
          drawLetterhead(doc, letterheadBuffer, PAGE_W, PAGE_H, this.logger);
        }

        // ── 1. HEADER ────────────────────────────────────────────────────────
        if (vis.header) {
          await drawHeader(doc, layout, theme, headerCtx, logoBuffer, config, this.logger);
        }

        // ── 2. PATIENT BAR ───────────────────────────────────────────────────
        if (vis.patientBar) {
          const rightInfo = age !== null ? `Âge : ${age} ans` : undefined;
          drawPatientBar(doc, layout, theme, {
            patientName,
            rightInfo,
            barHeight: 24,
          });
        }

        // ── 3. DOCUMENT TITLE ────────────────────────────────────────────────
        const docTitle = san((letter.title || 'CERTIFICAT MÉDICAL').toUpperCase());
        const titleH = 24;
        const titleY = doc.y;

        doc
          .roundedRect(MARGIN, titleY, CONTENT_W, titleH, 6)
          .fillAndStroke(theme.accentLight, theme.accentMid);

        doc
          .fillColor(theme.accent)
          .fontSize(10.5)
          .font(fonts.bold)
          .text(docTitle, MARGIN, titleY + 7, {
            align: 'center',
            width: CONTENT_W,
          });

        doc.y = titleY + titleH + 16;

        // ── 4. DOCUMENT BODY ─────────────────────────────────────────────────
        const cleanBody = san(letter.body || '').trim();
        doc
          .fillColor(DEFAULT_PALETTE.textDark)
          .fontSize(10)
          .font(fonts.regular)
          .lineGap(5)
          .text(cleanBody, MARGIN + 4, doc.y, {
            width: CONTENT_W - 8,
            align: 'justify',
          });

        doc.y += 16;

        // ── 5. SIGNATURE & STAMP BLOCK ───────────────────────────────────────
        const totalFooterSpace =
          (vis.signature ? 80 : 0) + (vis.footer ? 35 : 0);
        const minFooterY = PAGE_H - MARGIN - totalFooterSpace;

        if (doc.y > minFooterY) {
          doc.addPage();
          doc.y = MARGIN + 10;
        } else {
          doc.y = Math.max(doc.y, minFooterY);
        }

        if (vis.signature) {
          const commune =
            letter.visit?.branch?.commune ||
            letter.doctor?.primaryBranch?.commune ||
            (clinic as any)?.address ||
            '';
          const faitA = hasValue(commune) ? commune : '';
          const dateStr = format(
            letter.createdAt || new Date(),
            'dd MMMM yyyy',
            { locale: fr },
          );

          const metaY = doc.y;
          const faitText = `Fait à : ${faitA ? san(faitA) + ', le ' : 'Le '}${dateStr}`;
          doc
            .fillColor(DEFAULT_PALETTE.textDark)
            .fontSize(8.5)
            .font(fonts.regular)
            .text(faitText, MARGIN, metaY);

          doc.y = metaY + 14;

          const stampBoxY = doc.y;

          // Verification QR only on signed (or pre-signing legacy) letters.
          if (
            vis.qrCode !== false &&
            letter.id &&
            shouldPrintQr(letter, letterCanonical(letter))
          ) {
            const qrContent = `${frontendUrl}/verify/letter/${letter.qrToken || letter.id}`;
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
              drawQrBlock(doc, layout, qrBuffer, stampBoxY, 'Vérifiable en ligne', 52);
            } catch {
              /* optional fallback */
            }
          }

          drawStampBlock(doc, layout, theme, {
            signature: letter.id && signatureState(letter, letterCanonical(letter)) === 'SIGNED' ? { signedAt: letter.signedAt! } : null,
            stampBoxY,
            twoBoxes: false,
            boxH: 55,
            primaryLabel: 'Cachet et signature du médecin',
            primaryBottomText: doctorName,
          });
        }

        // ── 6. FOOTER ────────────────────────────────────────────────────────
        if (vis.footer) {
          const footerTop = PAGE_H - 28 - 30;
          if (doc.y < footerTop) doc.y = footerTop;
          drawFooter(doc, layout, {
            refText:
              letter.qrToken ||
              (letter.id ? `LET-${letter.id.slice(0, 8).toUpperCase()}` : 'APERÇU'),
            customText: hasValue(config.footerText) ? san(config.footerText!) : undefined,
          });
        }

        doc.end();
      } catch (err) {
        this.logger.error(
          `Letter PDF generation failed: ${(err as Error).message}`,
        );
        reject(err);
      }
    });
  }
}
