import { Logger, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import {
  HeaderContext,
  LayoutCtx,
  PAGE_SIZES,
  buildThemeFromConfig,
  calcAge,
  drawFooter,
  drawHeader,
  drawLetterhead,
  drawPatientBar,
  hasValue,
  resolveFontSet,
  resolveLogoBuffer,
  san,
} from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import { specialtyPractitioner } from '../catalog/specialty-catalog.service';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';

export interface DentalDoc {
  doc: PDFKit.PDFDocument;
  done: Promise<Buffer>;
  layout: LayoutCtx;
  theme: ReturnType<typeof buildThemeFromConfig>;
  fonts: { regular: string; bold: string };
  vis: Record<string, boolean>;
  page: { width: number; height: number; margin: number; contentW: number };
  doctorName: string;
  commune: string;
  footerText?: string;
  /** Footer on every page, then end the document. */
  finish: (refText: string) => void;
}

/**
 * A4 document on the dentist's letterhead (print settings, logo, header, patient bar),
 * shared by the estimate and the gum chart.
 */
export async function openDentalDoc(
  deps: { printConfig: PrescriptionPrintConfigService; dataSource: DataSource; logoCache: Map<string, Buffer>; logger: Logger },
  input: { patientId: string; doctorUserId: string; branchId: string; title: string },
): Promise<DentalDoc> {
  const { dataSource, logger } = deps;
  const patient = await dataSource.getRepository(PatientEntity).findOne({ where: { id: input.patientId } });
  if (!patient) throw new NotFoundException('Patient not found');
  const doctor = await dataSource.getRepository(DoctorEntity).findOne({ where: { userId: input.doctorUserId } as any, relations: ['user', 'primaryBranch'] });
  const [branchRow] = await dataSource.query(`SELECT clinic_id AS "clinicId" FROM clinic_branch WHERE id = $1`, [input.branchId]);
  const clinic = branchRow?.clinicId ? await dataSource.getRepository(ClinicEntity).findOne({ where: { id: branchRow.clinicId } }) : null;

  const config = await deps.printConfig.findEffectiveConfigWithOverride((doctor?.id ?? null) as any, null);
  const vis = config.fieldMap as unknown as Record<string, boolean>;
  const theme = buildThemeFromConfig(config);
  const fonts = resolveFontSet(config);
  const page = PAGE_SIZES.A4;
  const layout: LayoutCtx = { margin: page.margin, contentW: page.contentW, fonts };

  const branch: any = doctor?.primaryBranch;
  const logoUrl = config.logoUrl || branch?.logoImageUrl || clinic?.logoImageUrl;
  const logo = config.showLogo !== false && logoUrl ? await resolveLogoBuffer(logoUrl, deps.logoCache, logger) : null;
  const letterhead = config.letterheadImageUrl ? await resolveLogoBuffer(config.letterheadImageUrl, deps.logoCache, logger) : null;
  const phone = branch?.phoneNumber || (await facilityMainPhone(dataSource, clinic?.id).catch(() => null)) || '';
  const doctorName = doctor?.user ? `Dr. ${san(doctor.user.firstName)} ${san(doctor.user.lastName)}` : 'Chirurgien-dentiste';

  const doc = embedFonts(new PDFDocument({
    size: [page.width, page.height],
    margins: { top: page.margin, bottom: page.margin, left: page.margin, right: page.margin },
    bufferPages: true,
    info: { Title: input.title, Author: doctorName },
  }));
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  if (letterhead) drawLetterhead(doc, letterhead, page.width, page.height, logger);
  if (vis.header) {
    const header: HeaderContext = {
      clinicName: san(branch?.name || clinic?.name || 'CABINET DENTAIRE'),
      contactLine: [san(branch?.address || (clinic as any)?.address || ''), phone ? `Tél : ${san(phone)}` : ''].filter(Boolean).join('  ·  '),
      doctorLine: `${doctorName}  ·  ${san(specialtyPractitioner(doctor?.specialization) || 'Chirurgien-dentiste')}`,
      ordreNumber: doctor?.ordreNumber ?? null,
    };
    await drawHeader(doc, layout, theme, header, logo, config, logger);
  }
  if (vis.patientBar) {
    const age = patient.dateOfBirth ? calcAge(new Date(patient.dateOfBirth)) : null;
    drawPatientBar(doc, layout, theme, {
      patientName: san(`${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'Patient(e)'),
      rightInfo: age !== null ? `Âge : ${age} ans` : undefined,
      barHeight: 24,
    });
  }
  const footerText = hasValue(config.footerText) ? san(config.footerText!) : undefined;
  return {
    doc, done, layout, theme, fonts, vis, page, doctorName, commune: branch?.commune || '', footerText,
    finish: (refText: string) => {
      if (vis.footer) {
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          doc.y = page.height - 28 - 30;
          drawFooter(doc, layout, { refText, customText: footerText });
        }
      }
      doc.end();
    },
  };
}
