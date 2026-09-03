import { Injectable, Logger } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import * as crypto from 'crypto';
import { SupabaseService } from 'src/supabase/supabase.service';
import { ConfigService } from '@nestjs/config';
import { InvoiceEntity } from './entity/invoice.entity';
import { DataSource } from 'typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';

@Injectable()
export class InvoicePdfService {
  private readonly logger = new Logger(InvoicePdfService.name);
  private readonly encryptionKey: Buffer;
  private readonly algorithm = 'aes-256-cbc';

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
  ) {
    const secret =
      this.configService.get<string>('ENCRYPTION_SECRET') ||
      'shiffa-default-secret-32-chars-!!!';
    this.encryptionKey = crypto.scryptSync(secret, 'salt', 32);
  }

  async generateAndUpload(invoice: InvoiceEntity): Promise<string> {
    const pdfBuffer = await this.generatePdfBuffer(invoice);
    const encryptedBuffer = this.encrypt(pdfBuffer);

    // Create a mock file object for SupabaseService.uploadFile
    const file: any = {
      buffer: encryptedBuffer,
      originalname: `invoice-${invoice.invoiceNumber}.pdf.enc`,
      mimetype: 'application/octet-stream',
    };

    const result = await this.supabaseService.uploadFile(file, {
      bucket: 'invoice',
      folder: 'invoice',
      upsert: true,
    });
    return result.publicUrl;
  }

  async downloadAndDecrypt(publicUrl: string): Promise<Buffer> {
    const encryptedBuffer =
      await this.supabaseService.downloadFromUrl(publicUrl);
    return this.decrypt(encryptedBuffer);
  }

  private encrypt(buffer: Buffer): Buffer {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(
      this.algorithm,
      this.encryptionKey,
      iv,
    );
    const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
    // Prepend IV to the encrypted data
    return Buffer.concat([iv, encrypted]);
  }

  private decrypt(buffer: Buffer): Buffer {
    const iv = buffer.slice(0, 16);
    const encryptedData = buffer.slice(16);
    const decipher = crypto.createDecipheriv(
      this.algorithm,
      this.encryptionKey,
      iv,
    );
    return Buffer.concat([decipher.update(encryptedData), decipher.final()]);
  }

  private async generatePdfBuffer(invoice: InvoiceEntity): Promise<Buffer> {
    const patientRepo = this.dataSource.getRepository(PatientEntity);
    const doctorRepo = this.dataSource.getRepository(DoctorEntity);
    const clinicRepo = this.dataSource.getRepository(ClinicEntity);

    const patient = invoice.patientId
      ? await patientRepo.findOne({
          where: { id: invoice.patientId },
          relations: ['user'],
        })
      : null;
    const doctor = invoice.doctorId
      ? await doctorRepo.findOne({
          where: { id: invoice.doctorId },
          relations: ['user'],
        })
      : null;
    const clinic = invoice.clinicId
      ? await clinicRepo.findOne({ where: { id: invoice.clinicId } })
      : null;

    const clinicName = clinic ? clinic.name : 'SHIFFA CLINIC';
    const patientName = patient
      ? `${patient.firstName} ${patient.lastName}`
      : (invoice.patientName || 'N/A');
    const doctorName =
      doctor && doctor.user
        ? `Dr. ${doctor.user.firstName} ${doctor.user.lastName}`
        : 'N/A';

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc
        .fontSize(22)
        .font('Helvetica-Bold')
        .text(clinicName, { align: 'center' });
      doc
        .fontSize(12)
        .font('Helvetica')
        .text('Facture Médicale', { align: 'center' });
      doc.moveDown(2);

      // Invoice Info (Top Left)
      doc.fontSize(10).font('Helvetica');
      const startY = doc.y;
      doc.text(`Facture N°: ${invoice.invoiceNumber || 'Brouillon'}`);
      doc.text(`Date: ${invoice.createdAt.toLocaleDateString('fr-FR')}`);
      doc.text(`Statut: ${invoice.status}`);

      // Patient & Doctor Info (Top Right)
      doc.y = startY;
      doc.text(`Patient: ${patientName}`, 300, doc.y, { align: 'right' });
      doc.text(`Médecin: ${doctorName}`, 300, doc.y, { align: 'right' });
      doc.moveDown(2);

      // Table Header
      // Ensure horizontal alignment across pages
      const tableTop = doc.y;
      doc.font('Helvetica-Bold');
      doc.text('Description', 50, tableTop, { width: 280 });
      doc.text('Qté', 330, tableTop, { width: 50, align: 'right' });
      doc.text('Prix Unit.', 380, tableTop, { width: 80, align: 'right' });
      doc.text('Total', 460, tableTop, { width: 85, align: 'right' });

      doc
        .moveTo(50, doc.y + 5)
        .lineTo(545, doc.y + 5)
        .stroke();
      doc.moveDown(1.5);

      // Items
      doc.font('Helvetica');
      invoice.items.forEach((item) => {
        const itemY = doc.y;
        doc.text(item.description, 50, itemY, { width: 280 });
        doc.text(String(item.quantity), 330, itemY, {
          width: 50,
          align: 'right',
        });
        doc.text(`${Number(item.unitPrice).toFixed(2)} DZD`, 380, itemY, {
          width: 80,
          align: 'right',
        });
        doc.text(`${Number(item.total).toFixed(2)} DZD`, 460, itemY, {
          width: 85,
          align: 'right',
        });
        doc.moveDown(0.8);
      });

      doc
        .moveTo(50, doc.y + 5)
        .lineTo(545, doc.y + 5)
        .stroke();
      doc.moveDown(1.5);

      // Summary
      const summaryLeft = 350;
      doc.text(`Sous-total:`, summaryLeft, doc.y);
      doc.text(
        `${Number(invoice.subtotal).toFixed(2)} DZD`,
        summaryLeft,
        doc.y,
        { align: 'right', width: 195 },
      );
      doc.moveDown(0.5);

      if (
        Number(invoice.discountAmount) > 0 ||
        Number(invoice.discountPct) > 0
      ) {
        const discountVal =
          Number(invoice.discountAmount) +
          (Number(invoice.subtotal) * Number(invoice.discountPct)) / 100;
        doc.text(`Remise:`, summaryLeft, doc.y);
        doc.text(`-${discountVal.toFixed(2)} DZD`, summaryLeft, doc.y, {
          align: 'right',
          width: 195,
        });
        doc.moveDown(0.5);
      }

      if (!invoice.isTaxExempt && invoice.taxType !== 'EXEMPT') {
        doc.text(`TVA (${invoice.taxRate}%):`, summaryLeft, doc.y);
        doc.text(
          `${Number(invoice.taxAmount).toFixed(2)} DZD`,
          summaryLeft,
          doc.y,
          { align: 'right', width: 195 },
        );
        doc.moveDown(0.5);
      }

      if (Number(invoice.insuranceCoverage) > 0) {
        doc.text(`Prise en charge:`, summaryLeft, doc.y);
        doc.text(
          `-${Number(invoice.insuranceCoverage).toFixed(2)} DZD`,
          summaryLeft,
          doc.y,
          { align: 'right', width: 195 },
        );
        doc.moveDown(0.5);
      }

      doc.moveDown(0.5);
      doc.font('Helvetica-Bold').fontSize(12);
      doc.text(`Net à payer:`, summaryLeft, doc.y);
      doc.text(
        `${Number(invoice.totalAmount).toFixed(2)} DZD`,
        summaryLeft,
        doc.y,
        { align: 'right', width: 195 },
      );
      doc.moveDown(0.5);

      const paidAmount = Number(invoice.paidAmount) || 0;
      const remainingAmount = Math.max(
        0,
        Number(invoice.totalAmount) - paidAmount,
      );

      doc.font('Helvetica').fontSize(10);
      doc.text(`Montant payé:`, summaryLeft, doc.y);
      doc.text(`${paidAmount.toFixed(2)} DZD`, summaryLeft, doc.y, {
        align: 'right',
        width: 195,
      });
      doc.moveDown(0.5);

      doc.font('Helvetica-Bold').fontSize(11);
      doc.fillColor(remainingAmount > 0 ? '#be123c' : '#10b981'); // Red if remaining, Green if fully paid
      doc.text(`Reste à payer:`, summaryLeft, doc.y);
      doc.text(`${remainingAmount.toFixed(2)} DZD`, summaryLeft, doc.y, {
        align: 'right',
        width: 195,
      });
      doc.fillColor('black'); // Reset color

      // Footer
      doc.fontSize(10).font('Helvetica');
      doc.text('Merci de votre confiance.', 50, 750, {
        align: 'center',
        width: 495,
      });

      doc.end();
    });
  }
}
