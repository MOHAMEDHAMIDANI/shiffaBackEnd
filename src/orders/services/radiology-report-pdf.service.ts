import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { RadiologyResultEntity } from '../entity/radiology_result.entity';
import { AncillaryOrderEntity } from '../entity/ancillary_order.entity';
import { RadiologyOrderDetailEntity } from '../entity/radiology_order_detail.entity';
import { radiology_report_status } from 'src/common/enum/all.enum';
import {
  radiologyReportCanonical,
  shouldPrintQr,
  signatureState,
} from 'src/common/signing/canonical';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import { hasRichContent, renderRichText } from 'src/common/pdf/rich-text';
import { DoctorSignatureAssetsService } from 'src/doctor/doctor-signature-assets.service';
import {
  DEFAULT_PALETTE,
  HeaderContext,
  LayoutCtx,
  PAGE_SIZES,
  buildThemeFromConfig,
  calcAge,
  drawFooter,
  drawHeader,
  drawLetterhead,
  drawPatientBar,
  drawQrBlock,
  drawSectionTitle,
  drawStampBlock,
  hasValue,
  resolveFontSet,
  resolveLogoBuffer,
  san,
} from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const { width: PAGE_W, height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } = PAGE_SIZES.A4;
const BOTTOM = PAGE_H - MARGIN - 40;

const MODALITY_FR: Record<string, string> = {
  XRAY: 'Radiographie',
  CT: 'Scanner (TDM)',
  MRI: 'IRM',
  ULTRASOUND: 'Échographie',
  MAMMOGRAPHY: 'Mammographie',
  PET: 'TEP',
  NUCLEAR: 'Médecine nucléaire',
  FLUOROSCOPY: 'Radioscopie',
  DEXA: 'Ostéodensitométrie',
  OTHER: 'Imagerie',
};

/**
 * Radiology report PDF (A4). Same visual kit and signature model as letters
 * and consultation reports: verification QR and "Signé électroniquement" seal
 * only on a valid signature; the doctor's stamp/signature images only on a
 * signed report; unsigned drafts carry a watermark.
 */
@Injectable()
export class RadiologyReportPdfService {
  private readonly logger = new Logger(RadiologyReportPdfService.name);

  constructor(
    @InjectRepository(RadiologyResultEntity)
    private readonly resultRepo: Repository<RadiologyResultEntity>,
    @InjectRepository(AncillaryOrderEntity)
    private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(RadiologyOrderDetailEntity)
    private readonly detailRepo: Repository<RadiologyOrderDetailEntity>,
    private readonly qrService: QrBarcodeService,
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly signatureAssets: DoctorSignatureAssetsService,
    private readonly configService: ConfigService,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
  ) {}

  /** Report of an order (original + addenda). */
  async generateForOrder(orderId: string): Promise<{ buffer: Buffer; fileName: string }> {
    const original = await this.resultRepo.findOne({
      where: { orderId, parentResultId: IsNull() },
      relations: ['radiologist'],
    });
    if (!original) throw new NotFoundException('No report for this order');
    return this.generate(original);
  }

  /** Report by its public QR token (original or addendum token). */
  async generateForToken(token: string): Promise<{ buffer: Buffer; fileName: string }> {
    if (!/^[0-9a-f]{32}$/i.test(token || '')) throw new NotFoundException('Report not found');
    const row = await this.resultRepo.findOne({ where: { qrToken: token } });
    if (!row) throw new NotFoundException('Report not found');
    // Public copies are only issued for signed (or legacy) reports.
    if (row.reportStatus === radiology_report_status.DRAFT || row.reportStatus === radiology_report_status.PRELIMINARY) {
      throw new NotFoundException('Report not found');
    }
    return this.generateForOrder(row.orderId);
  }

  private async generate(original: RadiologyResultEntity): Promise<{ buffer: Buffer; fileName: string }> {
    const order = await this.orderRepo.findOne({
      where: { id: original.orderId },
      relations: ['patient', 'requester'],
    });
    if (!order) throw new NotFoundException('Order not found');
    const detail = await this.detailRepo.findOne({ where: { orderId: order.id } });
    const addenda = await this.resultRepo.find({
      where: { parentResultId: original.id },
      order: { version: 'ASC' },
    });

    const facilityId = order.destinationClinicId || order.clinicId;
    const [facility] = facilityId
      ? await this.orderRepo.manager.query(
          `SELECT c.name, c."logoImageUrl" AS "logoImageUrl",
                  b.address, b.commune, b."phoneNumber" AS "phoneNumber", b."logoImageUrl" AS "branchLogo"
           FROM clinic c
           LEFT JOIN clinic_branch b ON b.clinic_id = c.id
           WHERE c.id = $1
           ORDER BY b."isMainBranch" DESC NULLS LAST
           LIMIT 1`,
          [facilityId],
        ).catch(() => [])
      : [];

    const signerDoctorId = original.signedByDoctorId;
    const [signer] = signerDoctorId
      ? await this.orderRepo.manager.query(
          `SELECT d.id, d.specialization, d."ordreNumber" AS "ordreNumber", u."firstName", u."lastName"
           FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1`,
          [signerDoctorId],
        ).catch(() => [])
      : [];

    const canonical = radiologyReportCanonical(original, order, detail);
    const state = signatureState(original, canonical);
    const isSigned = state === 'SIGNED';
    const isFinal = original.reportStatus === radiology_report_status.FINAL;

    const config = await this.printConfigService.findEffectiveConfigWithOverride(signerDoctorId, null);
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const logoUrl = config.logoUrl || facility?.branchLogo || facility?.logoImageUrl;
    const logoBuffer =
      config.showLogo !== false && logoUrl
        ? await resolveLogoBuffer(logoUrl, this.logoCache, this.logger)
        : null;
    const letterheadBuffer = config.letterheadImageUrl
      ? await resolveLogoBuffer(config.letterheadImageUrl, this.logoCache, this.logger)
      : null;

    const [sigImg, stampImg] = isSigned && signerDoctorId
      ? await Promise.all([
          this.signatureAssets.readForDoctor(signerDoctorId, 'signature'),
          this.signatureAssets.readForDoctor(signerDoctorId, 'stamp'),
        ])
      : [null, null];

    const frontendUrl =
      this.configService.get('FRONTEND_URL') || process.env.FRONTEND_URL || 'http://localhost:3001';

    const signerName = signer
      ? `Dr. ${san(signer.firstName)} ${san(signer.lastName)}`
      : original.radiologist
        ? `Dr. ${san(original.radiologist.firstName)} ${san(original.radiologist.lastName)}`
        : 'Médecin radiologue';

    const buffer = await new Promise<Buffer>(async (resolve, reject) => {
      try {
        const doc = embedFonts(new PDFDocument({
          size: [PAGE_W, PAGE_H],
          margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          bufferPages: true,
          info: {
            Title: `Compte rendu ${order.accessionNumber}`,
            Author: signerName,
            Subject: "Compte rendu d'imagerie",
          },
        }));
        const chunks: Buffer[] = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const ensureSpace = (h: number) => {
          if (doc.y + h > BOTTOM) {
            doc.addPage();
            doc.y = MARGIN + 10;
          }
        };

        if (letterheadBuffer) drawLetterhead(doc, letterheadBuffer, PAGE_W, PAGE_H, this.logger);

        // ── Header ────────────────────────────────────────────────────────
        const headerCtx: HeaderContext = {
          clinicName: san(facility?.name || "CENTRE D'IMAGERIE"),
          contactLine: [san(facility?.address || ''), facility?.phoneNumber ? `Tél : ${san(facility.phoneNumber)}` : '']
            .filter(Boolean)
            .join('  ·  '),
          doctorLine: `${signerName}  ·  ${san(specialtyPractitioner(signer?.specialization) || 'Radiologue')}`,
          ordreNumber: signer?.ordreNumber ?? null,
        };
        if (config.fieldMap.header) {
          await drawHeader(doc, layout, theme, headerCtx, logoBuffer, config, this.logger);
        }

        // ── Patient ───────────────────────────────────────────────────────
        const p: any = order.patient;
        const patientName = p ? san(`${p.lastName || ''} ${p.firstName || ''}`.trim()) : 'Patient(e)';
        const age = p?.dateOfBirth ? calcAge(new Date(p.dateOfBirth)) : null;
        const sex = p?.gender === 'MALE' ? 'M' : p?.gender === 'FEMALE' ? 'F' : null;
        drawPatientBar(doc, layout, theme, {
          patientName,
          rightInfo: [age !== null ? `Âge : ${age} ans` : '', sex ? `Sexe : ${sex}` : ''].filter(Boolean).join('  ·  ') || undefined,
          barHeight: 24,
        });

        // ── Exam block ────────────────────────────────────────────────────
        const exam = [
          MODALITY_FR[detail?.modality ?? ''] || detail?.modality,
          detail?.bodyRegion,
          detail?.laterality && detail.laterality !== 'NA' ? detail.laterality : null,
          detail?.contrastRequired ? 'avec injection' : null,
        ]
          .filter(Boolean)
          .map((x) => san(String(x)))
          .join(' · ');
        // Referring doctor: a paper referral's doctor, or the Shiffa doctor who
        // sent the referral. Desk / online bookings have none (the requester is
        // then the receptionist or the patient).
        const referring = order.externalReferringDoctorName
          ? san(order.externalReferringDoctorName)
          : order.destinationMode === 'SHIFFA_RADIOLOGY' && order.requester
            ? `Dr. ${san((order.requester as any).firstName)} ${san((order.requester as any).lastName)}`
            : null;
        const rows: Array<[string, string | null]> = [
          ['Examen', exam || null],
          ["Date de l'examen", original.studyDate ? format(new Date(original.studyDate), 'dd/MM/yyyy') : null],
          ['N° d\'examen', order.accessionNumber],
          ['Médecin prescripteur', referring],
          ['Indication', order.clinicalIndication ? san(order.clinicalIndication) : null],
        ];
        const rowsShown = rows.filter(([, v]) => hasValue(v as any));
        const blockY = doc.y + 4;
        const lineH = 13;
        const blockH = rowsShown.length * lineH + 10;
        doc.roundedRect(MARGIN, blockY, CONTENT_W, blockH, 6).fillAndStroke(theme.accentLight, theme.accentMid);
        rowsShown.forEach(([label, value], i) => {
          const y = blockY + 6 + i * lineH;
          doc.fillColor(DEFAULT_PALETTE.textMuted).font(fonts.regular).fontSize(8.5).text(`${label} :`, MARGIN + 10, y, { width: 120, lineBreak: false });
          doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.bold).fontSize(8.5)
            .text(String(value), MARGIN + 130, y, { width: CONTENT_W - 140, lineBreak: false, ellipsis: true });
        });
        doc.y = blockY + blockH + 14;

        // ── Title ─────────────────────────────────────────────────────────
        doc.fillColor(theme.accent).font(fonts.bold).fontSize(12)
          .text("COMPTE RENDU D'IMAGERIE", MARGIN, doc.y, { width: CONTENT_W, align: 'center' });
        doc.y += 10;

        // ── Body ──────────────────────────────────────────────────────────
        const richOpts = {
          x: MARGIN + 4,
          width: CONTENT_W - 8,
          fonts,
          accent: theme.accent,
          accentLight: theme.accentLight,
          fontSize: 9.5,
          top: MARGIN + 10,
          bottom: BOTTOM,
        };
        if (hasRichContent(original.reportHtml)) {
          doc.y = renderRichText(doc, original.reportHtml!, doc.y, richOpts);
        } else if (hasValue(original.findings)) {
          drawSectionTitle(doc, layout, theme, 'Résultats');
          doc.y += 4;
          doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.regular).fontSize(9.5).lineGap(3)
            .text(san(original.findings!), MARGIN + 4, doc.y, { width: CONTENT_W - 8, align: 'justify' });
        }
        doc.y += 10;

        // ── Conclusion ────────────────────────────────────────────────────
        if (hasValue(original.impression)) {
          ensureSpace(60);
          drawSectionTitle(doc, layout, theme, 'Conclusion');
          doc.y += 4;
          const text = san(original.impression!);
          doc.font(fonts.bold).fontSize(10);
          const h = doc.heightOfString(text, { width: CONTENT_W - 24 }) + 14;
          const y = doc.y;
          doc.roundedRect(MARGIN, y, CONTENT_W, h, 6).fill(theme.accentLight);
          doc.rect(MARGIN, y, 3, h).fill(theme.accent);
          doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.bold).fontSize(10).text(text, MARGIN + 12, y + 7, { width: CONTENT_W - 24 });
          doc.y = y + h + 10;
        }

        if (hasValue(original.recommendations)) {
          ensureSpace(40);
          drawSectionTitle(doc, layout, theme, 'Recommandations');
          doc.y += 4;
          doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.regular).fontSize(9.5)
            .text(san(original.recommendations!), MARGIN + 4, doc.y, { width: CONTENT_W - 8 });
          doc.y += 8;
        }

        if (original.isCritical && hasValue(original.criticalFindingNote)) {
          ensureSpace(40);
          const text = `Résultat critique : ${san(original.criticalFindingNote!)}`;
          doc.font(fonts.bold).fontSize(9.5);
          const h = doc.heightOfString(text, { width: CONTENT_W - 20 }) + 12;
          const y = doc.y;
          doc.roundedRect(MARGIN, y, CONTENT_W, h, 6).fillAndStroke('#FEF2F2', '#FECACA');
          doc.fillColor('#B91C1C').text(text, MARGIN + 10, y + 6, { width: CONTENT_W - 20 });
          doc.y = y + h + 10;
        }

        // ── Addenda (each signed on its own) ──────────────────────────────
        for (const a of addenda) {
          ensureSpace(50);
          const when = a.signedAt || a.addendumAt || a.createdAt;
          drawSectionTitle(doc, layout, theme, `Addendum du ${format(new Date(when), 'dd/MM/yyyy HH:mm')}`);
          doc.y += 4;
          doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.regular).fontSize(9.5)
            .text(san(a.addendumText || ''), MARGIN + 4, doc.y, { width: CONTENT_W - 8 });
          const aState = signatureState(a, radiologyReportCanonical(a, order, detail));
          doc.y += 3;
          doc.fillColor(aState === 'SIGNED' ? '#15803D' : DEFAULT_PALETTE.textMuted).font(fonts.italic).fontSize(7.5)
            .text(aState === 'SIGNED' ? 'Addendum signé électroniquement' : 'Addendum non signé', MARGIN + 4, doc.y);
          doc.y += 8;
        }

        // ── Signature ─────────────────────────────────────────────────────
        ensureSpace(110);
        doc.y = Math.max(doc.y + 6, BOTTOM - 100);
        const commune = facility?.commune || '';
        const dateStr = format(new Date(original.signedAt || original.finalizedAt || new Date()), 'dd MMMM yyyy', { locale: fr });
        doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.regular).fontSize(8.5)
          .text(`Fait à : ${commune ? san(commune) + ', le ' : 'Le '}${dateStr}`, MARGIN, doc.y);
        doc.y += 14;
        const stampY = doc.y;

        if (original.qrToken && shouldPrintQr(original, canonical)) {
          try {
            const qr = await this.qrService.generateQrBuffer(`${frontendUrl}/verify/radiology/${original.qrToken}`);
            drawQrBlock(doc, layout, qr, stampY, 'Vérifiable en ligne', 58);
          } catch {
            /* QR is optional */
          }
        }
        drawStampBlock(doc, layout, theme, {
          signature: isSigned ? { signedAt: original.signedAt! } : null,
          images: isSigned ? { signature: sigImg, stamp: stampImg } : null,
          stampBoxY: stampY,
          boxW: 190,
          boxH: 70,
          primaryLabel: 'Cachet et signature du médecin radiologue',
          primaryBottomText: signerName,
        });

        // ── Draft watermark ───────────────────────────────────────────────
        if (!isFinal) {
          const range = doc.bufferedPageRange();
          for (let i = range.start; i < range.start + range.count; i++) {
            doc.switchToPage(i);
            doc.save();
            doc.rotate(-35, { origin: [PAGE_W / 2, PAGE_H / 2] });
            doc.fillColor('#DC2626').opacity(0.12).font(fonts.bold).fontSize(64)
              .text('BROUILLON NON SIGNÉ', 0, PAGE_H / 2 - 32, { width: PAGE_W, align: 'center' });
            doc.restore();
          }
        }

        // ── Footer (every page) ───────────────────────────────────────────
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          doc.y = PAGE_H - MARGIN - 18;
          drawFooter(doc, layout, {
            refText: `${order.accessionNumber}${range.count > 1 ? `  ·  ${i + 1}/${range.count}` : ''}`,
            customText: hasValue(config.footerText) ? san(config.footerText!) : undefined,
          });
        }

        doc.end();
      } catch (err) {
        this.logger.error(`Radiology report PDF failed: ${(err as Error).message}`);
        reject(err);
      }
    });

    return { buffer, fileName: `compte-rendu-${order.accessionNumber}.pdf` };
  }
}
