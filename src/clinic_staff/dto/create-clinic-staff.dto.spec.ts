import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateClinicStaffDto } from './create-clinic-staff.dto';

/**
 * A staff invitation with a wrong email could never be claimed ("email must be an email" on
 * the claim page): the email is checked whenever it is filled, even when a phone is given.
 */
describe('CreateClinicStaffDto — email', () => {
  const base = { clinicId: '7f0c4a51-9a8e-4c5b-9a43-2a1b1b1b1b1b', firstName: 'Amel', lastName: 'Kaci', role: 'NURSE' };
  const errorsOn = async (extra: Record<string, unknown>) => {
    const errs = await validate(plainToInstance(CreateClinicStaffDto, { ...base, ...extra }));
    return errs.map((e) => e.property);
  };

  it('refuses a non-email even with a phone', async () => {
    expect(await errorsOn({ email: 'fgfg', phoneNumber: '0550000001' })).toContain('email');
  });

  it('accepts a phone alone, an email alone, or both valid', async () => {
    expect(await errorsOn({ phoneNumber: '0550000001' })).not.toContain('email');
    expect(await errorsOn({ email: 'amel@example.com' })).not.toContain('phoneNumber');
    expect(await errorsOn({ email: 'amel@example.com', phoneNumber: '0550000001' })).toEqual([]);
  });

  it('needs at least one way to reach the person', async () => {
    const errs = await errorsOn({});
    expect(errs).toEqual(expect.arrayContaining(['email', 'phoneNumber']));
  });
});
