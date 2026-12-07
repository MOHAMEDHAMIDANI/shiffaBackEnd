import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import * as Handlebars from 'handlebars';
import * as fs from 'fs';
import * as path from 'path';
import { NotificationChannel } from 'src/common/enum/all.enum';
import {
  ChannelPayload,
  DeliveryResult,
  INotificationChannel,
} from './notification-channel.interface';

/** Text from users (request titles…) must never become HTML in an email. */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Injectable()
export class EmailChannel implements INotificationChannel {
  channel = NotificationChannel.EMAIL;
  private readonly logger = new Logger(EmailChannel.name);
  private transporter: nodemailer.Transporter | null = null;
  private readonly templateCache = new Map<
    string,
    Handlebars.TemplateDelegate
  >();

  constructor(private readonly configService: ConfigService) {
    this.initTransporter();
  }

  private initTransporter() {
    const host = this.configService.get<string>('SMTP_HOST');
    const portRaw = this.configService.get('SMTP_PORT');
    const port = portRaw ? Number(portRaw) : 587;
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASS');

    if (host && user && pass) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465, // true for 465, false for other ports
        auth: {
          user,
          pass: pass.replace(/^["']|["']$/g, ''), // Strip possible quotes from env
        },
      });
      this.logger.log(`Email transporter initialized for host: ${host}`);
    } else {
      const missing = [];
      if (!host) missing.push('SMTP_HOST');
      if (!user) missing.push('SMTP_USER');
      if (!pass) missing.push('SMTP_PASS');
      this.logger.warn(
        `SMTP credentials incomplete (${missing.join(', ')}) — email notifications disabled`,
      );
    }
  }

  async send(payload: ChannelPayload): Promise<DeliveryResult> {
    if (!this.transporter) {
      return {
        success: false,
        channel: NotificationChannel.EMAIL,
        error: 'SMTP not configured',
      };
    }

    if (!payload.email) {
      return {
        success: false,
        channel: NotificationChannel.EMAIL,
        error: 'No email address',
      };
    }

    try {
      const htmlBody = payload.htmlBody || this.renderTemplate(payload);

      const fromAddress = this.configService.get<string>(
        'EMAIL_NOTIFICATION_FROM',
        '"Shiffa" <notifications@shiffa.online>',
      );

      const resendApiKey = this.configService.get<string>('RESEND_API_KEY');

      // If RESEND_API_KEY is provided, use the REST API (HTTPS port 443)
      // This completely bypasses Render's SMTP port blocking on Free tiers.
      if (resendApiKey) {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddress,
            to: payload.email,
            subject: payload.title,
            html: htmlBody,
            text: payload.message,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(`Resend API Error: ${JSON.stringify(errorData)}`);
        }

        const data = await response.json();
        return {
          success: true,
          channel: NotificationChannel.EMAIL,
          metadata: { messageId: data.id },
        };
      }

      // Fallback to Nodemailer SMTP
      if (!this.transporter) {
        throw new Error('SMTP not configured and no RESEND_API_KEY found');
      }

      const info = await this.transporter.sendMail({
        from: fromAddress,
        to: payload.email,
        subject: payload.title,
        text: payload.message,
        html: htmlBody,
      });

      return {
        success: true,
        channel: NotificationChannel.EMAIL,
        metadata: { messageId: info.messageId },
      };
    } catch (error) {
      this.logger.error(
        `Email delivery failed for ${payload.email}: ${error.message}`,
        error.stack,
      );
      return {
        success: false,
        channel: NotificationChannel.EMAIL,
        error: error.message,
      };
    }
  }

  private renderTemplate(payload: ChannelPayload): string {
    try {
      const templateName = this.getTemplateName(payload.category);
      const template = this.loadTemplate(templateName);

      if (template) {
        const frontendUrl =
          this.configService.get<string>('FRONTEND_URL') ||
          'https://shiffa.online';
        const orderId = payload.data?.orderId;
        const uploadUrl = orderId
          ? `${frontendUrl}/User/MyRequests?orderId=${orderId}`
          : `${frontendUrl}/User/MyRequests`;
        // Button to the exact page the notification is about (internal paths only).
        const link = payload.data?.link;
        const actionUrl =
          typeof link === 'string' && link.startsWith('/') && !link.startsWith('//')
            ? `${frontendUrl}${link}`
            : null;
        return template({
          title: payload.title,
          message: payload.message,
          category: payload.category,
          frontendUrl,
          uploadUrl,
          year: new Date().getFullYear(),
          ...payload.data,
          actionUrl,
          actionLabel: payload.data?.actionLabel || 'Ouvrir / فتح',
          settingsUrl: `${frontendUrl}/notifications`,
        });
      }
    } catch (error) {
      this.logger.warn(
        `Template rendering failed, using fallback: ${error.message}`,
      );
    }

    // Fallback: simple HTML
    return `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #0066cc; color: white; padding: 20px; text-align: center;">
          <h1 style="margin: 0;">Shiffa</h1>
        </div>
        <div style="padding: 20px; background: #f9f9f9;">
          <h2>${escapeHtml(payload.title)}</h2>
          <p>${escapeHtml(payload.message)}</p>
        </div>
        <div style="padding: 10px; text-align: center; color: #999; font-size: 12px;">
          <p>Shiffa Healthcare Platform</p>
        </div>
      </div>
    `;
  }

  private getTemplateName(category: string): string {
    const categoryTemplateMap: Record<string, string> = {
      APPOINTMENT_REMINDER: 'appointment-reminder',
      APPOINTMENT_CONFIRMED: 'appointment-reminder',
      APPOINTMENT_CANCELLED: 'appointment-reminder',
      APPOINTMENT_RESCHEDULED: 'appointment-reminder',
      PRESCRIPTION_READY: 'prescription-expiry',
      PRESCRIPTION_UPDATED: 'prescription-expiry',
      DOCUMENT_SHARED: 'document-shared',
      PATIENT_UPLOAD_REQUESTED: 'document-request',
      LOGIN_ALERT: 'security-alert',
      PASSWORD_CHANGED: 'security-alert',
      SECURITY_ALERT: 'security-alert',
      REGISTRATION_COMPLETE: 'registration-complete',
    };
    return categoryTemplateMap[category] || 'base-layout';
  }

  private loadTemplate(name: string): Handlebars.TemplateDelegate | null {
    if (this.templateCache.has(name)) {
      return this.templateCache.get(name)!;
    }

    try {
      const templatePath = path.join(
        __dirname,
        '..',
        'templates',
        'email',
        `${name}.hbs`,
      );
      const source = fs.readFileSync(templatePath, 'utf-8');
      const compiled = Handlebars.compile(source);
      this.templateCache.set(name, compiled);
      return compiled;
    } catch {
      return null;
    }
  }
}
