import { Injectable } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import * as bwipjs from 'bwip-js';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const MM = 72 / 25.4;
const ascii = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');

function done(doc: PDFKit.PDFDocument): Promise<Buffer> {
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  return new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
}

async function qr(text: string) {
  return bwipjs.toBuffer({ bcid: 'qrcode', text, scale: 3, includetext: false });
}

/**
 * Carnet de santé PDFs. The paper booklet stays the reference: these print
 * a summary to keep with it, the QR sticker for its cover, and the sticker a
 * doctor sticks next to a vaccination (like the peel-off vial labels).
 * Standard PDF fonts have no Arabic glyphs: names print in Latin letters.
 */
@Injectable()
export class BookletPdfService {
  private frontend() {
    return process.env.FRONTEND_URL || 'http://localhost:3001';
  }

  /** Cover sticker (50 × 30 mm): QR to the booklet; shows nothing without a share code. */
  async coverSticker(token: string, name: string): Promise<Buffer> {
    const w = 50 * MM;
    const h = 30 * MM;
    const doc = embedFonts(new PDFDocument({ size: [w, h], margin: 0 }));
    const out = done(doc);
    const code = await qr(`${this.frontend()}/carnet/${token}`);
    doc.image(code, 2 * MM, 2 * MM, { width: 26 * MM });
    doc.font('Helvetica-Bold').fontSize(7).text('Carnet de sante', 30 * MM, 3 * MM, { width: 18 * MM });
    doc.font('Helvetica').fontSize(6).text(ascii(name).slice(0, 40), 30 * MM, 8 * MM, { width: 18 * MM });
    doc.fontSize(5).text('Shiffa - scannez pour le carnet numerique', 30 * MM, 18 * MM, { width: 18 * MM });
    doc.end();
    return out;
  }

  /** Vaccination sticker (70 × 35 mm) printed by the doctor for the paper booklet. */
  async vaccineSticker(
    v: { vaccine: string; dose: string | null; date: string; lot: string | null; doctor: string | null; facility: string | null; patientName: string },
    coverToken: string,
  ): Promise<Buffer> {
    const w = 70 * MM;
    const h = 35 * MM;
    const doc = embedFonts(new PDFDocument({ size: [w, h], margin: 0 }));
    const out = done(doc);
    const code = await qr(`${this.frontend()}/carnet/${coverToken}`);
    doc.image(code, w - 24 * MM, 2 * MM, { width: 22 * MM });
    const x = 3 * MM;
    const width = w - 29 * MM;
    doc.font('Helvetica-Bold').fontSize(9).text(ascii(v.vaccine).slice(0, 40), x, 3 * MM, { width });
    doc.font('Helvetica').fontSize(7);
    const lines = [
      v.dose ? `Dose : ${ascii(v.dose)}` : '',
      `Date : ${v.date.split('-').reverse().join('/')}`,
      v.lot ? `Lot : ${ascii(v.lot)}` : '',
      v.doctor ? ascii(v.doctor) : '',
      v.facility ? ascii(v.facility).slice(0, 40) : '',
      ascii(v.patientName).slice(0, 40),
    ].filter(Boolean);
    let y = 9 * MM;
    for (const l of lines) {
      doc.text(l, x, y, { width, lineBreak: false });
      y += 3.6 * MM;
    }
    doc.fontSize(5).text('Enregistre sur Shiffa', w - 24 * MM, h - 6 * MM, { width: 22 * MM, align: 'center' });
    doc.end();
    return out;
  }

  /** A4 summary of the booklet (vaccinations, allergies, history, screenings). */
  async summary(s: any): Promise<Buffer> {
    const doc = embedFonts(new PDFDocument({ size: 'A4', margin: 40 }));
    const out = done(doc);
    const W = doc.page.width - 80;
    const title = (t: string) => {
      if (doc.y > doc.page.height - 120) doc.addPage();
      doc.moveDown(0.6).font('Helvetica-Bold').fontSize(11).fillColor('#272A37').text(ascii(t));
      doc.moveTo(40, doc.y + 2).lineTo(40 + W, doc.y + 2).strokeColor('#e5e7eb').stroke();
      doc.moveDown(0.4).font('Helvetica').fontSize(9).fillColor('#111827');
    };
    const line = (t: string) => {
      if (doc.y > doc.page.height - 60) doc.addPage();
      doc.text(ascii(t), { width: W });
    };
    const p = s.patient;
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#272A37').text('Carnet de sante');
    doc.font('Helvetica').fontSize(10).fillColor('#374151').text(
      ascii(`${p.lastName ?? ''} ${p.firstName ?? ''}`) +
        (p.dateOfBirth ? `  -  ne(e) le ${p.dateOfBirth.split('-').reverse().join('/')}` : '') +
        (p.bloodType ? `  -  groupe ${p.bloodType}` : ''),
    );
    doc.fontSize(8).fillColor('#6b7280').text(`Edite le ${new Date().toLocaleDateString('fr-FR')} - document informatif, le carnet papier fait foi.`);

    title('Vaccinations');
    const plan = (s.vaccinations?.plan ?? []).filter((d: any) => d.status === 'DONE' || d.status === 'OVERDUE' || d.status === 'DUE' || d.status === 'MISSED');
    for (const d of plan) {
      const status = d.status === 'DONE' ? `fait le ${d.givenOn?.split('-').reverse().join('/')}${d.verified ? ' (verifie)' : ''}` : d.status === 'MISSED' ? 'non fait (rattrapage a voir)' : d.status === 'OVERDUE' ? 'en retard' : 'a faire';
      line(`- ${d.vaccine?.nameFr ?? ''} - ${d.label} : ${status}`);
    }
    for (const g of s.vaccinations?.others ?? []) {
      line(`- ${g.vaccine?.nameFr ?? g.label ?? 'Vaccin'} : ${g.administeredOn.split('-').reverse().join('/')}${g.verified ? ' (verifie)' : ''}`);
    }
    const labels: Record<string, string> = {
      ALLERGY: 'Allergies',
      CHRONIC: 'Maladies chroniques',
      ANTECEDENT_MEDICAL: 'Antecedents medicaux',
      ANTECEDENT_SURGICAL: 'Antecedents chirurgicaux',
      FAMILY_HISTORY: 'Antecedents familiaux',
    };
    for (const [kind, label] of Object.entries(labels)) {
      const items = s.conditions?.[kind] ?? [];
      if (!items.length) continue;
      title(label);
      for (const c of items) {
        line(`- ${c.label}${c.relative ? ` (${c.relative})` : ''}${c.reaction ? ` : ${c.reaction}` : ''}${c.status === 'RESOLVED' ? ' (gueri)' : ''}${c.verified ? ' (verifie)' : ''}`);
      }
    }
    if (s.medications?.length) {
      title('Traitements en cours');
      for (const m of s.medications) line(`- ${m.name} ${m.dosage ?? ''} ${m.unit ?? ''}`);
    }
    if (s.screenings?.length) {
      title('Depistages');
      for (const r of s.screenings) {
        line(`- ${r.name} : ${r.lastDone ? `dernier le ${r.lastDone.split('-').reverse().join('/')}` : 'jamais fait'}${r.status === 'DUE' ? ' - a faire' : ''}`);
      }
    }
    if (s.growth?.points?.length) {
      title('Croissance');
      for (const g of s.growth.points.slice(-12)) {
        line(`- ${g.measuredOn.split('-').reverse().join('/')} : ${g.weightKg != null ? `${g.weightKg} kg ` : ''}${g.heightCm != null ? `${g.heightCm} cm ` : ''}${g.headCm != null ? `PC ${g.headCm} cm` : ''}`);
      }
    }
    doc.end();
    return out;
  }
}
