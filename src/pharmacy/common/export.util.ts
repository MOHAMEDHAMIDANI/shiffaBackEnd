import { StreamableFile } from '@nestjs/common';
import * as XLSX from 'xlsx';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean | null | undefined | Date;
}

/**
 * Builds a CSV, XLSX or PDF download (XpertPharm plan step 17 §E — every list is
 * exportable). CSV is UTF-8 with BOM and `;` separator so French Excel opens it.
 * PDF is a landscape table (see tablePdf); it resolves asynchronously.
 */
export function buildExport<T>(
  rows: T[],
  columns: ExportColumn<T>[],
  filename: string,
  format: ExportFormat,
): StreamableFile | Promise<StreamableFile> {
  if (format === 'pdf') return tablePdf(rows, columns, filename);
  const data = rows.map((row) =>
    Object.fromEntries(columns.map((c) => [c.header, normalize(c.value(row))])),
  );
  const sheet = XLSX.utils.json_to_sheet(data, { header: columns.map((c) => c.header) });

  if (format === 'csv') {
    const csv = '﻿' + XLSX.utils.sheet_to_csv(sheet, { FS: ';' });
    return new StreamableFile(Buffer.from(csv, 'utf8'), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="${filename}.csv"`,
    });
  }

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Export');
  const buffer: Buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  return new StreamableFile(buffer, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    disposition: `attachment; filename="${filename}.xlsx"`,
  });
}

function normalize(v: unknown): string | number | boolean | null {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
}

/**
 * Landscape A4 table: title (from the file name) and date, column widths sized
 * to the content, header repeated on every page, zebra rows, page numbers.
 * Built-in fonts only cover Latin text: other scripts are replaced (san()).
 */
async function tablePdf<T>(rows: T[], columns: ExportColumn<T>[], filename: string): Promise<StreamableFile> {
  const doc = embedFonts(new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, bufferPages: true, info: { Title: filename } }));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const cell = (v: unknown) => {
    const n = normalize(v);
    if (n === null) return '';
    if (typeof n === 'number') return n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/\u202f|\u00a0/g, ' ');
    if (typeof n === 'boolean') return n ? 'Oui' : 'Non';
    return san(n);
  };
  const data = rows.map((r) => columns.map((c) => cell(c.value(r))));
  const numeric = columns.map((_, i) => data.length > 0 && data.every((r) => r[i] === '' || /^-?[\d\s]+(,\d+)?$/.test(r[i]!)));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  // Column widths ~ longest content (capped), scaled to the page width
  const weights = columns.map((c, i) => Math.min(40, Math.max(san(c.header).length, ...data.slice(0, 300).map((r) => r[i]!.length), 4)));
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / total) * width);
  const fontSize = columns.length > 12 ? 6.5 : columns.length > 8 ? 7.5 : 8.5;
  const rowPad = 4;

  const title = san(filename.replace(/[-_]/g, ' ').replace(/\d{4} \d{2} \d{2}$/, '').trim());
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#272A37').text(title.charAt(0).toUpperCase() + title.slice(1), left, 30);
  doc.font('Helvetica').fontSize(8.5).fillColor('#6b7280')
    .text(`${new Date().toLocaleString('fr-FR')} · ${rows.length} ligne(s)`, left, 50);
  let y = 70;

  const drawHeader = () => {
    doc.rect(left, y, width, fontSize + rowPad * 2 + 2).fill('#272A37');
    let x = left;
    doc.font('Helvetica-Bold').fontSize(fontSize).fillColor('#ffffff');
    columns.forEach((c, i) => {
      doc.text(san(c.header), x + 3, y + rowPad, { width: widths[i]! - 6, align: numeric[i] ? 'right' : 'left', lineBreak: false, ellipsis: true });
      x += widths[i]!;
    });
    y += fontSize + rowPad * 2 + 2;
    doc.font('Helvetica').fillColor('#111827');
  };
  drawHeader();

  data.forEach((r, idx) => {
    const h = Math.max(...r.map((v, i) => doc.heightOfString(v || ' ', { width: widths[i]! - 6 }))) + rowPad * 2;
    if (y + h > doc.page.height - 40) {
      doc.addPage();
      y = 32;
      drawHeader();
    }
    if (idx % 2 === 1) doc.rect(left, y, width, h).fill('#f5f7fb').fillColor('#111827');
    let x = left;
    r.forEach((v, i) => {
      doc.text(v, x + 3, y + rowPad, { width: widths[i]! - 6, align: numeric[i] ? 'right' : 'left' });
      x += widths[i]!;
    });
    y += h;
  });
  if (!data.length) doc.font('Helvetica-Oblique').fontSize(9).fillColor('#6b7280').text('Aucune ligne', left, y + 8);

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Writing below the bottom margin would make pdfkit open a new page
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor('#9ca3af')
      .text(`Shiffa · ${i + 1}/${range.count}`, left, doc.page.height - 26, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return new StreamableFile(await done, { type: 'application/pdf', disposition: `attachment; filename="${filename}.pdf"` });
}
