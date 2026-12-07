import { EventEmitter2 } from '@nestjs/event-emitter';
import { links, normalizeLink, portalOfRole, subjectIdOf } from './notification-links';

describe('notification links', () => {
  it('builds exact pages', () => {
    expect(links.doctorOrder('p1', 'o1')).toBe('/Doctor/PatientManagement?patientId=p1&profileTab=orders&order=o1');
    expect(links.patientOrder('LAB', 'o1')).toBe('/User/LabResults?order=o1');
    expect(links.patientOrder('RADIOLOGY', 'o1')).toBe('/User/MyExams?order=o1&tab=results');
    expect(links.patientOrder('PATIENT_DOCUMENT_REQUEST', 'o1')).toBe('/User/MyRequests?orderId=o1');
    expect(links.appointment('Doctor', 'a1', { date: '2026-12-07' })).toBe('/Doctor/appointments?appointmentId=a1&date=2026-12-07');
    expect(links.appointment('User', 'a1', { clinicId: 'b1' })).toBe('/User/clinic/b1/appointments?appointmentId=a1');
    expect(links.conversation('Doctor', 'c1')).toBe('/Doctor/chat?conversationId=c1');
    expect(links.ticket('t1')).toBe('/Ticket/t1');
  });

  it('normalizes link / url / route (named routes too)', () => {
    expect(normalizeLink({ link: '/A' , url: '/B' })).toBe('/A');
    expect(normalizeLink({ url: '/User/accessRequests' })).toBe('/User/accessRequests');
    expect(normalizeLink({ route: 'Pharmacy-Stock', tab: 'expiring' })).toBe('/Pharmacy/Stock?tab=expiring');
    expect(normalizeLink({ route: '/User/Family' })).toBe('/User/Family');
  });

  it('never returns an external link', () => {
    expect(normalizeLink({ link: 'https://evil.example' })).toBeNull();
    expect(normalizeLink({ link: '//evil.example' })).toBeNull();
    expect(normalizeLink({ url: 'javascript:alert(1)' })).toBeNull();
    expect(normalizeLink({ route: 'not a route' })).toBeNull();
  });

  it('portal from role, subject id for dedup', () => {
    expect(portalOfRole('DOCTOR')).toBe('Doctor');
    expect(portalOfRole('RECEPTIONIST')).toBe('Clinic');
    expect(portalOfRole('PATIENT')).toBe('User');
    expect(subjectIdOf({ orderId: 'o1', patientId: 'p' })).toBe('o1');
    expect(subjectIdOf(undefined)).toBe('');
  });
});

describe('event wildcards (app config: wildcard, ".")', () => {
  it('"x.**" reaches three-part events, "x.*" does not', () => {
    const ee = new EventEmitter2({ wildcard: true, delimiter: '.' });
    const deep = jest.fn();
    const shallow = jest.fn();
    ee.on('billing.**', deep);
    ee.on('billing.*', shallow);
    ee.emit('billing.invoice.finalized', {});
    expect(deep).toHaveBeenCalledTimes(1);
    expect(shallow).not.toHaveBeenCalled();
  });
});
