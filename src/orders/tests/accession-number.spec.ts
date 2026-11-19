import { OrdersService } from '../orders.service';
import { ancillary_order_type } from 'src/common/enum/all.enum';

/**
 * DICOM AccessionNumber (VR SH) is limited to 16 characters. Longer values
 * are truncated by scanners and the study can no longer be matched.
 */
describe('OrdersService.generateAccessionNumber', () => {
  const gen = (type: ancillary_order_type) =>
    (OrdersService.prototype as any).generateAccessionNumber.call({}, type) as string;

  it.each(Object.values(ancillary_order_type))('%s fits DICOM SH (<= 16, no spaces/backslash)', (type) => {
    const acc = gen(type as ancillary_order_type);
    expect(acc.length).toBeLessThanOrEqual(16);
    expect(acc).toMatch(/^[A-Z0-9]+$/);
  });

  it('radiology numbers start with RAD', () => {
    expect(gen(ancillary_order_type.RADIOLOGY)).toMatch(/^RAD\d{2}/);
  });

  it('is unique across a burst of calls', () => {
    const set = new Set(Array.from({ length: 2000 }, () => gen(ancillary_order_type.RADIOLOGY)));
    expect(set.size).toBe(2000); // per-process counter: no collision inside one instance
  });
});
