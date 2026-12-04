import { Injectable, Logger, Inject } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import { StorageService } from 'src/storage/storage.service';
import { PrescriptionPrintConfigRepository } from './prescription_print_config.repository';
import { PrescriptionPrintConfigService } from './prescription_print_config.service';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  PAGE_SIZES,
  buildThemeFromConfig,
  resolveLogoBuffer,
  resolveFontSet,
  drawLetterhead,
  drawHeader,
  drawPatientBar,
  drawSectionTitle,
  drawStampBlock,
  drawFooter,
  LayoutCtx,
  HeaderContext,
} from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

@Injectable()
export class PrescriptionPrintConfigTemplateService {
  private readonly logger = new Logger(
    PrescriptionPrintConfigTemplateService.name,
  );

  constructor(
    private readonly storageService: StorageService,
    private readonly configRepo: PrescriptionPrintConfigRepository,
    private readonly printConfigService: PrescriptionPrintConfigService,
    @Inject(PDF_LOGO_CACHE)
    private readonly logoCache: Map<string, Buffer>,
  ) {}

  /**
   * Uploads a logo file to the public 'profile' bucket under 'print-templates',
   * and saves the resulting CDN URL to the doctor's print config.
   * Cleans up the previous logo from storage and invalidates memory cache.
   */
  async uploadLogo(
    doctorId: string,
    file: Express.Multer.File,
  ): Promise<{ message: string; logoUrl: string }> {
    const existing = await this.configRepo.findByDoctor(doctorId);
    const oldUrl = existing?.logoUrl;

    if (oldUrl) {
      this.logoCache.delete(oldUrl);
    }

    // The old logo is removed below, only after the new one is saved
    const uploadResult = await this.storageService.uploadFile(file, {
      bucket: 'profile',
      folder: 'print-templates',
    });

    const publicUrl = uploadResult.publicUrl;

    if (existing) {
      await this.configRepo.update(existing.id, { logoUrl: publicUrl });
    } else {
      await this.configRepo.create({
        doctorId,
        logoUrl: publicUrl,
        showLogo: true,
      });
    }

    if (oldUrl && oldUrl !== publicUrl) {
      await this.storageService
        .deleteFromUrl('profile', oldUrl)
        .catch((err) =>
          this.logger.warn(
            `Failed to clean up old logo "${oldUrl}": ${err.message}`,
          ),
        );
    }

    return {
      message: 'Logo mis à jour avec succès',
      logoUrl: publicUrl,
    };
  }

  async removeLogo(doctorId: string): Promise<{ message: string }> {
    const existing = await this.configRepo.findByDoctor(doctorId);
    if (existing?.logoUrl) {
      this.logoCache.delete(existing.logoUrl);
      await this.storageService
        .deleteFromUrl('profile', existing.logoUrl)
        .catch((err) =>
          this.logger.warn(`Failed to delete logo file from storage: ${err.message}`),
        );
      await this.configRepo.update(existing.id, { logoUrl: null });
    }
    return { message: 'Logo supprimé avec succès' };
  }

  /**
   * Uploads a full-page letterhead background image and saves it to the doctor's config.
   * Cleans up the previous letterhead image from storage and cache so templates do not pile up.
   */
  async uploadLetterhead(
    doctorId: string,
    file: Express.Multer.File,
  ): Promise<{ message: string; letterheadImageUrl: string }> {
    const existing = await this.configRepo.findByDoctor(doctorId);
    const oldUrl = existing?.letterheadImageUrl;

    if (oldUrl) {
      this.logoCache.delete(oldUrl);
    }

    // The old letterhead is removed below, only after the new one is saved
    const uploadResult = await this.storageService.uploadFile(file, {
      bucket: 'profile',
      folder: 'print-letterheads',
    });

    const publicUrl = uploadResult.publicUrl;

    if (existing) {
      await this.configRepo.update(existing.id, {
        letterheadImageUrl: publicUrl,
      });
    } else {
      await this.configRepo.create({
        doctorId,
        letterheadImageUrl: publicUrl,
        showLogo: true,
      });
    }

    if (oldUrl && oldUrl !== publicUrl) {
      await this.storageService
        .deleteFromUrl('profile', oldUrl)
        .catch((err) =>
          this.logger.warn(
            `Failed to clean up old letterhead "${oldUrl}": ${err.message}`,
          ),
        );
    }

    return {
      message: 'Modèle de papier à en-tête importé avec succès',
      letterheadImageUrl: publicUrl,
    };
  }

  async removeLetterhead(doctorId: string): Promise<{ message: string }> {
    const existing = await this.configRepo.findByDoctor(doctorId);
    if (existing?.letterheadImageUrl) {
      this.logoCache.delete(existing.letterheadImageUrl);
      await this.storageService
        .deleteFromUrl('profile', existing.letterheadImageUrl)
        .catch((err) =>
          this.logger.warn(
            `Failed to delete letterhead file from storage: ${err.message}`,
          ),
        );
      await this.configRepo.update(existing.id, { letterheadImageUrl: null });
    }
    return { message: 'Modèle de papier à en-tête supprimé avec succès' };
  }

  /**
   * Generates a realistic preview PDF of the chosen document type
   * using the doctor's resolved print configuration (colors, fonts, logo, letterhead).
   */
  async generatePreview(
    doctorId: string,
    docType: 'prescription' | 'order' | 'letter' | 'report',
  ): Promise<Buffer> {
    const config = await this.printConfigService.findEffectiveConfig(doctorId);
    const vis = config.fieldMap;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);

    const isA4 = docType === 'report';
    const preset = isA4 ? PAGE_SIZES.A4 : PAGE_SIZES.A5;
    const pageW = preset.width;
    const pageH = preset.height;
    const margin = preset.margin;
    const marginX = preset.marginX ?? margin;
    const contentW = preset.contentW;

    const layout: LayoutCtx = { margin: marginX, contentW, fonts };

    // Resolve logo buffer if configured
    let logoBuffer: Buffer | null = null;
    if (config.showLogo !== false && config.logoUrl) {
      logoBuffer = await resolveLogoBuffer(
        config.logoUrl,
        this.logoCache,
        this.logger,
      );
    }

    // Resolve letterhead buffer if configured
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
        const doc = embedFonts(new PDFDocument({
          size: [pageW, pageH],
          margins: {
            top: margin,
            bottom: margin,
            left: marginX,
            right: marginX,
          },
          bufferPages: true,
          autoFirstPage: true,
        }));

        const chunks: Buffer[] = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', (e) => reject(e));

        // Stationery margin offsets: 1 mm = 2.835 pt
        const MM_TO_PT = 2.835;
        const headerClearance = Math.round((config.headerMarginTop ?? 0) * MM_TO_PT);
        const footerClearance = Math.round((config.footerMarginBottom ?? 0) * MM_TO_PT);
        if (headerClearance > 0) {
          doc.y = margin + headerClearance;
        }
        const effectivePageBottom = pageH - margin - footerClearance;

        // 1. Decorative Letterhead background
        if (letterheadBuffer) {
          drawLetterhead(doc, letterheadBuffer, pageW, pageH, this.logger);
        }

        // 2. Header
        const headerCtx: HeaderContext = {
          clinicName: 'Clinique Médicale Espoir',
          contactLine: '12 Rue Didouche Mourad, Alger · Tél: +213 21 00 00 00',
          doctorLine: 'Dr. Mohammed Benali · Médecine Générale',
          ordreNumber: '16/12345',
        };

        await drawHeader(
          doc,
          layout,
          theme,
          headerCtx,
          logoBuffer,
          config,
          this.logger,
        );

        // 3. Patient Bar
        drawPatientBar(doc, layout, theme, {
          patientName: 'Amina Khelifi',
          rightInfo: 'Âge : 34 ans  · Sexe : F',
        });

        // 4. Content according to document type
        if (docType === 'prescription') {
          drawSectionTitle(doc, layout, theme, 'PRESCRIPTION MÉDICALE');

          const sampleMeds = [
            {
              name: 'AMOXICILLINE / ACIDE CLAVULANIQUE 1g',
              posology: '1 sachet matin et soir au milieu des repas pendant 7 jours',
              note: 'Bien respecter la durée du traitement prescrit.',
            },
            {
              name: 'PARACÉTAMOL 1000mg',
              posology: '1 comprimé en cas de douleur ou fièvre, espacer de 6h (Max 3g/j)',
              note: 'Ne pas associer avec un autre médicament contenant du paracétamol.',
            },
            {
              name: 'CÉTIRIZINE 10mg',
              posology: '1 comprimé le soir au coucher pendant 5 jours',
              note: '',
            },
          ];

          sampleMeds.forEach((med, idx) => {
            doc
              .font(fonts.bold)
              .fontSize(9.5)
              .fillColor(theme.textDark)
              .text(`${idx + 1}. ${med.name}`, layout.margin + 4, doc.y, {
                width: contentW - 8,
              });

            doc
              .font(fonts.regular)
              .fontSize(8.5)
              .fillColor(theme.accent)
              .text(`   Posologie : ${med.posology}`, layout.margin + 4, doc.y + 2, {
                width: contentW - 8,
              });

            if (med.note) {
              doc
                .font(fonts.italic)
                .fontSize(7.5)
                .fillColor(theme.textMuted)
                .text(`   Note : ${med.note}`, layout.margin + 4, doc.y + 1, {
                  width: contentW - 8,
                });
            }
            doc.y += 8;
          });
        } else if (docType === 'order') {
          drawSectionTitle(doc, layout, theme, 'EXAMENS DEMANDÉS');

          const sampleExams = [
            'Numération Formule Sanguine (NFS) complète',
            'Glycémie à jeun + HbA1c',
            'Bilan lipidique complet (Cholestérol Total, HDL, LDL, Triglycérides)',
            'Bilan rénal : Urée sanguine, Créatininémie, Clairance',
            'Protéine C-Réactive (CRP ultrasensible)',
          ];

          sampleExams.forEach((exam) => {
            doc
              .font(fonts.regular)
              .fontSize(9)
              .fillColor(theme.textDark)
              .text(`•  ${exam}`, layout.margin + 8, doc.y + 2, {
                width: contentW - 16,
              });
            doc.y += 4;
          });
        } else if (docType === 'letter') {
          drawSectionTitle(doc, layout, theme, 'MOTIF DE CONSULTATION & ORIENTATION');

          const sampleParagraphs = [
            'Cher(e) Confrère,',
            "Je vous adresse Mme Amina Khelifi, âgée de 34 ans, que je suis pour des épisodes récurrents d'asthénie et céphalées depuis 3 semaines.",
            "L'examen clinique initial met en évidence une tension artérielle à 135/85 mmHg, un examen cardio-pulmonaire sans anomalie auscultatoire notable, et un bilan biologique de première intention sans signe d'appel évident.",
            "Je sollicite votre avis spécialisé et la réalisation d'explorations complémentaires si vous le jugez opportun.",
            'Confraternellement,',
          ];

          sampleParagraphs.forEach((p) => {
            doc
              .font(fonts.regular)
              .fontSize(8.5)
              .fillColor(theme.textDark)
              .text(p, layout.margin + 4, doc.y + 2, {
                width: contentW - 8,
                lineGap: 3,
              });
            doc.y += 6;
          });
        } else {
          // report (A4)
          drawSectionTitle(doc, layout, theme, 'DONNÉES CLINIQUES & PARAMÈTRES VITAUX');

          const vitals = [
            'Tension artérielle: 125/80 mmHg',
            'Fréquence cardiaque: 72 bpm',
            'Température: 37.1 °C',
            'SpO2: 99%',
            'Poids: 62 kg · IMC: 22.1 kg/m²',
          ];
          vitals.forEach((v) => {
            doc
              .font(fonts.regular)
              .fontSize(8.5)
              .fillColor(theme.textDark)
              .text(`• ${v}`, layout.margin + 6, doc.y + 2);
            doc.y += 3;
          });

          doc.y += 8;
          drawSectionTitle(doc, layout, theme, 'DIAGNOSTIC & OBSERVATIONS');
          doc
            .font(fonts.regular)
            .fontSize(8.5)
            .fillColor(theme.textDark)
            .text(
              "Consultation de contrôle sans particularité évolutive défavorable. Bon contrôle clinique. Traitement d'entretien poursuivi à posologie stable avec surveillance trimestrielle.",
              layout.margin + 4,
              doc.y + 2,
              { width: contentW - 8, lineGap: 3 },
            );
          doc.y += 10;
        }

        // 5. Stamp & Signature Block
        const stampBoxH = 68;
        const stampBoxW = isA4 ? 200 : 150;
        const stampY = Math.max(doc.y + 16, effectivePageBottom - 120);

        drawStampBlock(doc, layout, theme, {
          stampBoxY: stampY,
          twoBoxes: false,
          boxH: stampBoxH,
          boxW: stampBoxW,
          primaryX: pageW - marginX - stampBoxW,
          primaryLabel: 'Signature et Cachet du Médecin',
          primaryBottomText: 'Dr. Mohammed Benali',
        });

        // 6. Optional QR Block for preview demonstration
        if (vis.qrCode !== false) {
          // Draw a placeholder QR frame in bottom left
          doc
            .rect(marginX, stampY + 4, 50, 50)
            .lineWidth(0.5)
            .strokeColor(theme.stampBorder)
            .stroke();
          doc
            .font(fonts.italic)
            .fontSize(6)
            .fillColor(theme.textLight)
            .text('QR Aperçu', marginX, stampY + 22, {
              width: 50,
              align: 'center',
            });
          doc
            .font(fonts.regular)
            .fontSize(6)
            .fillColor(theme.textLight)
            .text('Vérifiable en ligne', marginX - 2, stampY + 56, {
              width: 54,
              align: 'center',
            });
        }

        // 7. Footer
        if (vis.footer !== false) {
          doc.y = effectivePageBottom - 12;
          drawFooter(doc, layout, {
            refText: `Aperçu ${docType.toUpperCase()} · Shiffa Medical Intelligence`,
            customText: config.footerText || undefined,
          });
        }

        doc.end();
      } catch (err) {
        this.logger.error(
          `Preview PDF generation failed: ${(err as Error).message}`,
        );
        reject(err);
      }
    });
  }

  /**
   * Resets the doctor's print customization to factory defaults:
   * - Deletes uploaded letterhead template and logo from storage.
   * - Invalidates in-memory caches.
   * - Removes the doctor's custom print config record.
   * - Resolves and returns the clinic/branch fallback logo.
   */
  async resetConfig(doctorId: string): Promise<{
    message: string;
    clinicLogoUrl: string | null;
  }> {
    const existing = await this.configRepo.findByDoctor(doctorId);
    if (existing) {
      if (existing.letterheadImageUrl) {
        this.logoCache.delete(existing.letterheadImageUrl);
        await this.storageService
          .deleteFromUrl('profile', existing.letterheadImageUrl)
          .catch((err) =>
            this.logger.warn(
              `Failed to delete letterhead on reset: ${err.message}`,
            ),
          );
      }
      if (existing.logoUrl) {
        this.logoCache.delete(existing.logoUrl);
        await this.storageService
          .deleteFromUrl('profile', existing.logoUrl)
          .catch((err) =>
            this.logger.warn(`Failed to delete logo on reset: ${err.message}`),
          );
      }
      await this.configRepo.remove(existing.id);
    }

    const clinicLogoUrl =
      await this.printConfigService.resolveClinicLogo(doctorId);

    return {
      message: 'Configuration d\'impression réinitialisée avec succès',
      clinicLogoUrl,
    };
  }
}
