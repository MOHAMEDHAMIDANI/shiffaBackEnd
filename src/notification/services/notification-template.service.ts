import { Injectable } from '@nestjs/common';
import {
  NOTIFICATION_TEMPLATES,
  NotificationTemplate,
} from '../templates/notification-templates';

@Injectable()
export class NotificationTemplateService {
  /**
   * Render a notification template for a given event type and language.
   * Replaces {{placeholder}} patterns with context values.
   */
  render(
    eventType: string,
    language: string,
    context: Record<string, any> = {},
  ): NotificationTemplate {
    const templates = NOTIFICATION_TEMPLATES[eventType];
    if (!templates) {
      return {
        title: eventType,
        body: JSON.stringify(context),
      };
    }

    // Fall back: requested language → 'ar' → 'en' → first available
    const template =
      templates[language] ||
      templates['ar'] ||
      templates['en'] ||
      Object.values(templates)[0];

    return {
      title: this.interpolate(template.title, context),
      body: this.interpolate(template.body, context),
    };
  }

  /**
   * Replace {{key}} placeholders with values from context.
   */
  private interpolate(text: string, context: Record<string, any>): string {
    return text.replace(/\{\{(\w+)\}\}/g, (match, key) => {
      const value = context[key];
      if (value === undefined || value === null) return ''; // never show a raw {{placeholder}} to a user
      return String(value);
    });
  }

  /**
   * Get available languages for a given event type.
   */
  getAvailableLanguages(eventType: string): string[] {
    const templates = NOTIFICATION_TEMPLATES[eventType];
    return templates ? Object.keys(templates) : [];
  }

  /**
   * Check if a template exists for a given event type.
   */
  hasTemplate(eventType: string): boolean {
    return !!NOTIFICATION_TEMPLATES[eventType];
  }
}
