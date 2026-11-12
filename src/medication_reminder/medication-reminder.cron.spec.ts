import { MedicationReminderService } from './medication-reminder.service';

/**
 * The dose cron fires every minute over a 0–6 min window. A dose must be
 * notified only when claimDoseNotification wins (UPDATE affected 1 row).
 */
describe('MedicationReminderService dose cron de-duplication', () => {
  const now = new Date();
  const inThreeMinutes = new Date(now.getTime() + 3 * 60_000);
  const hhmm = `${String(inThreeMinutes.getHours()).padStart(2, '0')}:${String(inThreeMinutes.getMinutes()).padStart(2, '0')}`;

  function build(affectedSequence: number[]) {
    const reminder = {
      id: 'r1',
      userId: 'u1',
      medicationName: 'Doliprane',
      dosage: '1',
      unit: 'comprimé',
      scheduleTimes: [hhmm],
      daysOfWeek: [],
    };
    const qbReminders: any = {
      where: () => qbReminders,
      andWhere: () => qbReminders,
      getMany: async () => [reminder],
    };
    const reminderRepo: any = { createQueryBuilder: () => qbReminders };

    let call = 0;
    const qbLog: any = {
      insert: () => qbLog,
      into: () => qbLog,
      values: () => qbLog,
      orIgnore: () => qbLog,
      update: () => qbLog,
      set: () => qbLog,
      where: () => qbLog,
      andWhere: () => qbLog,
      execute: jest.fn(async () => ({ affected: affectedSequence[call++] ?? 0 })),
    };
    const logRepo: any = { createQueryBuilder: () => qbLog };
    const inApp = { send: jest.fn(async () => undefined) };
    const service = new MedicationReminderService(reminderRepo, logRepo, inApp as any);
    return { service, inApp };
  }

  it('sends when the claim succeeds', async () => {
    // insert → affected 1, update (claim) → affected 1
    const { service, inApp } = build([1, 1]);
    await service.handleDoseRemindersCron();
    expect(inApp.send).toHaveBeenCalledTimes(1);
  });

  it('does not send when the dose was already claimed by a previous run', async () => {
    // insert ignored (row exists) → 0, claim update → 0 (notifiedAt already set)
    const { service, inApp } = build([0, 0]);
    await service.handleDoseRemindersCron();
    expect(inApp.send).not.toHaveBeenCalled();
  });
});
