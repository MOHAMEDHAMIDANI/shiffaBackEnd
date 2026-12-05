import { Injectable } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import * as bwipjs from 'bwip-js';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

export interface TubeLabel {
  barcode: string;
  tube: string;
  accessionNumber: string;
  patientName: string;
  birthDate: string | null;
  tests: string[];
}

/** Human names of the tube types, printed on the label (cap colour helps the nurse). */
const TUBE_LABEL: Record<string, string> = {
  EDTA: 'EDTA (violet)',
  SEC: 'Sec (rouge/jaune)',
  CITRATE: 'Citrate (bleu)',
  CITRATE_VS: 'Citrate VS (noir)',
  FLUORURE: 'Fluorure (gris)',
  HEPARINE: 'Héparine (vert)',
  URINE: 'Urines',
  URINE_24H: 'Urines 24 h',
};

const MM = 72 / 25.4;

/**
 * Tube labels: one 50 × 25 mm page per tube (thermal label printers), with
 * a Code128 barcode the analyzers and the worklist can scan.
 */
@Injectable()
export class LabLabelPdfService {
  async render(labels: TubeLabel[]): Promise<Buffer> {
    const width = 50 * MM;
    const height = 25 * MM;
    const doc = embedFonts(new PDFDocument({ size: [width, height], margin: 0, autoFirstPage: false }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

    for (const l of labels) {
      doc.addPage({ size: [width, height], margin: 0 });
      const pad = 1.5 * MM;
      doc.font('Helvetica-Bold').fontSize(6.5).text(this.ascii(l.patientName).slice(0, 34), pad, pad, {
        width: width - 2 * pad,
        lineBreak: false,
      });
      doc
        .font('Helvetica')
        .fontSize(5.5)
        .text(`${l.birthDate ?? ''}  ${l.accessionNumber}`, pad, pad + 8, { width: width - 2 * pad, lineBreak: false });
      const png = await bwipjs.toBuffer({
        bcid: 'code128',
        text: l.barcode,
        scale: 2,
        height: 7,
        includetext: true,
        textsize: 8,
        textxalign: 'center',
      });
      doc.image(png, pad, pad + 15, { fit: [width - 2 * pad, 10.5 * MM], align: 'center' });
      doc
        .font('Helvetica')
        .fontSize(5)
        .text(`${TUBE_LABEL[l.tube] ?? l.tube} · ${l.tests.join(' ')}`.slice(0, 60), pad, height - pad - 6, {
          width: width - 2 * pad,
          lineBreak: false,
        });
    }
    if (!labels.length) doc.addPage({ size: [width, height], margin: 0 });
    doc.end();
    return done;
  }

  /** Standard PDF fonts have no Arabic glyphs; names are printed in Latin letters. */
  private ascii(s: string): string {
    return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
}
