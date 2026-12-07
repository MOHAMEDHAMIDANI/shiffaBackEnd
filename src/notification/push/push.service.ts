import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PushDeviceEntity } from './push-device.entity';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

/**
 * Phone push notifications through Expo's free push service (it relays to Firebase / APNs).
 * Every in-app notification is also pushed to the user's phones, so it arrives with the app
 * closed. Never throws: a push failure must not break the notification itself.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(@InjectRepository(PushDeviceEntity) private readonly devices: Repository<PushDeviceEntity>) {}

  async register(userId: string, token: string, platform?: string) {
    const existing = await this.devices.findOne({ where: { token } });
    if (existing) {
      existing.userId = userId; // a phone used by another account now
      existing.platform = platform === 'ios' ? 'ios' : 'android';
      await this.devices.save(existing);
      return { ok: true };
    }
    await this.devices.save(this.devices.create({ userId, token, platform: platform === 'ios' ? 'ios' : 'android' }));
    return { ok: true };
  }

  async unregister(userId: string, token: string) {
    await this.devices.delete({ userId, token });
    return { ok: true };
  }

  /**
   * Alarm notifications (dose due, blood needed nearby) go to the app's "alarm_v1" Android channel:
   * its own ringtone and full priority. A phone whose app has no such channel shows it as usual.
   */
  static alarmKind(data?: Record<string, any>): 'dose' | 'blood' | null {
    if (data?.type === 'MEDICATION_DOSE_REMINDER') return 'dose';
    if (data?.category === 'BLOOD_DONATION' && data?.requestId) return 'blood';
    return null;
  }

  async sendToUser(userId: string, msg: { title: string; body: string; data?: Record<string, any> }) {
    const alarm = PushService.alarmKind(msg.data);
    try {
      const rows = await this.devices.find({ where: { userId } });
      if (!rows.length) return;
      const messages = rows.map((d) => ({
        to: d.token,
        title: msg.title?.slice(0, 120),
        body: msg.body?.slice(0, 500),
        data: alarm ? { ...(msg.data ?? {}), alarm } : (msg.data ?? {}),
        sound: alarm ? 'shiffa_alarm.wav' : 'default',
        priority: 'high',
        channelId: alarm ? 'alarm_v1' : 'default',
      }));
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) },
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(10_000),
      });
      const json: any = await res.json().catch(() => null);
      // Forget phones where the app was uninstalled.
      const dead: string[] = [];
      (json?.data ?? []).forEach((ticket: any, i: number) => {
        if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') dead.push(rows[i].token);
      });
      if (dead.length) await this.devices.delete({ token: In(dead) });
    } catch (e: any) {
      this.logger.warn(`Push to user ${userId} failed: ${e?.message ?? e}`);
    }
  }
}
