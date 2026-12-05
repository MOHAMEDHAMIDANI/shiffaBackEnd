import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as PDFDocument from 'pdfkit';
import { VisitEntity } from '../entity/visit.entity';
import { VisitLetterEntity } from '../entity/visit_letter.entity';
import { renderRichText, hasRichContent } from 'src/common/pdf/rich-text';
import { UpdatePrescriptionPrintConfigDto } from 'src/prescription_print_config/dto/update-print-config.dto';
import { letterCanonical, reportCanonical, shouldPrintQr, signatureState } from 'src/common/signing/canonical';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { NoteEntity } from 'src/note/entity/note.entity';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import {
  PrescriptionPrintConfigService,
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
  sanClinical,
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

export interface VisitReportData {
  visit: VisitEntity;
  letters?: VisitLetterEntity[];
  medicalDocuments?: MedicalDocumentEntity[];
  note?: NoteEntity | null;
  extraData?: any;
  /** Specialty records of the visit (SpecialtyRecordService.printableForVisit). */
  specialtyRecords?: SpecialtyPrintBlock[];
}

export interface SpecialtyPrintBlock {
  title: string;
  context: string | null;
  rows: Array<{ label: string; value: string }>;
  flags: Array<{ level: string; label: string }>;
}

const clinicalText = sanClinical;

// ── A4 page layout ────────────────────────────────────────────────────────────
const A4 = PAGE_SIZES.A4;
const PAGE_W = A4.width;
const PAGE_H = A4.height;
const MARGIN_X = A4.marginX!; // 40
const CONTENT_W = A4.contentW; // 515.28 pt

@Injectable()
export class VisitReportPdfService {
  private readonly logger = new Logger(VisitReportPdfService.name);

  constructor(
    private readonly qrService: QrBarcodeService,
    private readonly configService: ConfigService,
    private readonly printConfigService: PrescriptionPrintConfigService,
    @Inject(PDF_LOGO_CACHE)
    private readonly logoCache: Map<string, Buffer>,
  ) {}

  private san(text: string | null | undefined): string {
    return san(text);
  }

  private fmtDate(d: Date | string | null | undefined): string {
    if (!d) return '—';
    try {
      return format(new Date(d as string), 'dd MMMM yyyy', { locale: fr });
    } catch {
      return '—';
    }
  }

  /**
   * @param opts.printConfig  unsaved print settings to apply (live preview)
   */
  async generatePdf(
    visitOrData: VisitEntity | VisitReportData,
    extraData?: any,
    opts: { printConfig?: Partial<UpdatePrescriptionPrintConfigDto> | null } = {},
  ): Promise<Buffer> {
    const isDataObj = 'visit' in visitOrData;
    const visit = isDataObj
      ? (visitOrData as VisitReportData).visit
      : (visitOrData as VisitEntity);
    const letters = isDataObj
      ? (visitOrData as VisitReportData).letters || []
      : extraData?.letters || [];
    const medicalDocs = isDataObj
      ? (visitOrData as VisitReportData).medicalDocuments || []
      : extraData?.medicalDocuments || [];
    const note = isDataObj
      ? (visitOrData as VisitReportData).note || null
      : extraData?.note || null;
    const finalExtra = isDataObj
      ? (visitOrData as VisitReportData).extraData
      : extraData;

    const frontendUrl =
      this.configService.get('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3001';

    return new Promise(async (resolve, reject) => {
      try {
        const doc = embedFonts(new PDFDocument({
          size: 'A4',
          margins: { top: 28, bottom: 28, left: MARGIN_X, right: MARGIN_X },
          bufferPages: true,
          autoFirstPage: true,
          info: {
            Title: `Rapport de Consultation - ${visit.id}`,
            Author: visit.doctor?.user
              ? `Dr. ${visit.doctor.user.firstName} ${visit.doctor.user.lastName}`
              : 'Médecin',
            Subject: 'Rapport Médical de Consultation',
          },
        }));

        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const doctorName = visit.doctor?.user
          ? `Dr. ${san(visit.doctor.user.firstName)} ${san(visit.doctor.user.lastName)}`
          : 'Docteur';
        const specialty =
          specialtyPractitioner(visit.doctor?.specialization) ||
          (visit.doctor as any)?.specialty ||
          'Médecine Générale';

        const clinicName = san(
          (visit.branch as any)?.name ||
            visit.clinic?.name ||
            'Cabinet Médical',
        );
        const branchLoc = visit.branch
          ? [visit.branch.address, visit.branch.commune, visit.branch.wilaya]
              .filter(Boolean)
              .join(', ')
          : '';
        const locationText = san(
          branchLoc ||
            (visit.clinic as any)?.address ||
            'Consultation Médicale',
        );

        let patientName = 'Patient(e)';
        if (visit.patient) {
          patientName =
            `${visit.patient.firstName || ''} ${visit.patient.lastName || ''}`.trim();
        }
        patientName = san(patientName);

        let age: number | null = null;
        if (visit.patient?.dateOfBirth) {
          age = calcAge(new Date(visit.patient.dateOfBirth));
        }

        const visitDateStr = this.fmtDate(visit.visitDate || visit.createdAt);

        // ── Resolve doctor's print config ────────────────────────────────────
        const doctorId = visit.doctorId || visit.doctor?.id;
        const config =
          await this.printConfigService.findEffectiveConfigWithOverride(
            doctorId,
            opts.printConfig,
          );

        const vis = config.fieldMap;
        const theme = buildThemeFromConfig(config);
        const fonts = resolveFontSet(config);
        const layout: LayoutCtx = { margin: MARGIN_X, contentW: CONTENT_W, fonts };

        // Resolve logo from branch or clinic
        const clinic = visit.clinic;
        const branch = visit.branch;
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

        // ── 0. Letterhead background ─────────────────────────────────────────
        if (letterheadBuffer) {
          drawLetterhead(doc, letterheadBuffer, PAGE_W, PAGE_H, this.logger);
        }

        // ── 1. CLINIC & DOCTOR HEADER ────────────────────────────────────────
        if (vis.header !== false) {
          const headerCtx: HeaderContext = {
            clinicName: clinicName || 'Cabinet Médical',
            contactLine: locationText,
            doctorLine: `${doctorName}  ·  ${san(specialty)}`,
            ordreNumber: visit.doctor?.ordreNumber ?? null,
          };

          doc.y = 28; // Reset to A4 top margin before header
          await drawHeader(doc, layout, theme, headerCtx, logoBuffer, config, this.logger);
        }

        // ── 2. PATIENT BANNER (Compact) ──────────────────────────────────────
        let currentY = doc.y;
        if (vis.patientBar !== false) {
          const bannerY = doc.y;
          const bannerH = 40;
          doc
            .roundedRect(MARGIN_X, bannerY, CONTENT_W, bannerH, 6)
            .fill(theme.accentLight);
          doc.rect(MARGIN_X, bannerY, 3, bannerH).fill(theme.accent);

          doc
            .font(fonts.bold)
            .fontSize(10)
            .fillColor(theme.accent)
            .text(
              `PATIENT(E) : ${patientName.toUpperCase()}`,
              MARGIN_X + 12,
              bannerY + 8,
            );

          const ageStr = age !== null ? `Âge : ${age} ans` : '';
          const patientGender = visit.patient?.gender
            ? `Sexe : ${visit.patient.gender}`
            : '';
          const bloodType = visit.patient?.bloodType
            ? `Groupe : ${visit.patient.bloodType}`
            : '';
          const patientMeta = [visitDateStr, ageStr, patientGender, bloodType]
            .filter(Boolean)
            .join('   ·   ');

          doc
            .font(fonts.regular)
            .fontSize(8.5)
            .fillColor(DEFAULT_PALETTE.textMuted)
            .text(patientMeta, MARGIN_X + 12, bannerY + 24);

          currentY = bannerY + bannerH + 12;
        }

        // ── Helper: Section Title ─────────────────────────────────────────────
        let sectionNo = 0;
        const renderSectionTitle = (rawTitle: string) => {
          // Number only the sections that are printed (no gaps like 1, 3, 4).
          const title = `${++sectionNo}. ${rawTitle.replace(/^\d+\.\s*/, '')}`;
          doc.rect(MARGIN_X, currentY + 1, 2, 11).fill(theme.accent);
          doc
            .font(fonts.bold)
            .fontSize(9)
            .fillColor(theme.accent)
            .text(title.toUpperCase(), MARGIN_X + 8, currentY + 2);
          currentY += 13;
          doc
            .moveTo(MARGIN_X, currentY)
            .lineTo(PAGE_W - MARGIN_X, currentY)
            .strokeColor(theme.accentMid)
            .lineWidth(0.6)
            .stroke();
          currentY += 7;
        };

        // ── 3. MOTIF DE CONSULTATION ───────────────────────────────────────────
        if (visit.chiefComplaint) {
          renderSectionTitle('1. Motif de consultation');
          doc
            .font('Helvetica')
            .fontSize(9)
            .fillColor('#1E293B')
            .text(this.san(visit.chiefComplaint), MARGIN_X + 8, currentY, {
              width: CONTENT_W - 16,
            });
          currentY = doc.y + 10;
        }

        // ── 4. CONSTANTES VITALES ──────────────────────────────────────────────
        if (visit.vitals && Object.keys(visit.vitals).length > 0) {
          const v = visit.vitals;
          const vitalsTexts: string[] = [];
          if (v.bp) vitalsTexts.push(`Tension : ${v.bp} mmHg`);
          if (v.weight) vitalsTexts.push(`Poids : ${v.weight} kg`);
          if (v.height) vitalsTexts.push(`Taille : ${v.height} cm`);
          if (v.temp) vitalsTexts.push(`Température : ${v.temp} °C`);
          if (v.weight && v.height) {
            const hM = Number(v.height) / 100;
            const bmiVal = (Number(v.weight) / (hM * hM)).toFixed(1);
            vitalsTexts.push(`IMC : ${bmiVal}`);
          }

          if (vitalsTexts.length > 0) {
            renderSectionTitle('2. Constantes vitales');
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor('#334155')
              .text(vitalsTexts.join('    |    '), MARGIN_X + 8, currentY, {
                width: CONTENT_W - 16,
              });
            currentY = doc.y + 10;
          }
        }

        // ── 5. DIAGNOSTICS & AFFECTIONS ────────────────────────────────────────
        const hasStructuredDiag =
          visit.structuredDiagnosis && visit.structuredDiagnosis.length > 0;
        const hasDiag =
          hasStructuredDiag || (visit.diagnosis && visit.diagnosis.length > 0);
        const hasChronic =
          visit.chronicConditions && visit.chronicConditions.length > 0;

        if (hasDiag || hasChronic) {
          renderSectionTitle('3. Diagnostic & Affections');

          if (hasStructuredDiag) {
            for (const d of visit.structuredDiagnosis) {
              const codePrefix = d.code ? `[${d.code}] ` : '';
              doc
                .font('Helvetica-Bold')
                .fontSize(9)
                .fillColor('#1E293B')
                .text(
                  `• ${codePrefix}${this.san(d.labelFr)}`,
                  MARGIN_X + 8,
                  currentY,
                );
              currentY = doc.y + 2;
            }
          } else if (visit.diagnosis && visit.diagnosis.length > 0) {
            for (const d of visit.diagnosis) {
              const text =
                typeof d === 'string' ? d : d.text || JSON.stringify(d);
              if (text && text.trim()) {
                doc
                  .font('Helvetica-Bold')
                  .fontSize(9)
                  .fillColor('#1E293B')
                  .text(`• ${this.san(text)}`, MARGIN_X + 8, currentY);
                currentY = doc.y + 2;
              }
            }
          }

          if (hasChronic) {
            currentY += 2;
            doc
              .font('Helvetica-Bold')
              .fontSize(8.5)
              .fillColor('#64748B')
              .text(
                'Affections de longue durée (ALD) :',
                MARGIN_X + 8,
                currentY,
              );
            currentY += 12;

            for (const c of visit.chronicConditions) {
              const codePrefix = c.code ? `[${c.code}] ` : '';
              doc
                .font('Helvetica')
                .fontSize(8.5)
                .fillColor('#475569')
                .text(
                  `- ${codePrefix}${this.san(c.labelFr)}`,
                  MARGIN_X + 16,
                  currentY,
                );
              currentY = doc.y + 2;
            }
          }

          currentY += 8;
        }

        // ── 6. OBSERVATION MÉDICALE & EXAMEN CLINIQUE ──────────────────────────
        // Rendered as rich text: everything the note editor can produce
        // (tables, lists, headings, checkboxes…). The motif / diagnoses block
        // the consultation page can insert into the note is dropped here —
        // those already have their own sections above.
        const rawNote =
          finalExtra?.noteContent || note?.content || visit.notes || '';

        if (hasRichContent(rawNote, true)) {
          renderSectionTitle('Observation médicale & Examen clinique');
          currentY = renderRichText(doc, rawNote, currentY, {
            x: MARGIN_X + 8,
            width: CONTENT_W - 16,
            fonts,
            accent: theme.accent,
            accentLight: theme.accentLight,
            fontSize: 9,
            top: 32,
            bottom: PAGE_H - 28 - 40,
            dropAutoSummary: true,
          });
          currentY += 6;
        }

        // ── 6b. SUIVI SPÉCIALISÉ (pregnancy, ECG, diabetes… recorded in the visit) ──
        const specialtyBlocks: SpecialtyPrintBlock[] = isDataObj
          ? (visitOrData as VisitReportData).specialtyRecords || []
          : extraData?.specialtyRecords || [];
        if (specialtyBlocks.length) {
          if (currentY + 70 > 760) {
            doc.addPage();
            currentY = 32;
          }
          renderSectionTitle('Suivi spécialisé');
          const x = MARGIN_X + 8;
          const w = CONTENT_W - 16;
          const colW = w / 2;
          for (const block of specialtyBlocks) {
            if (currentY + 40 > 760) {
              doc.addPage();
              currentY = 32;
            }
            doc.font(fonts.bold).fontSize(9).fillColor('#1E293B').text(clinicalText(block.title), x, currentY, { width: w });
            currentY = doc.y + 1;
            if (block.context) {
              doc.font(fonts.regular).fontSize(8).fillColor(theme.accent).text(clinicalText(block.context), x, currentY, { width: w });
              currentY = doc.y + 2;
            }
            // label : value, two per line
            for (let i = 0; i < block.rows.length; i += 2) {
              if (currentY + 14 > 760) {
                doc.addPage();
                currentY = 32;
              }
              let bottom = currentY;
              block.rows.slice(i, i + 2).forEach((row, j) => {
                doc
                  .font(fonts.bold).fontSize(8).fillColor('#475569')
                  .text(`${clinicalText(row.label)} : `, x + j * colW, currentY, { width: colW - 8, continued: true })
                  .font(fonts.regular).fillColor('#1E293B')
                  .text(clinicalText(row.value));
                bottom = Math.max(bottom, doc.y);
              });
              currentY = bottom + 1;
            }
            if (block.flags.length) {
              const danger = block.flags.some((f) => f.level === 'danger');
              doc
                .font(fonts.bold).fontSize(8).fillColor(danger ? '#B91C1C' : '#B45309')
                .text(`Alertes : ${block.flags.map((f) => clinicalText(f.label)).join(' ; ')}`, x, currentY + 1, { width: w });
              currentY = doc.y;
            }
            currentY += 8;
          }
          currentY += 2;
        }

        // ── 7. PLAN & SUIVI (From Note Form) ──────────────────────────────────
        const planSummary = note?.summary || finalExtra?.summary;
        const followUp =
          note?.followUpInstructions || finalExtra?.followUpInstructions;
        const rxDetails =
          note?.prescriptionDetails || finalExtra?.prescriptionDetails;
        const nextAppt =
          note?.nextAppointmentDate || finalExtra?.nextAppointmentDate;

        if (planSummary || followUp || rxDetails || nextAppt) {
          renderSectionTitle('5. Plan de soins & Consignes de suivi');

          if (planSummary) {
            doc
              .font('Helvetica-Bold')
              .fontSize(8.5)
              .fillColor('#0F172A')
              .text('Synthèse / Plan :', MARGIN_X + 8, currentY);
            currentY = doc.y + 2;
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor('#334155')
              .text(this.san(planSummary), MARGIN_X + 16, currentY, {
                width: CONTENT_W - 24,
              });
            currentY = doc.y + 6;
          }

          if (followUp) {
            doc
              .font('Helvetica-Bold')
              .fontSize(8.5)
              .fillColor('#0F172A')
              .text('Consignes pour le patient :', MARGIN_X + 8, currentY);
            currentY = doc.y + 2;
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor('#334155')
              .text(this.san(followUp), MARGIN_X + 16, currentY, {
                width: CONTENT_W - 24,
              });
            currentY = doc.y + 6;
          }

          if (rxDetails) {
            doc
              .font('Helvetica-Bold')
              .fontSize(8.5)
              .fillColor('#0F172A')
              .text(
                'Traitement prescrit / Recommandations :',
                MARGIN_X + 8,
                currentY,
              );
            currentY = doc.y + 2;
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor('#334155')
              .text(this.san(rxDetails), MARGIN_X + 16, currentY, {
                width: CONTENT_W - 24,
              });
            currentY = doc.y + 6;
          }

          if (nextAppt) {
            const nextDateStr = this.fmtDate(nextAppt);
            doc
              .font('Helvetica-Bold')
              .fontSize(8.5)
              .fillColor('#0284C7')
              .text(
                `Prochain rendez-vous prévu : ${nextDateStr}`,
                MARGIN_X + 8,
                currentY,
              );
            currentY = doc.y + 8;
          }

          currentY += 4;
        }

        // ── 8. DOCUMENTS & CERTIFICATS ASSOCIÉS (With Individual QR Codes) ────
        const hasLetters = letters && letters.length > 0;
        const hasDocs = medicalDocs && medicalDocs.length > 0;

        if (hasLetters || hasDocs) {
          // Check if space remains on page for documents section (needs ~90pt minimum)
          if (currentY + 90 > 760) {
            doc.addPage();
            currentY = 32;
          }

          renderSectionTitle('6. Documents & Certificats Associés');

          // Render Visit Letters / Certificates
          for (const letItem of letters) {
            const itemY = currentY;
            const cardH = 46;
            const qrSize = 38;

            doc
              .roundedRect(MARGIN_X + 6, itemY, CONTENT_W - 12, cardH, 4)
              .strokeColor('#E2E8F0')
              .lineWidth(0.8)
              .fillColor('#FAFAFA')
              .fillAndStroke();

            const textW = CONTENT_W - 24 - qrSize - 16;
            doc
              .font('Helvetica-Bold')
              .fontSize(9)
              .fillColor('#0F172A')
              .text(
                this.san(letItem.title || 'Certificat Médical'),
                MARGIN_X + 14,
                itemY + 8,
                {
                  width: textW,
                },
              );

            const docDate = this.fmtDate(letItem.createdAt);
            const refText = `Réf: ${letItem.qrToken || letItem.id.slice(0, 8)}  ·  Délivré le ${docDate}`;
            doc
              .font('Helvetica')
              .fontSize(7.5)
              .fillColor('#64748B')
              .text(refText, MARGIN_X + 14, itemY + 24, { width: textW });

            // Document QR code (only for signed / legacy letters)
            const letQrUrl = `${frontendUrl}/verify/letter/${letItem.qrToken || letItem.id}`;
            try {
              if (!shouldPrintQr(letItem, letterCanonical(letItem))) {
                throw new Error('unsigned letter: no QR');
              }
              const qrBuf = await this.qrService.generateQrBuffer(letQrUrl);
              const qrX = MARGIN_X + CONTENT_W - 18 - qrSize;
              doc.image(qrBuf, qrX, itemY + 4, {
                width: qrSize,
                height: qrSize,
              });
            } catch {
              // optional fallback
            }

            currentY = itemY + cardH + 6;
          }

          // Render Medical Documents / Uploads
          for (const mDoc of medicalDocs) {
            const itemY = currentY;
            const cardH = 46;
            const qrSize = 38;

            doc
              .roundedRect(MARGIN_X + 6, itemY, CONTENT_W - 12, cardH, 4)
              .strokeColor('#E2E8F0')
              .lineWidth(0.8)
              .fillColor('#FAFAFA')
              .fillAndStroke();

            const textW = CONTENT_W - 24 - qrSize - 16;
            doc
              .font('Helvetica-Bold')
              .fontSize(9)
              .fillColor('#0F172A')
              .text(
                this.san(mDoc.title || 'Document Médical'),
                MARGIN_X + 14,
                itemY + 8,
                {
                  width: textW,
                },
              );

            const docDate = this.fmtDate(mDoc.documentDate || mDoc.createdAt);
            const typeStr = (mDoc.documentType || 'DOCUMENT').toUpperCase();
            doc
              .font('Helvetica')
              .fontSize(7.5)
              .fillColor('#64748B')
              .text(
                `Type: ${typeStr}  ·  Date: ${docDate}`,
                MARGIN_X + 14,
                itemY + 24,
                {
                  width: textW,
                },
              );

            // Document QR code
            const docQrUrl = mDoc.publicToken
              ? `${frontendUrl}/doc/${mDoc.publicToken}`
              : `${frontendUrl}/verify/document/${mDoc.id}`;
            try {
              const qrBuf = await this.qrService.generateQrBuffer(docQrUrl);
              const qrX = MARGIN_X + CONTENT_W - 18 - qrSize;
              doc.image(qrBuf, qrX, itemY + 4, {
                width: qrSize,
                height: qrSize,
              });
            } catch {
              // optional fallback
            }

            currentY = itemY + cardH + 6;
          }

          currentY += 6;
        }

        // ── 9. SIGNATURE & STAMP BLOCK (Smart Vertical Placement) ───────────────
        if (vis.signature !== false) {
          const STAMP_BOX_H = 60;
          const STAMP_BOX_W = 175;
          const stampNeededH = 80;
          const footerReserved = vis.footer !== false ? 35 : 0;
          const bottomReserved = 28 + footerReserved;

          if (currentY + stampNeededH + footerReserved > PAGE_H - 28) {
            doc.addPage();
            currentY = 32;
          }

          const bottomAnchorY = PAGE_H - bottomReserved - STAMP_BOX_H - 14;
          const blockY = Math.max(currentY + 10, bottomAnchorY);
          const stampX = PAGE_W - MARGIN_X - STAMP_BOX_W;

          // Verification QR only on a signed (or pre-signing legacy) report.
          if (
            vis.qrCode !== false &&
            visit.id &&
            shouldPrintQr(visit, reportCanonical(visit))
          ) {
            const qrContent = `${frontendUrl}/verify/report/${visit.id}`;
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
              drawQrBlock(doc, layout, qrBuffer, blockY, 'Vérifier en ligne', 46);
            } catch {
              /* optional */
            }
          }

          doc
            .font(fonts.bold)
            .fontSize(8.5)
            .fillColor(DEFAULT_PALETTE.textDark)
            .text('Signature et cachet du médecin :', stampX, blockY - 14);

          drawStampBlock(doc, layout, theme, {
            signature: visit.id && signatureState(visit, reportCanonical(visit)) === 'SIGNED' ? { signedAt: visit.signedAt! } : null,
            stampBoxY: blockY,
            twoBoxes: false,
            boxH: STAMP_BOX_H,
            boxW: STAMP_BOX_W,
            primaryX: stampX,
            primaryLabel: 'Cachet et signature du médecin',
            primaryBottomText: doctorName,
          });

          currentY = blockY + STAMP_BOX_H + 8;
        }

        // ── 10. FOOTER ────────────────────────────────────────────────────────
        if (vis.footer !== false) {
          doc.y = PAGE_H - 28 - 32;
          drawFooter(doc, layout, {
            refText: `Rapport de consultation · ID: ${visit.id}`,
            customText: hasValue(config.footerText)
              ? san(config.footerText!)
              : 'Shiffa Medical Intelligence',
          });
        }

        doc.end();
      } catch (err) {
        this.logger.error(
          `Visit Report PDF generation failed: ${(err as Error).message}`,
        );
        reject(err);
      }
    });
  }
}
