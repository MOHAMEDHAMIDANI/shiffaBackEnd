import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as PDFDocument from 'pdfkit';
import * as fs from 'fs';
import { VisitEntity } from '../entity/visit.entity';
import { VisitLetterEntity } from '../entity/visit_letter.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { NoteEntity } from 'src/note/entity/note.entity';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import {
  PrescriptionPrintConfigService,
  DEFAULT_PRINT_CONFIG,
} from 'src/prescription_print_config/prescription_print_config.service';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';

export interface VisitReportData {
  visit: VisitEntity;
  letters?: VisitLetterEntity[];
  medicalDocuments?: MedicalDocumentEntity[];
  note?: NoteEntity | null;
  extraData?: any;
}

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 40;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 515.28 pt

// Fallback palette (used when no print config)
const C = {
  accent: '#0A6B52',
  accentLight: '#E6F4F0',
  accentMid: '#9FD9C9',
  textDark: '#0F1923',
  textMuted: '#6B7280',
  textLight: '#9CA3AF',
  divider: '#E5E7EB',
};

@Injectable()
export class VisitReportPdfService {
  private readonly logger = new Logger(VisitReportPdfService.name);
  private readonly logoCache = new Map<string, Buffer>();

  constructor(
    private readonly qrService: QrBarcodeService,
    private readonly configService: ConfigService,
    private readonly printConfigService: PrescriptionPrintConfigService,
  ) {}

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
        `Failed to resolve logo for report: ${(e as Error).message}`,
      );
      return null;
    }
  }

  private san(text: string | null | undefined): string {
    if (!text) return '';
    return String(text).replace(/[^\x00-\x7F\u00C0-\u024F]/g, '?');
  }

  private fmtDate(d: Date | string | null | undefined): string {
    if (!d) return '—';
    try {
      return format(new Date(d as string), 'dd MMMM yyyy', { locale: fr });
    } catch {
      return '—';
    }
  }

  private calcAge(dob: Date): number {
    const now = new Date();
    let years = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) years--;
    return years;
  }

  async generatePdf(
    visitOrData: VisitEntity | VisitReportData,
    extraData?: any,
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
        const doc = new PDFDocument({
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
        });

        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const doctorName = visit.doctor?.user
          ? `Dr. ${this.san(visit.doctor.user.firstName)} ${this.san(visit.doctor.user.lastName)}`
          : 'Docteur';
        const specialty =
          visit.doctor?.specialization ||
          (visit.doctor as any)?.specialty ||
          'Médecine Générale';

        const clinicName = this.san(
          (visit.branch as any)?.name ||
            visit.clinic?.name ||
            'Cabinet Médical',
        );
        const branchLoc = visit.branch
          ? [visit.branch.address, visit.branch.commune, visit.branch.wilaya]
              .filter(Boolean)
              .join(', ')
          : '';
        const locationText = this.san(
          branchLoc ||
            (visit.clinic as any)?.address ||
            'Consultation Médicale',
        );

        let patientName = 'Patient(e)';
        if (visit.patient) {
          patientName =
            `${visit.patient.firstName || ''} ${visit.patient.lastName || ''}`.trim();
        }
        patientName = this.san(patientName);

        let age: number | null = null;
        if (visit.patient?.dateOfBirth) {
          age = this.calcAge(new Date(visit.patient.dateOfBirth));
        }

        const visitDateStr = this.fmtDate(visit.visitDate || visit.createdAt);

        // ── Resolve doctor's print config ───────────────────────────────────────
        const doctorId = visit.doctorId || visit.doctor?.id;
        const config = doctorId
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

        // Resolve logo from branch or clinic
        const clinic = visit.clinic;
        const branch = visit.branch;
        const logoUrl = branch?.logoImageUrl || clinic?.logoImageUrl;
        let logoBuffer: Buffer | null = null;
        if (config.showLogo !== false && logoUrl) {
          logoBuffer = await this.resolveLogoBuffer(logoUrl);
        }

        // ── 1. CLINIC & DOCTOR HEADER (Prescription-style) ─────────────────────
        if (vis.header !== false) {
          const headerStartY = 28;
          const logoW = 64;
          const logoH = 46;
          const logoX = PAGE_W - MARGIN_X - logoW;
          const logoY = headerStartY;
          const textW = logoBuffer ? CONTENT_W - logoW - 16 : CONTENT_W;

          // Clinic name
          doc
            .font('Helvetica-Bold')
            .fontSize(13)
            .fillColor(C.textDark)
            .text(clinicName, MARGIN_X, headerStartY, { width: textW });

          // Contact / location
          if (locationText) {
            doc
              .font('Helvetica')
              .fontSize(8)
              .fillColor(C.textMuted)
              .text(locationText, MARGIN_X, doc.y + 1, { width: textW });
          }

          // Doctor name + specialty
          doc
            .font('Helvetica-Bold')
            .fontSize(11)
            .fillColor(C.textDark)
            .text(
              `${doctorName}  ·  ${this.san(specialty)}`,
              MARGIN_X,
              doc.y + 2,
              { width: textW },
            );

          // Ordre No. pill
          const ordreNumber = visit.doctor?.ordreNumber;
          if (ordreNumber) {
            const pillTxt = `N° Ordre : ${this.san(ordreNumber)}`;
            doc.fontSize(8).font('Helvetica');
            const pillW = doc.widthOfString(pillTxt) + 16;
            const pillH = 14;
            const pillY = doc.y + 4;
            doc
              .roundedRect(MARGIN_X, pillY, pillW, pillH, 7)
              .fillAndStroke(theme.accentLight, theme.accentMid);
            doc
              .fillColor(theme.accent)
              .fontSize(8)
              .font('Helvetica')
              .text(pillTxt, MARGIN_X + 8, pillY + 3, { width: pillW - 16 });
            doc.y = pillY + pillH;
          }

          // Logo on top-right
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
              this.logger.warn(`Failed to draw logo: ${(e as Error).message}`);
            }
          }

          // Ensure we're below both text and logo height
          const headerBottom = Math.max(
            doc.y,
            headerStartY + (logoBuffer ? logoH : 0),
          );
          doc.y = headerBottom + 6;

          // Accent divider line
          const dividerY = doc.y;
          doc
            .moveTo(MARGIN_X, dividerY)
            .lineTo(PAGE_W - MARGIN_X, dividerY)
            .lineWidth(1)
            .strokeColor(theme.accentMid)
            .stroke();
          doc.y = dividerY + 8;
        }

        // ── 2. PATIENT BANNER (Compact) ─────────────────────────────────────────
        let currentY = doc.y;
        if (vis.patientBar !== false) {
          const bannerY = doc.y;
          const bannerH = 40;
          doc
            .roundedRect(MARGIN_X, bannerY, CONTENT_W, bannerH, 6)
            .fill(theme.accentLight);
          doc.rect(MARGIN_X, bannerY, 3, bannerH).fill(theme.accent);

          doc
            .font('Helvetica-Bold')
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
            .font('Helvetica')
            .fontSize(8.5)
            .fillColor(C.textMuted)
            .text(patientMeta, MARGIN_X + 12, bannerY + 24);

          currentY = bannerY + bannerH + 12;
        }

        // ── Helper: Section Title ──────────────────────────────────────────────
        const renderSectionTitle = (title: string) => {
          doc.rect(MARGIN_X, currentY + 1, 2, 11).fill(theme.accent);
          doc
            .font('Helvetica-Bold')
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
        const rawNote =
          finalExtra?.noteContent || note?.content || visit.notes || '';
        const cleanNote = rawNote
          .replace(/<[^>]*>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (cleanNote) {
          renderSectionTitle('4. Observation médicale & Examen clinique');
          doc
            .font('Helvetica')
            .fontSize(9)
            .fillColor('#1E293B')
            .lineGap(3)
            .text(this.san(cleanNote), MARGIN_X + 8, currentY, {
              width: CONTENT_W - 16,
              align: 'justify',
            });
          currentY = doc.y + 10;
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

            // Document QR code
            const letQrUrl = `${frontendUrl}/verify/letter/${letItem.qrToken || letItem.id}`;
            try {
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

        // ── 9. SIGNATURE & STAMP BLOCK (Smart Vertical Placement) ──────────────
        if (vis.signature !== false) {
          const STAMP_BOX_H = 60;
          const STAMP_BOX_W = 175;
          const stampNeededH = 80;

          // If it fits on the current page before footer (at y=795), place it on page 1!
          if (currentY + stampNeededH > 795) {
            doc.addPage();
            currentY = 32;
          }

          const blockY = currentY + 10;
          const stampX = PAGE_W - MARGIN_X - STAMP_BOX_W;

          // Scannable Verification QR Code on bottom-left
          if (vis.qrCode !== false) {
            const qrContent = `${frontendUrl}/verify/report/${visit.id}`;
            try {
              const qrBuffer = await this.qrService.generateQrBuffer(qrContent);
              const qrSize = 46;
              doc.image(qrBuffer, MARGIN_X + 4, blockY, {
                width: qrSize,
                height: qrSize,
              });
              doc
                .font('Helvetica')
                .fontSize(6.5)
                .fillColor(C.textLight)
                .text('Vérifier en ligne', MARGIN_X, blockY + qrSize + 2, {
                  width: qrSize + 8,
                  align: 'center',
                });
            } catch {
              /* optional */
            }
          }

          // Doctor stamp & signature box on bottom-right
          doc
            .font('Helvetica-Bold')
            .fontSize(8.5)
            .fillColor(C.textDark)
            .text('Signature et cachet du médecin :', stampX, blockY - 14);

          doc
            .roundedRect(stampX, blockY, STAMP_BOX_W, STAMP_BOX_H, 4)
            .lineWidth(0.8)
            .strokeColor(C.divider)
            .stroke();

          doc
            .font('Helvetica')
            .fontSize(7.5)
            .fillColor(C.textLight)
            .text('Cachet et signature du médecin', stampX, blockY + 6, {
              width: STAMP_BOX_W,
              align: 'center',
            });

          doc
            .font('Helvetica-Bold')
            .fontSize(8.5)
            .fillColor(theme.accent)
            .text(doctorName, stampX, blockY + STAMP_BOX_H - 16, {
              width: STAMP_BOX_W,
              align: 'center',
            });

          currentY = blockY + STAMP_BOX_H + 8;
        }

        // ── 10. FOOTER ─────────────────────────────────────────────────────────
        if (vis.footer !== false) {
          const footerY = PAGE_H - 28;
          doc
            .moveTo(MARGIN_X, footerY - 8)
            .lineTo(PAGE_W - MARGIN_X, footerY - 8)
            .strokeColor('#E2E8F0')
            .lineWidth(0.5)
            .stroke();

          doc
            .font('Helvetica')
            .fontSize(7)
            .fillColor('#94A3B8')
            .text(
              `Rapport de consultation médicale · ID: ${visit.id} · Shiffa Medical Intelligence`,
              MARGIN_X,
              footerY - 4,
              { lineBreak: false },
            );

          const printStamp = `Impression : ${format(new Date(), 'dd/MM/yyyy HH:mm')}`;
          const stampW = doc.widthOfString(printStamp);
          doc
            .font('Helvetica')
            .fontSize(7)
            .fillColor('#94A3B8')
            .text(printStamp, PAGE_W - MARGIN_X - stampW, footerY - 4, {
              lineBreak: false,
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
