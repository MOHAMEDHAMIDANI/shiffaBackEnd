import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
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
import { LabReportService } from './lab-report.service';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const { width: PAGE_W, height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } = PAGE_SIZES.A4;
const BOTTOM = PAGE_H - MARGIN - 40;

const SECTION_FR: Record<string, string> = {
  HEMATO: 'Hématologie',
  COAG: 'Hémostase',
  BIOCHIMIE: 'Biochimie',
  HORMONO: 'Hormonologie',
  SEROLOGIE: 'Sérologie',
  IMMUNO: 'Immunologie',
  MICROBIO: 'Microbiologie',
  PARASITO: 'Parasitologie',
  URINES: 'Urines',
};
const SECTION_ORDER = Object.keys(SECTION_FR);
const FLAG_MARK: Record<string, string> = { L: 'B', H: 'H', LL: 'B!', HH: 'H!', A: '*' };

/**
 * Signed lab report (A4): the lab's header, patient, results by section
 * (abnormal values in bold with a mark, reference range, previous value),
 * the biologist's signature/stamp and the verification QR.
 */
@Injectable()
export class LabReportPdfService {
  private readonly logger = new Logger(LabReportPdfService.name);

  constructor(
    @InjectRepository(AncillaryOrderEntity) private readonly orders: Repository<AncillaryOrderEntity>,
    @InjectRepository(PatientEntity) private readonly patients: Repository<PatientEntity>,
    private readonly reports: LabReportService,
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly signatureAssets: DoctorSignatureAssetsService,
    private readonly qrService: QrBarcodeService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
  ) {}

  async generate(orderId: string): Promise<{ buffer: Buffer; fileName: string }> {
    const view = await this.reports.reportView(orderId);
    if (!view.report) throw new NotFoundException('This request has no signed report yet');
    const order = await this.orders.findOne({ where: { id: orderId }, relations: ['requester'] });
    if (!order) throw new NotFoundException('Request not found');
    const patient = await this.patients.findOne({ where: { id: order.patientId } });
    const [report] = await this.dataSource.query(
      `SELECT signed_by_doctor_id, qr_token FROM lab_report WHERE id = $1`,
      [view.report.id],
    );
    const signerDoctorId: string | null = report?.signed_by_doctor_id ?? null;
    const isSigned = view.report.signatureState === 'SIGNED';

    const config = await this.printConfigService.findEffectiveConfigWithOverride(signerDoctorId, null);
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const [facility] = await this.dataSource
      .query(
        `SELECT c.name, c."logoImageUrl" AS "logoImageUrl", b.address, b.commune, b."phoneNumber" AS "phoneNumber",
                b."logoImageUrl" AS "branchLogo"
           FROM clinic c LEFT JOIN clinic_branch b ON b.clinic_id = c.id
          WHERE c.id = $1
          ORDER BY (b.id = $2::uuid) DESC NULLS LAST, b."isMainBranch" DESC NULLS LAST
          LIMIT 1`,
        [order.destinationClinicId, order.destinationBranchId ?? null],
      )
      .catch(() => []);
    const logoUrl = config.logoUrl || facility?.branchLogo || facility?.logoImageUrl;
    const logoBuffer = config.showLogo !== false && logoUrl ? await resolveLogoBuffer(logoUrl, this.logoCache, this.logger) : null;
    const letterheadBuffer = config.letterheadImageUrl
      ? await resolveLogoBuffer(config.letterheadImageUrl, this.logoCache, this.logger)
      : null;
    const [sigImg, stampImg] =
      isSigned && signerDoctorId
        ? await Promise.all([
            this.signatureAssets.readForDoctor(signerDoctorId, 'signature'),
            this.signatureAssets.readForDoctor(signerDoctorId, 'stamp'),
          ])
        : [null, null];
    const frontendUrl = this.configService.get('FRONTEND_URL') || process.env.FRONTEND_URL || 'http://localhost:3001';
    const signerName = view.report.signer ? san(view.report.signer) : 'Biologiste';

    const buffer = await new Promise<Buffer>(async (resolve, reject) => {
      try {
        const doc = embedFonts(new PDFDocument({
          size: [PAGE_W, PAGE_H],
          margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          bufferPages: true,
          info: { Title: `Résultats ${order.accessionNumber}`, Author: signerName, Subject: "Compte rendu d'analyses" },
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
        const headerCtx: HeaderContext = {
          clinicName: san(facility?.name || "LABORATOIRE D'ANALYSES"),
          contactLine: [san(facility?.address || ''), facility?.phoneNumber ? `Tél : ${san(facility.phoneNumber)}` : '']
            .filter(Boolean)
            .join('  ·  '),
          doctorLine: `${signerName}  ·  Biologiste`,
          ordreNumber: null,
        };
        if (config.fieldMap.header) await drawHeader(doc, layout, theme, headerCtx, logoBuffer, config, this.logger);

        const p: any = patient;
        const age = p?.dateOfBirth ? calcAge(new Date(p.dateOfBirth)) : null;
        const sex = p?.gender === 'MALE' ? 'M' : p?.gender === 'FEMALE' ? 'F' : null;
        drawPatientBar(doc, layout, theme, {
          patientName: p ? san(`${p.lastName || ''} ${p.firstName || ''}`.trim()) : 'Patient(e)',
          rightInfo: [age !== null ? `Âge : ${age} ans` : '', sex ? `Sexe : ${sex}` : ''].filter(Boolean).join('  ·  ') || undefined,
          barHeight: 24,
        });

        const prescriber = order.externalReferringDoctorName
          ? san(order.externalReferringDoctorName)
          : order.destinationMode !== 'INTERNAL' && order.requester
            ? `Dr ${san((order.requester as any).firstName)} ${san((order.requester as any).lastName)}`
            : null;
        doc.fillColor(DEFAULT_PALETTE.textMuted).font(fonts.regular).fontSize(8.5);
        doc.text(
          [
            `Demande : ${order.accessionNumber}`,
            prescriber ? `Prescripteur : ${prescriber}` : '',
            `Validé le : ${format(new Date(view.report.signedAt!), 'dd/MM/yyyy HH:mm', { locale: fr })}`,
            view.report.version > 1 ? `Version ${view.report.version} (corrigée)` : '',
            view.report.partial ? 'Compte rendu partiel' : '',
          ]
            .filter(Boolean)
            .join('   ·   '),
          MARGIN,
          doc.y + 4,
          { width: CONTENT_W },
        );
        doc.y += 10;

        // Results, by section
        const cols = { name: MARGIN, value: MARGIN + 205, unit: MARGIN + 285, range: MARGIN + 345, prev: MARGIN + 445 };
        const bySection = new Map<string, any[]>();
        for (const v of view.values) bySection.set(v.section, [...(bySection.get(v.section) ?? []), v]);
        const sections = [...bySection.keys()].sort((a, b) => SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b));
        for (const section of sections) {
          ensureSpace(50);
          drawSectionTitle(doc, layout, theme, SECTION_FR[section] ?? section);
          doc.font(fonts.bold).fontSize(7.5).fillColor(DEFAULT_PALETTE.textMuted);
          const hy = doc.y;
          doc.text('Analyse', cols.name, hy);
          doc.text('Résultat', cols.value, hy);
          doc.text('Unité', cols.unit, hy);
          doc.text('Valeurs de référence', cols.range, hy);
          doc.text('Antériorité', cols.prev, hy);
          doc.y = hy + 12;
          let lastPanel: string | null = null;
          for (const v of bySection.get(section)!) {
            ensureSpace(16);
            if (v.panel && v.panel !== lastPanel) {
              doc.font(fonts.bold).fontSize(8).fillColor(DEFAULT_PALETTE.textDark).text(san(v.panel), cols.name, doc.y);
              doc.y += 2;
            }
            lastPanel = v.panel ?? null;
            const y = doc.y;
            const abnormal = v.flag !== 'N';
            const range =
              v.refLow != null && v.refHigh != null
                ? `${Number(v.refLow)} - ${Number(v.refHigh)}`
                : v.refLow != null
                  ? `> ${Number(v.refLow)}`
                  : v.refHigh != null
                    ? `< ${Number(v.refHigh)}`
                    : v.refText || '';
            doc.font(fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark).text(san(v.name), cols.name + (v.panel ? 8 : 0), y, {
              width: 195 - (v.panel ? 8 : 0),
            });
            const nameBottom = doc.y;
            doc
              .font(abnormal ? fonts.bold : fonts.regular)
              .fillColor(abnormal ? '#B91C1C' : DEFAULT_PALETTE.textDark)
              .text(`${san(String(v.value ?? ''))}${abnormal ? ` ${FLAG_MARK[v.flag] ?? ''}` : ''}`, cols.value, y, { width: 78 });
            doc.font(fonts.regular).fillColor(DEFAULT_PALETTE.textMuted).fontSize(8);
            doc.text(san(v.unit || ''), cols.unit, y, { width: 58 });
            doc.text(san(range), cols.range, y, { width: 98 });
            doc.text(
              v.previousValue != null ? `${Number(v.previousValue)}${v.previousAt ? ` (${format(new Date(v.previousAt), 'dd/MM/yy')})` : ''}` : '',
              cols.prev,
              y,
              { width: CONTENT_W - (cols.prev - MARGIN) },
            );
            doc.y = Math.max(nameBottom, y + 11) + 2;
          }
          doc.y += 6;
        }
        doc.font(fonts.italic).fontSize(7).fillColor(DEFAULT_PALETTE.textMuted)
          .text('B = bas, H = élevé, ! = valeur critique, * = anormal.', MARGIN, doc.y, { width: CONTENT_W });
        if (hasValue(view.report.comment)) {
          ensureSpace(40);
          doc.y += 6;
          drawSectionTitle(doc, layout, theme, 'Commentaire du biologiste');
          doc.font(fonts.regular).fontSize(9).fillColor(DEFAULT_PALETTE.textDark).text(san(view.report.comment!), MARGIN, doc.y, { width: CONTENT_W });
        }

        // Signature + QR
        ensureSpace(110);
        doc.y = Math.max(doc.y + 10, BOTTOM - 100);
        const dateStr = format(new Date(view.report.signedAt!), 'dd MMMM yyyy', { locale: fr });
        doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.regular).fontSize(8.5)
          .text(`Fait à : ${facility?.commune ? san(facility.commune) + ', le ' : 'Le '}${dateStr}`, MARGIN, doc.y);
        doc.y += 14;
        const stampY = doc.y;
        if (isSigned && report?.qr_token) {
          try {
            const qr = await this.qrService.generateQrBuffer(`${frontendUrl}/verify/lab/${report.qr_token}`);
            drawQrBlock(doc, layout, qr, stampY, 'Vérifiable en ligne', 58);
          } catch {
            /* QR optional */
          }
        }
        drawStampBlock(doc, layout, theme, {
          signature: isSigned ? { signedAt: new Date(view.report.signedAt!) } : null,
          images: isSigned ? { signature: sigImg, stamp: stampImg } : null,
          stampBoxY: stampY,
          boxW: 190,
          boxH: 70,
          primaryLabel: 'Cachet et signature du biologiste',
          primaryBottomText: signerName,
        });

        if (!isSigned) {
          const range = doc.bufferedPageRange();
          for (let i = range.start; i < range.start + range.count; i++) {
            doc.switchToPage(i);
            doc.save();
            doc.rotate(-35, { origin: [PAGE_W / 2, PAGE_H / 2] });
            doc.fillColor('#DC2626').opacity(0.12).font(fonts.bold).fontSize(56)
              .text('DOCUMENT MODIFIÉ', 0, PAGE_H / 2 - 28, { width: PAGE_W, align: 'center' });
            doc.restore();
          }
        }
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
        this.logger.error(`Lab report PDF failed: ${(err as Error).message}`);
        reject(err);
      }
    });
    return { buffer, fileName: `resultats-${order.accessionNumber}.pdf` };
  }
}
