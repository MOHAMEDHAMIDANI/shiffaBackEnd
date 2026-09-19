import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as PDFDocument from 'pdfkit';
import * as fs from 'fs';
import { AncillaryOrderEntity } from '../entity/ancillary_order.entity';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import {
  PrescriptionPrintConfigService,
  ResolvedPrintConfig,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ancillary_order_type } from 'src/common/enum/all.enum';

// ─── A5 Layout Constants (Identical to Prescription / Letter PDF) ────────────
const PAGE_W = 419.53; // A5 width in pt
const PAGE_H = 595.28; // A5 height in pt
const MARGIN = 32;
const CONTENT_W = PAGE_W - MARGIN * 2; // 355.53 pt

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
export class AncillaryOrderPdfService {
  private readonly logger = new Logger(AncillaryOrderPdfService.name);
  private readonly logoCache = new Map<string, Buffer>();

  constructor(
    private readonly qrService: QrBarcodeService,
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly configService: ConfigService,
  ) {}

  private san(text: string | null | undefined): string {
    if (!text) return '';
    return String(text).replace(/[^\x00-\x7F\u00C0-\u024F]/g, '?');
  }

  private calcAge(dob: Date): number {
    const now = new Date();
    let years = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) years--;
    return years;
  }

  private async resolveLogoBuffer(url: string): Promise<Buffer | null> {
    if (!url) return null;
    if (this.logoCache.has(url)) return this.logoCache.get(url)!;
    try {
      if (fs.existsSync(url)) {
        const buf = await fs.promises.readFile(url);
        this.logoCache.set(url, buf);
        return buf;
      }
      let fetchUrl = url;
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        const base =
          process.env.STORAGE_PUBLIC_BASE_URL ||
          process.env.STORAGE_ENDPOINT ||
          'http://localhost:9000';
        fetchUrl = `${base.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;
      }
      const resp = await fetch(fetchUrl, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      this.logoCache.set(url, buf);
      return buf;
    } catch (e) {
      this.logger.warn(
        `Failed to resolve logo for order: ${(e as Error).message}`,
      );
      return null;
    }
  }

  async generatePdf(
    order: AncillaryOrderEntity,
    detail?: any,
  ): Promise<Buffer> {
    const requester = order.requester;
    const doctorId = order.requesterId || (requester as any)?.doctor?.id;

    const config: ResolvedPrintConfig = doctorId
      ? await this.printConfigService.findEffectiveConfig(doctorId)
      : DEFAULT_PRINT_CONFIG;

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

    const clinic = order.visit?.clinic || (order as any).clinic;
    const branch = order.visit?.branch || (order as any).branch;
    const logoUrl = branch?.logoImageUrl || clinic?.logoImageUrl;

    let logoBuffer: Buffer | null = null;
    if (config.showLogo !== false && logoUrl) {
      logoBuffer = await this.resolveLogoBuffer(logoUrl);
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

        const doc = new PDFDocument({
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
        });

        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const doctorName = requester
          ? `Dr. ${this.san(requester.firstName)} ${this.san(requester.lastName)}`
          : 'Dr. Practitioner';
        const specialty =
          (requester as any)?.doctor?.specialization ||
          (requester as any)?.specialty ||
          'Médecine Générale';

        const clinicName = this.san(
          branch?.name || clinic?.name || 'CABINET MÉDICAL',
        );
        const branchAddress = this.san(
          branch?.address || clinic?.address || '',
        );
        const branchPhone = this.san(
          branch?.phoneNumber || clinic?.phone || '',
        );

        let patientName = 'Patient(e)';
        if (order.patient) {
          patientName =
            `${order.patient.firstName || ''} ${order.patient.lastName || ''}`.trim();
        }
        patientName = this.san(patientName);

        let age: number | null = null;
        if (order.patient?.dateOfBirth) {
          age = this.calcAge(new Date(order.patient.dateOfBirth));
        }

        // ── 1. HEADER (Prescription style) ──────────────────────────────────
        if (vis.header !== false) {
          const startY = doc.y;
          const logoW = 55;
          const logoH = 38;
          const logoX = MARGIN + CONTENT_W - logoW;
          const textW = logoBuffer ? CONTENT_W - logoW - 10 : CONTENT_W;

          doc
            .fillColor(C.textDark)
            .fontSize(12)
            .font('Helvetica-Bold')
            .text(clinicName, MARGIN, startY, { width: textW });

          const contactLine = [
            branchAddress,
            branchPhone ? `Tél : ${branchPhone}` : '',
          ]
            .filter(Boolean)
            .join('  ·  ');
          if (contactLine) {
            doc
              .fillColor(C.textMuted)
              .fontSize(7.5)
              .font('Helvetica')
              .text(contactLine, MARGIN, doc.y + 1, { width: textW });
          }

          doc
            .fillColor(C.textDark)
            .fontSize(10.5)
            .font('Helvetica-Bold')
            .text(
              `${doctorName}  ·  ${this.san(specialty)}`,
              MARGIN,
              doc.y + 2,
              {
                width: textW,
              },
            );

          const ordreNumber = (requester as any)?.doctor?.ordreNumber;
          if (ordreNumber) {
            const pillTxt = `N° Ordre : ${this.san(ordreNumber)}`;
            doc.fontSize(7.5).font('Helvetica');
            const pillW = doc.widthOfString(pillTxt) + 14;
            const pillH = 13;
            const pillY = doc.y + 3;
            doc
              .roundedRect(MARGIN, pillY, pillW, pillH, 6)
              .fillAndStroke(theme.accentLight, theme.accentMid);
            doc
              .fillColor(theme.accent)
              .fontSize(7.5)
              .font('Helvetica')
              .text(pillTxt, MARGIN + 7, pillY + 2.5, { width: pillW - 14 });
            doc.y = pillY + pillH;
          }

          if (logoBuffer) {
            try {
              doc.image(logoBuffer, logoX, startY + 2, {
                width: logoW,
                height: logoH,
                fit: [logoW, logoH],
                align: 'center',
                valign: 'center',
              });
            } catch (e) {
              this.logger.warn(`Failed to draw logo: ${(e as Error).message}`);
            }
          }

          doc.y = Math.max(doc.y, startY + (logoBuffer ? logoH : 0)) + 8;

          doc
            .moveTo(MARGIN, doc.y)
            .lineTo(MARGIN + CONTENT_W, doc.y)
            .lineWidth(1)
            .strokeColor(theme.accentMid)
            .stroke();

          doc.y += 8;
        }

        // ── 2. PATIENT BAR (Prescription style) ─────────────────────────────
        if (vis.patientBar !== false) {
          const barH = 24;
          const barY = doc.y;

          doc.rect(MARGIN, barY, CONTENT_W, barH).fill(theme.accentLight);
          doc.rect(MARGIN, barY, 3, barH).fill(theme.accent);

          const centerY = barY + barH / 2;

          doc
            .fillColor(theme.accent)
            .fontSize(8.5)
            .font('Helvetica-Bold')
            .text(`Patient(e) : ${patientName}`, MARGIN + 10, centerY - 4, {
              baseline: 'middle',
            });

          const metaRight = [
            age !== null ? `${age} ans` : null,
            order.patient?.gender ? `Sexe: ${order.patient.gender}` : null,
          ]
            .filter(Boolean)
            .join('  ·  ');

          if (metaRight) {
            doc
              .fillColor(theme.accent)
              .fontSize(8.5)
              .font('Helvetica-Bold')
              .text(metaRight, MARGIN, centerY - 4, {
                align: 'right',
                width: CONTENT_W - 10,
                baseline: 'middle',
              });
          }

          doc.y = barY + barH + 10;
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
          .font('Helvetica-Bold')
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
          .fillColor(C.textMuted)
          .fontSize(7.5)
          .font('Helvetica')
          .text(accessStr, MARGIN + 8, metaBoxY + 5);

        doc
          .fillColor(C.textMuted)
          .fontSize(7.5)
          .font('Helvetica')
          .text(
            `Date : ${orderDateStr}   ·   ${priorityStr}`,
            MARGIN + 8,
            metaBoxY + 5,
            {
              align: 'right',
              width: CONTENT_W - 16,
            },
          );

        doc.y = metaBoxY + metaBoxH + 12;

        // ── 4. ORDERED ITEMS DETAILS ─────────────────────────────────────────
        doc
          .fillColor(C.textDark)
          .fontSize(9.5)
          .font('Helvetica-Bold')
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
                .fillColor(C.textDark)
                .fontSize(9)
                .font('Helvetica-Bold')
                .text(
                  `• ${this.san(testTitle)}${this.san(testCode)}${this.san(testCat)}`,
                  MARGIN + 12,
                  doc.y,
                );
              doc.y += 4;
            }
          } else {
            doc
              .fillColor(C.textDark)
              .fontSize(9)
              .font('Helvetica')
              .text(
                `• ${this.san(order.clinicalIndication || 'Bilan Biologique Complet')}`,
                MARGIN + 12,
                doc.y,
              );
            doc.y += 4;
          }

          // Specimen or Fasting note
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
              .fillColor(C.textMuted)
              .fontSize(8)
              .font('Helvetica-Oblique')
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
            .fillColor(C.textDark)
            .fontSize(9.5)
            .font('Helvetica-Bold')
            .text(`• ${this.san(examLine)}`, MARGIN + 12, doc.y);
          doc.y += 6;

          if (contrast) {
            doc
              .fillColor('#C2410C')
              .fontSize(8)
              .font('Helvetica-Bold')
              .text(
                '• Injection de produit de contraste requise',
                MARGIN + 16,
                doc.y,
              );
            doc.y += 4;
          }
        } else {
          doc
            .fillColor(C.textDark)
            .fontSize(9)
            .font('Helvetica')
            .text(
              `• Demande d'examen : ${this.san(order.accessionNumber)}`,
              MARGIN + 12,
              doc.y,
            );
          doc.y += 4;
        }

        // ── 5. CLINICAL INDICATION / INSTRUCTIONS ────────────────────────────
        if (order.clinicalIndication) {
          doc.y += 10;
          doc
            .fillColor(theme.accent)
            .fontSize(8.5)
            .font('Helvetica-Bold')
            .text(
              'Renseignements cliniques & Renseignements médicaux :',
              MARGIN + 4,
              doc.y,
            );
          doc.y += 4;
          doc
            .fillColor(C.textDark)
            .fontSize(8.5)
            .font('Helvetica')
            .lineGap(3)
            .text(this.san(order.clinicalIndication), MARGIN + 12, doc.y, {
              width: CONTENT_W - 16,
            });
          doc.y += 6;
        }

        if (order.specialInstructions) {
          doc.y += 4;
          doc
            .fillColor('#D97706')
            .fontSize(8)
            .font('Helvetica-Bold')
            .text(
              `Note / Instructions particulières : ${this.san(order.specialInstructions)}`,
              MARGIN + 12,
              doc.y,
              {
                width: CONTENT_W - 16,
              },
            );
          doc.y += 6;
        }

        // ── 6. BOTTOM STAMP & SIGNATURE BLOCK (Identical to Letter/Prescription) ─
        if (vis.signature !== false) {
          const STAMP_W = 150;
          const STAMP_H = 55;
          const stampBoxY = Math.max(
            doc.y + 16,
            PAGE_H - MARGIN - STAMP_H - 12,
          );
          const stampX = MARGIN + CONTENT_W - STAMP_W;

          // QR Code in bottom-left if enabled
          if (vis.qrCode !== false) {
            const qrContent = `${frontendUrl}/verify/order/${order.qrToken || order.accessionNumber || order.id}`;
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
              const qrSize = 48;
              doc.image(qrBuffer, MARGIN, stampBoxY, {
                width: qrSize,
                height: qrSize,
              });
              doc
                .fillColor(C.textLight)
                .fontSize(6)
                .font('Helvetica')
                .text(
                  'Vérifiable en ligne',
                  MARGIN - 2,
                  stampBoxY + qrSize + 2,
                  {
                    width: qrSize + 4,
                    align: 'center',
                  },
                );
            } catch {
              /* optional fallback */
            }
          }

          // Doctor stamp box on bottom-right
          doc
            .roundedRect(stampX, stampBoxY, STAMP_W, STAMP_H, 4)
            .lineWidth(0.8)
            .strokeColor(C.stampBorder)
            .stroke();

          doc
            .fillColor(C.textLight)
            .fontSize(7.5)
            .font('Helvetica')
            .text('Cachet et signature du médecin', stampX, stampBoxY + 6, {
              width: STAMP_W,
              align: 'center',
            });

          doc
            .fillColor(theme.accent)
            .fontSize(8)
            .font('Helvetica-Bold')
            .text(doctorName, stampX, stampBoxY + STAMP_H - 16, {
              width: STAMP_W,
              align: 'center',
            });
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
