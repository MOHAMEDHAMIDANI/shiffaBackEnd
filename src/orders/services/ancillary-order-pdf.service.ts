import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import { DataSource } from 'typeorm';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as PDFDocument from 'pdfkit';
import { AncillaryOrderEntity } from '../entity/ancillary_order.entity';
import { UpdatePrescriptionPrintConfigDto } from 'src/prescription_print_config/dto/update-print-config.dto';
import { orderCanonical, shouldPrintQr, signatureState } from 'src/common/signing/canonical';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import {
  PrescriptionPrintConfigService,
  ResolvedPrintConfig,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ancillary_order_type, destination_mode } from 'src/common/enum/all.enum';
import { randomUUID } from 'crypto';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  PAGE_SIZES,
  buildThemeFromConfig,
  resolveLogoBuffer,
  resolveFontSet,
  san,
  calcAge,
  drawLetterhead,
  drawHeader,
  drawPatientBar,
  drawStampBlock,
  drawQrBlock,
  LayoutCtx,
  HeaderContext,
  DEFAULT_PALETTE,
} from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

// ── A5 page layout ────────────────────────────────────────────────────────────
const { width: PAGE_W, height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } =
  PAGE_SIZES.A5;

@Injectable()
export class AncillaryOrderPdfService {
  private readonly logger = new Logger(AncillaryOrderPdfService.name);

  constructor(
    private readonly qrService: QrBarcodeService,
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly configService: ConfigService,
    @Inject(PDF_LOGO_CACHE)
    private readonly logoCache: Map<string, Buffer>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Random token printed on paper orders (patient goes to any lab / center). Created on
   * the fly for older paper orders that have none. Null for orders sent inside Shiffa.
   */
  private async ensurePaperToken(order: AncillaryOrderEntity): Promise<string | null> {
    const paper = [destination_mode.EXTERNAL, destination_mode.PATIENT, destination_mode.PAPER_REFERRAL];
    if (!paper.includes(order.destinationMode as destination_mode)) return null;
    if (![ancillary_order_type.LAB, ancillary_order_type.RADIOLOGY].includes(order.type)) return null;
    if (!order.externalQrToken) {
      order.externalQrToken = randomUUID();
      await this.dataSource
        .getRepository(AncillaryOrderEntity)
        .update({ id: order.id }, { externalQrToken: order.externalQrToken });
    }
    return order.externalQrToken;
  }

  /**
   * @param order  saved order, or an unsaved in-memory one (live preview)
   * @param opts.printConfig  unsaved print settings to apply (live preview)
   */
  async generatePdf(
    order: AncillaryOrderEntity,
    detail?: any,
    opts: { printConfig?: Partial<UpdatePrescriptionPrintConfigDto> | null } = {},
  ): Promise<Buffer> {
    const requester = order.requester;
    const doctorId =
      order.visit?.doctorId ||
      (requester as any)?.doctor?.id ||
      order.requesterId;

    const config: ResolvedPrintConfig =
      await this.printConfigService.findEffectiveConfigWithOverride(
        doctorId,
        opts.printConfig,
      );

    const vis = config.fieldMap;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const clinic = order.visit?.clinic || (order as any).clinic;
    const fallbackPhone = await facilityMainPhone(this.dataSource, (order as any).clinicId ?? clinic?.id);
    const branch = order.visit?.branch || (order as any).branch;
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
        const isLab = order.type === ancillary_order_type.LAB;
        const isRad = order.type === ancillary_order_type.RADIOLOGY;

        const docTitleText = isLab
          ? "DEMANDE D'EXAMENS BIOLOGIQUES"
          : isRad
            ? "DEMANDE D'IMAGERIE MÉDICALE"
            : "DEMANDE D'EXAMEN ANCILLAIRE";

        const doc = embedFonts(new PDFDocument({
          size: [PAGE_W, PAGE_H],
          margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          bufferPages: true,
          autoFirstPage: true,
          info: {
            Title: `${docTitleText} - ${order.accessionNumber}`,
            Author: requester
              ? `Dr. ${requester.firstName} ${requester.lastName}`
              : 'Médecin',
            Subject: docTitleText,
          },
        }));

        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const doctorName = requester
          ? `Dr. ${san(requester.firstName)} ${san(requester.lastName)}`
          : 'Dr. Practitioner';
        const specialty =
          specialtyPractitioner((requester as any)?.doctor?.specialization) ||
          (requester as any)?.specialty ||
          'Médecine Générale';

        const clinicName = san(branch?.name || clinic?.name || 'CABINET MÉDICAL');
        const branchAddress = san(branch?.address || clinic?.address || '');
        const branchPhone = san(branch?.phoneNumber || fallbackPhone || '');

        let patientName = 'Patient(e)';
        if (order.patient) {
          patientName =
            `${order.patient.firstName || ''} ${order.patient.lastName || ''}`.trim();
        }
        patientName = san(patientName);

        let age: number | null = null;
        if (order.patient?.dateOfBirth) {
          age = calcAge(new Date(order.patient.dateOfBirth));
        }

        const headerCtx: HeaderContext = {
          clinicName,
          contactLine: [
            branchAddress,
            branchPhone ? `Tél : ${branchPhone}` : '',
          ]
            .filter(Boolean)
            .join('  ·  '),
          doctorLine: `${doctorName}  ·  ${san(specialty)}`,
          ordreNumber: (requester as any)?.doctor?.ordreNumber ?? null,
        };

        // ── 0. Letterhead background ─────────────────────────────────────────
        if (letterheadBuffer) {
          drawLetterhead(doc, letterheadBuffer, PAGE_W, PAGE_H, this.logger);
        }

        // ── 1. HEADER ────────────────────────────────────────────────────────
        if (vis.header !== false) {
          await drawHeader(doc, layout, theme, headerCtx, logoBuffer, config, this.logger);
        }

        // ── 2. PATIENT BAR ───────────────────────────────────────────────────
        if (vis.patientBar !== false) {
          const metaRight = [
            age !== null ? `${age} ans` : null,
            order.patient?.gender ? `Sexe: ${order.patient.gender}` : null,
          ]
            .filter(Boolean)
            .join('  ·  ');

          drawPatientBar(doc, layout, theme, {
            patientName,
            rightInfo: metaRight || undefined,
            barHeight: 24,
          });
        }

        // ── 3. DOCUMENT TITLE & ORDER REF BANNER ────────────────────────────
        const titleH = 22;
        const titleY = doc.y;

        doc
          .roundedRect(MARGIN, titleY, CONTENT_W, titleH, 5)
          .fillAndStroke(theme.accentLight, theme.accentMid);

        doc
          .fillColor(theme.accent)
          .fontSize(10)
          .font(fonts.bold)
          .text(docTitleText, MARGIN, titleY + 6, {
            align: 'center',
            width: CONTENT_W,
          });

        doc.y = titleY + titleH + 8;

        // Accession & Metadata sub-bar
        const metaBoxY = doc.y;
        const metaBoxH = 18;
        doc.rect(MARGIN, metaBoxY, CONTENT_W, metaBoxH).fill('#F8FAFC');

        const orderDateStr = format(
          order.createdAt || new Date(),
          'dd MMMM yyyy',
          { locale: fr },
        );
        const priorityStr = order.priority
          ? `Priorité : ${order.priority}`
          : 'Priorité : Normale';
        const accessStr = `N° Demande : ${order.accessionNumber}`;

        doc
          .fillColor(DEFAULT_PALETTE.textMuted)
          .fontSize(7.5)
          .font(fonts.regular)
          .text(accessStr, MARGIN + 8, metaBoxY + 5);

        doc
          .fillColor(DEFAULT_PALETTE.textMuted)
          .fontSize(7.5)
          .font(fonts.regular)
          .text(
            `Date : ${orderDateStr}   ·   ${priorityStr}`,
            MARGIN + 8,
            metaBoxY + 5,
            { align: 'right', width: CONTENT_W - 16 },
          );

        doc.y = metaBoxY + metaBoxH + 12;

        // ── 4. ORDERED ITEMS DETAILS ─────────────────────────────────────────
        doc
          .fillColor(DEFAULT_PALETTE.textDark)
          .fontSize(9.5)
          .font(fonts.bold)
          .text('EXAMENS & PRESTATIONS DEMANDÉS :', MARGIN + 4, doc.y);
        doc.y += 6;

        if (isLab) {
          const tests =
            detail?.requestedTests ||
            (order as any).labDetail?.requestedTests ||
            [];
          if (Array.isArray(tests) && tests.length > 0) {
            for (const t of tests) {
              const testTitle =
                typeof t === 'string'
                  ? t
                  : t.testName || t.name || JSON.stringify(t);
              const testCode = t.testCode ? ` [${t.testCode}]` : '';
              const testCat = t.category ? ` (${t.category})` : '';

              doc
                .fillColor(DEFAULT_PALETTE.textDark)
                .fontSize(9)
                .font(fonts.bold)
                .text(
                  `• ${san(testTitle)}${san(testCode)}${san(testCat)}`,
                  MARGIN + 12,
                  doc.y,
                );
              doc.y += 4;
            }
          } else {
            doc
              .fillColor(DEFAULT_PALETTE.textDark)
              .fontSize(9)
              .font(fonts.regular)
              .text(
                `• ${san(order.clinicalIndication || 'Bilan Biologique Complet')}`,
                MARGIN + 12,
                doc.y,
              );
            doc.y += 4;
          }

          const specimen =
            detail?.specimenType || (order as any).labDetail?.specimenType;
          const fasting =
            detail?.fastingRequired ||
            (order as any).labDetail?.fastingRequired;
          const notesArr = [
            specimen ? `Échantillon: ${specimen}` : null,
            fasting ? 'À JEUN REQUIS' : null,
          ].filter(Boolean);

          if (notesArr.length > 0) {
            doc.y += 4;
            doc
              .fillColor(DEFAULT_PALETTE.textMuted)
              .fontSize(8)
              .font(fonts.italic)
              .text(
                `Consignes prélèvement : ${notesArr.join('  ·  ')}`,
                MARGIN + 12,
                doc.y,
              );
            doc.y += 6;
          }
        } else if (isRad) {
          const modality =
            detail?.modality ||
            (order as any).radiologyDetail?.modality ||
            'RADIO';
          const bodyRegion =
            detail?.bodyRegion ||
            (order as any).radiologyDetail?.bodyRegion ||
            '';
          const laterality =
            detail?.laterality || (order as any).radiologyDetail?.laterality;
          const contrast =
            detail?.contrastRequired ||
            (order as any).radiologyDetail?.contrastRequired;

          const examLine = [
            modality,
            bodyRegion ? `— ${bodyRegion}` : null,
            laterality ? `(${laterality})` : null,
          ]
            .filter(Boolean)
            .join(' ');

          doc
            .fillColor(DEFAULT_PALETTE.textDark)
            .fontSize(9.5)
            .font(fonts.bold)
            .text(`• ${san(examLine)}`, MARGIN + 12, doc.y);
          doc.y += 6;

          if (contrast) {
            doc
              .fillColor('#C2410C')
              .fontSize(8)
              .font(fonts.bold)
              .text(
                '• Injection de produit de contraste requise',
                MARGIN + 16,
                doc.y,
              );
            doc.y += 4;
          }
        } else {
          doc
            .fillColor(DEFAULT_PALETTE.textDark)
            .fontSize(9)
            .font(fonts.regular)
            .text(
              `• Demande d'examen : ${san(order.accessionNumber)}`,
              MARGIN + 12,
              doc.y,
            );
          doc.y += 4;
        }

        // ── 5. CLINICAL INDICATION / INSTRUCTIONS ───────────────────────────
        // For the reader (radiologist / biologist). Older imaging orders kept it in the detail.
        const clinicalText = order.clinicalIndication || (detail as any)?.clinicalHistorySummary || '';
        if (clinicalText) {
          doc.y += 10;
          doc
            .fillColor(theme.accent)
            .fontSize(8.5)
            .font(fonts.bold)
            .text(
              'Renseignements cliniques & Renseignements médicaux :',
              MARGIN + 4,
              doc.y,
            );
          doc.y += 4;
          doc
            .fillColor(DEFAULT_PALETTE.textDark)
            .fontSize(8.5)
            .font(fonts.regular)
            .lineGap(3)
            .text(san(clinicalText), MARGIN + 12, doc.y, {
              width: CONTENT_W - 16,
            });
          doc.lineGap(0);
          doc.y += 6;
        }

        if (order.specialInstructions) {
          doc.y += 4;
          doc
            .fillColor('#D97706')
            .fontSize(8)
            .font(fonts.bold)
            .text(
              `Note / Instructions particulières : ${san(order.specialInstructions)}`,
              MARGIN + 12,
              doc.y,
              { width: CONTENT_W - 16 },
            );
          doc.y += 6;
        }

        // ── 6. STAMP & QR BLOCK ──────────────────────────────────────────────
        // A fixed bottom band (QR codes left, stamp right). pdfkit must never break a page
        // by itself here: the bottom margin is lifted while the band is drawn, and a page is
        // added on purpose only when the body already reaches the band.
        if (vis.signature !== false) {
          const STAMP_H = 55;
          const QR = 46;
          const bandY = PAGE_H - MARGIN - STAMP_H - 12;
          if (doc.y + 12 > bandY) doc.addPage();
          const stampBoxY = bandY;
          doc.lineGap(0);
          const savedBottom = doc.page.margins.bottom;
          doc.page.margins.bottom = 0;

          let nextX = MARGIN;
          // Verification QR: signed (or pre-signing legacy) orders, as always.
          if (vis.qrCode !== false && order.id && shouldPrintQr(order, orderCanonical(order, detail))) {
            const qrContent = `${frontendUrl}/verify/order/${order.qrToken || order.accessionNumber || order.id}`;
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
              drawQrBlock(doc, layout, qrBuffer, stampBoxY, 'Vérifiable en ligne', QR, nextX);
              nextX += QR + 12;
            } catch {
              /* optional fallback */
            }
          }
          // Paper order (patient goes to any lab / imaging center): a second QR opens the
          // result-deposit portal; an outside facility uploads the result to the doctor and
          // the patient. Random token, never the accession number.
          const paperToken = order.id ? await this.ensurePaperToken(order) : null;
          if (paperToken && vis.qrCode !== false) {
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(`${frontendUrl}/r/${paperToken}`);
              drawQrBlock(doc, layout, qrBuffer, stampBoxY, 'Déposer le résultat', QR, nextX);
              const textX = nextX + QR + 8;
              const stampLeft = PAGE_W - MARGIN - 150;
              const textW = Math.max(50, stampLeft - 8 - textX);
              const savedY = doc.y;
              doc
                .fillColor('#1E3A8A')
                .fontSize(6.5)
                .font(fonts.bold)
                .text('Labo / imagerie : scannez pour déposer le résultat (transmis au médecin et au patient).', textX, stampBoxY + 2, {
                  width: textW,
                  height: QR + 8,
                  ellipsis: true,
                });
              doc.y = savedY;
            } catch {
              /* optional fallback */
            }
          }

          drawStampBlock(doc, layout, theme, {
            signature: order.id && signatureState(order, orderCanonical(order, detail)) === 'SIGNED' ? { signedAt: order.signedAt! } : null,
            stampBoxY,
            twoBoxes: false,
            boxH: STAMP_H,
            primaryLabel: 'Cachet et signature du médecin',
            primaryBottomText: doctorName,
          });
          doc.page.margins.bottom = savedBottom;
        }

        doc.end();
      } catch (err) {
        this.logger.error(
          `Ancillary Order PDF generation failed: ${(err as Error).message}`,
        );
        reject(err);
      }
    });
  }
}
