import { Injectable } from '@nestjs/common';
import { DocumentAccessLogEntity } from './entity/document_access_log.entity';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import { SecurityEventRepository } from './security_event.repository';
import { SecurityEventEntity } from './entity/security_event.entity';

@Injectable()
export class SecurityMonitoringService {
  constructor(
    private readonly accessLogRepository: DocumentAccessLogRepository,
    private readonly securityEventRepository: SecurityEventRepository,
  ) {}

  async detectSuspiciousActivity(
    accessLog: Partial<DocumentAccessLogEntity>,
  ): Promise<SecurityEventEntity[]> {
    const events: SecurityEventEntity[] = [];

    if (accessLog.accessedBy) {
      const massDownload = await this.detectMassDownload(
        accessLog.accessedBy,
        60,
      );
      if (massDownload) {
        const event = await this.securityEventRepository.createEvent({
          eventType: 'MASS_DOWNLOAD',
          userId: accessLog.accessedBy,
          documentId: accessLog.documentId,
          severity: 'HIGH',
          description: 'Mass download detected in short time window',
          ipAddress: accessLog.ipAddress,
          location: accessLog.location,
          wasBlocked: true,
        });
        events.push(event);
      }

      if (accessLog.location) {
        const geo = await this.detectGeographicAnomaly(
          accessLog.accessedBy,
          accessLog.location,
        );
        if (geo) {
          const event = await this.securityEventRepository.createEvent({
            eventType: 'GEOGRAPHIC_ANOMALY',
            userId: accessLog.accessedBy,
            documentId: accessLog.documentId,
            severity: 'MEDIUM',
            description: `New access location detected: ${accessLog.location}`,
            location: accessLog.location,
          });
          events.push(event);
        }
      }
    }

    return events;
  }

  async detectMassDownload(
    userId: string,
    timeWindowMinutes: number,
  ): Promise<boolean> {
    const windowStart = new Date(Date.now() - timeWindowMinutes * 60 * 1000);
    const count = await this.accessLogRepository.countAccessesSince(
      userId,
      undefined,
      windowStart,
      'DOWNLOAD',
    );
    return count >= 10;
  }

  async detectGeographicAnomaly(
    userId: string,
    currentLocation: string,
  ): Promise<boolean> {
    const recent = await this.accessLogRepository.findByUser(userId, 50);
    const locations = recent.map((entry) => entry.location).filter(Boolean);
    if (locations.length === 0) {
      return false;
    }

    return !locations.includes(currentLocation);
  }

  async detectUnusualAccessPattern(
    userId: string,
    documentId: string,
  ): Promise<boolean> {
    const lastHour = new Date(Date.now() - 60 * 60 * 1000);
    const count = await this.accessLogRepository.countAccessesSince(
      userId,
      documentId,
      lastHour,
    );
    return count > 20;
  }

  async getSecurityEvents(
    filters: Partial<SecurityEventEntity>,
  ): Promise<SecurityEventEntity[]> {
    return this.securityEventRepository.findByFilters(filters);
  }

  async getSecurityEventById(
    eventId: string,
  ): Promise<SecurityEventEntity | null> {
    return this.securityEventRepository.findById(eventId);
  }

  async calculateUserRiskScore(userId: string): Promise<number> {
    const events = await this.securityEventRepository.findByFilters({ userId });
    const base = events.reduce((score, event) => {
      switch (event.severity) {
        case 'CRITICAL':
          return score + 30;
        case 'HIGH':
          return score + 20;
        case 'MEDIUM':
          return score + 10;
        default:
          return score + 5;
      }
    }, 0);

    return Math.min(100, base);
  }
}
