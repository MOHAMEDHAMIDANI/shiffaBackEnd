import { ancillary_order_type as T } from 'src/common/enum/all.enum';
import { facilityRequestRecipients } from './request-recipients';

const db = (staff: any[], owners: any[] = []) =>
  ({ query: jest.fn(async (sql: string) => (sql.includes('FROM clinic_staff') ? staff : owners)) }) as any;
const s = (user_id: string, permissions: string | null, role_permissions: string | null = null) => ({
  user_id, role: 'STAFF', permissions, role_permissions,
});

describe('staff told about a lab / imaging request', () => {
  it('only those who handle that kind of request, each once', async () => {
    const staff = [s('rad', '{PERFORM_IMAGING}'), s('rad', '{MANAGE_IMAGING_ORDERS}'), s('lab', '{MANAGE_LAB_ORDERS}'), s('desk', '{}'), s('byRole', null, '{UPLOAD_IMAGING_RESULTS}')];
    expect(await facilityRequestRecipients(db(staff), 'f', T.RADIOLOGY)).toEqual(['rad', 'byRole']);
    expect(await facilityRequestRecipients(db(staff), 'f', T.LAB)).toEqual(['lab']);
  });

  it('passes the branch to the filter', async () => {
    const d = db([s('rad', '{PERFORM_IMAGING}')]);
    await facilityRequestRecipients(d, 'f', T.RADIOLOGY, 'b');
    expect(d.query.mock.calls[0][1]).toEqual(['f', 'b']);
  });

  it('falls back to the owners when no staff can handle it', async () => {
    expect(await facilityRequestRecipients(db([s('desk', '{}')], [{ user_id: 'own' }]), 'f', T.RADIOLOGY)).toEqual(['own']);
  });

  it('nothing without a facility', async () => {
    const d = db([]);
    expect(await facilityRequestRecipients(d, null, T.RADIOLOGY)).toEqual([]);
    expect(d.query).not.toHaveBeenCalled();
  });
});
