import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as PDFDocument from 'pdfkit';
import * as fs from 'fs';
import { VisitLetterEntity } from '../entity/visit_letter.entity';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import {
  PrescriptionPrintConfigService,
  ResolvedPrintConfig,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';

// ─── A5 Layout Constants (Identical to PrescriptionPdfService) ───────────────
const PAGE_W = 419.53; // A5 width in points
const PAGE_H = 595.28; // A5 height in points
const MARGIN = 32;
const CONTENT_W = PAGE_W - MARGIN * 2;

const hasValue = (v: string | null | undefined): v is string =>
  typeof v === 'string' && v.trim().length > 0;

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
export class VisitLetterPdfService {
  private readonly logger = new Logger(VisitLetterPdfService.name);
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
    if (this.logoCache.has(url)) {
      return this.logoCache.get(url)!;
    }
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
    } catch (err) {
      this.logger.warn(
        `Failed to resolve logo for letter: ${(err as Error).message}`,
      );
      return null;
    }
  }

  async generatePdf(letter: VisitLetterEntity): Promise<Buffer> {
    const doctorId = letter.doctorId || letter.doctor?.id;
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

    const clinic = letter.visit?.clinic || (letter as any).clinic;
    const branch = letter.visit?.branch || letter.doctor?.primaryBranch;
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
        const doc = new PDFDocument({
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
        });

        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const doctorName = letter.doctor?.user
          ? `Dr. ${this.san(letter.doctor.user.firstName)} ${this.san(letter.doctor.user.lastName)}`
          : 'Docteur';
        const specialty =
          letter.doctor?.specialization ||
          (letter.doctor as any)?.specialty ||
          'Médecin';

        let patientName = 'Patient(e)';
        if (letter.patient) {
          patientName =
            `${letter.patient.firstName || ''} ${letter.patient.lastName || ''}`.trim();
        }
        patientName = this.san(patientName);

        let age: number | null = null;
        if (letter.patient?.dateOfBirth) {
          age = this.calcAge(new Date(letter.patient.dateOfBirth));
        }

        const clinicName = this.san(
          (letter.visit?.branch as any)?.name ||
            clinic?.name ||
            'CABINET MÉDICAL',
        );
        const branchAddress = this.san(
          letter.visit?.branch?.address ||
            letter.doctor?.primaryBranch?.address ||
            (clinic as any)?.address ||
            clinic?.description ||
            '',
        );
        const branchPhone = this.san(
          letter.visit?.branch?.phoneNumber || (clinic as any)?.phone || '',
        );

        // ── 1. HEADER (Identical structure to Prescription PDF) ─────────────────
        if (vis.header) {
          const startY = doc.y;
          const logoW = 55;
          const logoH = 38;
          const logoX = MARGIN + CONTENT_W - logoW;
          const logoY = startY + 2;
          const textW = CONTENT_W - logoW - 10;

          // Clinic Name
          doc
            .fillColor(C.textDark)
            .fontSize(12)
            .font('Helvetica-Bold')
            .text(clinicName, MARGIN, startY, { width: textW });

          // Contact line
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

          // Doctor name & specialty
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

          // Ordre No. Pill
          const ordreNumber = letter.doctor?.ordreNumber;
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

          doc.y = Math.max(doc.y, startY + logoH) + 8;

          // Draw Logo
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
              this.logger.warn(
                `Failed to draw logo PDF: ${(e as Error).message}`,
              );
            }
          }

          // Accent colored divider line
          doc
            .moveTo(MARGIN, doc.y)
            .lineTo(MARGIN + CONTENT_W, doc.y)
            .lineWidth(1)
            .strokeColor(theme.accentMid)
            .stroke();

          doc.y += 8;
        }

        // ── 2. PATIENT BAR (Identical to Prescription PDF) ──────────────────────
        if (vis.patientBar) {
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

          if (age !== null) {
            doc
              .fillColor(theme.accent)
              .fontSize(8.5)
              .font('Helvetica-Bold')
              .text(`Âge : ${age} ans`, MARGIN, centerY - 4, {
                align: 'right',
                width: CONTENT_W - 10,
                baseline: 'middle',
              });
          }

          doc.y = barY + barH + 12;
        }

        // ── 3. DOCUMENT TITLE ──────────────────────────────────────────────────
        const docTitle = this.san(
          (letter.title || 'CERTIFICAT MÉDICAL').toUpperCase(),
        );
        const titleH = 24;
        const titleY = doc.y;

        doc
          .roundedRect(MARGIN, titleY, CONTENT_W, titleH, 6)
          .fillAndStroke(theme.accentLight, theme.accentMid);

        doc
          .fillColor(theme.accent)
          .fontSize(10.5)
          .font('Helvetica-Bold')
          .text(docTitle, MARGIN, titleY + 7, {
            align: 'center',
            width: CONTENT_W,
          });

        doc.y = titleY + titleH + 16;

        // ── 4. DOCUMENT BODY ───────────────────────────────────────────────────
        const cleanBody = this.san(letter.body || '').trim();
        doc
          .fillColor(C.textDark)
          .fontSize(10)
          .font('Helvetica')
          .lineGap(5)
          .text(cleanBody, MARGIN + 4, doc.y, {
            width: CONTENT_W - 8,
            align: 'justify',
          });

        doc.y += 16;

        // ── 5. SIGNATURE & STAMP BLOCK ─────────────────────────────────────────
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
            {
              locale: fr,
            },
          );

          const metaY = doc.y;
          const faitText = `Fait à : ${faitA ? this.san(faitA) + ', le ' : 'Le '}${dateStr}`;
          doc
            .fillColor(C.textDark)
            .fontSize(8.5)
            .font('Helvetica')
            .text(faitText, MARGIN, metaY);

          doc.y = metaY + 14;

          const stampBoxY = doc.y;
          const STAMP_W = 150;
          const STAMP_H = 55;
          const stampX = MARGIN + CONTENT_W - STAMP_W;

          // QR Code in bottom-left if enabled
          if (vis.qrCode !== false) {
            const qrContent = `${frontendUrl}/verify/letter/${letter.qrToken || letter.id}`;
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
              const qrSize = 52;
              doc.image(qrBuffer, MARGIN, stampBoxY, {
                width: qrSize,
                height: qrSize,
              });
              doc
                .fillColor(C.textLight)
                .fontSize(6.5)
                .font('Helvetica')
                .text('Vérifiable en ligne', MARGIN, stampBoxY + qrSize + 2, {
                  width: qrSize,
                  align: 'center',
                });
            } catch {
              // optional fallback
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
            .fillColor(C.textMuted)
            .fontSize(8)
            .font('Helvetica-Bold')
            .text(doctorName, stampX, stampBoxY + STAMP_H - 16, {
              width: STAMP_W,
              align: 'center',
            });

          doc.y = stampBoxY + STAMP_H + 8;
        }

        // ── 6. FOOTER ──────────────────────────────────────────────────────────
        if (vis.footer) {
          doc
            .moveTo(MARGIN, doc.y)
            .lineTo(MARGIN + CONTENT_W, doc.y)
            .lineWidth(0.4)
            .strokeColor(C.divider)
            .stroke();
          doc.y += 4;

          const rowY = doc.y;
          doc
            .fillColor(C.textLight)
            .fontSize(7)
            .font('Courier')
            .text(
              letter.qrToken || `LET-${letter.id.slice(0, 8).toUpperCase()}`,
              MARGIN,
              rowY,
              {
                lineBreak: false,
              },
            );

          const stamp = `Impression : ${format(new Date(), 'dd/MM/yyyy HH:mm')}`;
          doc.fontSize(7).font('Helvetica');
          const stampW = doc.widthOfString(stamp);
          doc
            .fillColor(C.textLight)
            .text(stamp, MARGIN + CONTENT_W - stampW, rowY, {
              lineBreak: false,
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
