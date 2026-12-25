/**
 * Where a notification takes its reader: in-app paths (no host), one builder
 * per target. Emitters put the result in `data.link`; the in-app channel turns
 * older `url` / `route` values into `link` (normalizeLink), so the web and the
 * mobile app read one key.
 */

const q = (params: Record<string, string | null | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

export type Portal = 'User' | 'Doctor' | 'Clinic' | 'Lab' | 'Radiology' | 'Pharmacy' | 'Admin';

export const links = {
  /** Doctor: the patient's file, orders tab, that order opened. */
  doctorOrder: (patientId: string | null | undefined, orderId: string) =>
    patientId
      ? `/Doctor/PatientManagement${q({ patientId, profileTab: 'orders', order: orderId })}`
      : `/Doctor/PatientManagement${q({ profileTab: 'orders', order: orderId })}`,

  /** Patient: the result / request of one of their orders. */
  patientOrder: (orderType: string | null | undefined, orderId: string) => {
    const t = String(orderType ?? '').toUpperCase();
    if (t === 'LAB') return `/User/LabResults${q({ order: orderId })}`;
    if (t === 'RADIOLOGY') return `/User/MyExams${q({ order: orderId, tab: 'results' })}`;
    return `/User/MyRequests${q({ orderId })}`;
  },

  /** Staff of the performing lab / radiology center. */
  labOrder: (orderId: string) => `/Lab/Orders${q({ order: orderId })}`,
  labResult: (orderId: string) => `/Lab/Results${q({ order: orderId })}`,
  radiologyOrder: (orderId: string) => `/Radiology/Reading${q({ orderId })}`,
  /** Imaging done by a clinic / hospital itself. */
  clinicImaging: (orderId: string) => `/Clinic/ImagingRequests${q({ orderId })}`,
  radiologyScheduling: (orderId: string) => `/Radiology/Scheduling${q({ orderId })}`,

  /** Appointment detail, on its day. */
  appointment: (
    portal: Portal,
    appointmentId: string,
    opts: { date?: string | null; clinicId?: string | null; doctorId?: string | null } = {},
  ) => {
    const params = q({ appointmentId, date: opts.date ?? null });
    if (portal === 'Doctor') return `/Doctor/appointments${params}`;
    // The front desk sees one doctor's agenda at a time: say whose.
    if (portal === 'Clinic') return `/Clinic/Appointments${q({ appointmentId, date: opts.date ?? null, doctorId: opts.doctorId ?? null })}`;
    return opts.clinicId
      ? `/User/clinic/${opts.clinicId}/appointments${params}`
      : `/User/MyClinics${params}`;
  },

  referral: (referralId: string) => `/Doctor/PatientManagement${q({ tab: 'referrals', id: referralId })}`,

  conversation: (portal: Portal, conversationId: string) => {
    const page = portal === 'Doctor' ? '/Doctor/chat' : portal === 'Clinic' ? '/Clinic/chat'
      : portal === 'Pharmacy' ? '/Pharmacy/Chat' : portal === 'Admin' ? '/Admin/Chat' : '/User/Chat';
    return `${page}${q({ conversationId })}`;
  },

  patientPrescription: (prescriptionId: string) => `/User/Medications${q({ prescription: prescriptionId })}`,
  doctorPrescription: (patientId: string) => `/Doctor/PatientManagement${q({ patientId, profileTab: 'prescriptions' })}`,
  pharmacyRx: (prescriptionId: string | null | undefined, tab = 'requests') =>
    `/Pharmacy/Dispensing${q({ tab, rx: prescriptionId ?? null })}`,
  patientPharmacyOrders: (requestId?: string | null) => `/User/MyPharmacyOrders${q({ request: requestId ?? null })}`,

  communityRequest: (requestId: string) => `/entraide${q({ request: requestId })}`,
  myCommunityRequest: (requestId: string) => `/User/CommunityRequests${q({ request: requestId })}`,

  accessRequests: (requestId?: string | null) => `/User/accessRequests${q({ request: requestId ?? null })}`,
  doctorRecords: (requestId?: string | null) => `/Doctor/MedicalRecords${q({ request: requestId ?? null })}`,

  invoice: (portal: Portal, invoiceId: string, clinicId?: string | null) =>
    portal === 'User'
      ? clinicId ? `/User/clinic/${clinicId}/billing${q({ invoice: invoiceId })}` : `/User/MyClinics`
      : `/${portal}/Billing${q({ invoice: invoiceId })}`,

  /** A clinic invites a doctor: their invitations, open from any space. */
  invitation: (requestId: string) => `/invitations${q({ id: requestId })}`,
  /** Doctors page of a facility, on the active or the pending list. */
  facilityDoctors: (facilityType: string | null | undefined, tab: 'active' | 'pending') => {
    const t = String(facilityType ?? '').toUpperCase();
    const page = t === 'LABORATORY' ? '/Lab/Biologists' : t === 'RADIOLOGY' ? '/Radiology/Radiologists' : '/Clinic/DoctorManagement';
    return `${page}${q({ tab })}`;
  },

  ticket: (ticketId: string) => `/Ticket/${ticketId}`,
  bedManagement: (portal: 'Doctor' | 'Clinic') => `/${portal}/Inpatient/BedManagement`,
};

/** A safe in-app path: starts with one "/" (no scheme, no protocol-relative URL). */
export function isInternalPath(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !/[\r\n]/.test(v);
}

/**
 * One link key: `link`, else an older `url`, else `route` (a path, or a named
 * route like "Pharmacy-Stock" → "/Pharmacy/Stock", keeping `tab`).
 */
export function normalizeLink(data: Record<string, any> | null | undefined): string | null {
  if (!data) return null;
  for (const candidate of [data.link, data.url]) {
    if (isInternalPath(candidate)) return candidate;
  }
  const route = data.route;
  if (isInternalPath(route)) return route;
  if (typeof route === 'string' && /^[A-Z][A-Za-z]*(-[A-Za-z0-9]+)+$/.test(route)) {
    return `/${route.split('-').join('/')}${q({ tab: typeof data.tab === 'string' ? data.tab : null })}`;
  }
  return null;
}

/** Portal a user normally works in, from their role (used where the event does not say). */
export function portalOfRole(role: string | null | undefined): Portal {
  switch (String(role ?? '').toUpperCase()) {
    case 'DOCTOR':
      return 'Doctor';
    case 'PHARMACIST':
    case 'PHARMACY_OWNER':
    case 'PHARMACY_TECHNICIAN':
      return 'Pharmacy';
    case 'LAB_OWNER':
    case 'LAB_TECHNICIAN':
      return 'Lab';
    case 'RADIOLOGY_OWNER':
    case 'RADIOLOGIST':
    case 'RADIOLOGY_TECHNICIAN':
      return 'Radiology';
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return 'Admin';
    case 'CLINIC_OWNER':
    case 'HOSPITAL_OWNER':
    case 'CLINIC_ADMIN':
    case 'RECEPTIONIST':
    case 'NURSE':
      return 'Clinic';
    default:
      return 'User';
  }
}

/** The thing a notification is about (for dedup keys): its first known id. */
export function subjectIdOf(data: Record<string, any> | null | undefined): string {
  if (!data) return '';
  for (const k of ['orderId', 'requestId', 'appointmentId', 'prescriptionId', 'invoiceId', 'examId', 'pageId', 'ticketId', 'enrollmentId', 'patientId', 'clinicId']) {
    if (data[k]) return String(data[k]);
  }
  return '';
}
