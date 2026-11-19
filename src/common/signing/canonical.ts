import * as crypto from 'crypto';

/**
 * Canonical content of each signable document type.
 *
 * Only fields that appear on the printed document and matter clinically are
 * included — never timestamps that change on every save (updatedAt,
 * durationMinutes, status…). If any of these change after signing, the
 * signature no longer matches: the QR disappears from the PDF and the verify
 * page reports the document as modified.
 */

/** Deterministic JSON: object keys sorted recursively, undefined → null. */
export function stableStringify(value: unknown): string {
  const normalize = (v: any): any => {
    if (v === undefined) return null;
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(normalize);
    const out: Record<string, any> = {};
    for (const k of Object.keys(v).sort()) out[k] = normalize(v[k]);
    return out;
  };
  return JSON.stringify(normalize(value));
}

export function computeCanonicalHash(payload: unknown): string {
  return crypto
    .createHash('sha256')
    .update(stableStringify(payload), 'utf8')
    .digest('hex');
}

export interface SignatureFields {
  signedAt?: Date | null;
  canonicalHash?: string | null;
  docSignature?: string | null;
  signedByDoctorId?: string | null;
  signatureLegacy?: boolean;
}

export type SignatureState = 'SIGNED' | 'MODIFIED' | 'LEGACY' | 'UNSIGNED';

/** Cheap check (hash compare, no crypto verify) for PDFs and list views. */
export function signatureState(
  doc: SignatureFields,
  payload: unknown,
): SignatureState {
  if (doc.signedAt && doc.canonicalHash) {
    return computeCanonicalHash(payload) === doc.canonicalHash
      ? 'SIGNED'
      : 'MODIFIED';
  }
  if (doc.signatureLegacy) return 'LEGACY';
  return 'UNSIGNED';
}

/** Whether a printed copy should carry the verification QR code. */
export function shouldPrintQr(doc: SignatureFields, payload: unknown): boolean {
  const s = signatureState(doc, payload);
  return s === 'SIGNED' || s === 'LEGACY';
}

const day = (d: Date | string | null | undefined) =>
  d ? new Date(d).toISOString().slice(0, 10) : null;
const trim = (v: unknown) => (typeof v === 'string' ? v.trim() : v ?? null);

// ─── Letters / certificates ─────────────────────────────────────────────────
export function letterCanonical(letter: {
  id?: string;
  doctorId?: string | null;
  patientId?: string | null;
  visitId?: string | null;
  title?: string | null;
  body?: string | null;
  category?: string | null;
  createdAt?: Date | string | null;
}) {
  return {
    kind: 'letter',
    id: letter.id ?? null,
    doctorId: letter.doctorId ?? null,
    patientId: letter.patientId ?? null,
    visitId: letter.visitId ?? null,
    category: letter.category ?? null,
    title: trim(letter.title),
    body: trim(letter.body),
    issuedDate: day(letter.createdAt),
  };
}

// ─── Lab / imaging orders ───────────────────────────────────────────────────
export function orderCanonical(order: any, detail?: any) {
  const d = detail || order?.detail || {};
  const tests = Array.isArray(d.requestedTests)
    ? d.requestedTests
        .map((t: any) => (typeof t === 'string' ? t : t?.testName || t?.name || ''))
        .map((s: string) => s.trim())
        .filter(Boolean)
        .sort()
    : null;
  return {
    kind: 'order',
    id: order?.id ?? null,
    accessionNumber: order?.accessionNumber ?? null,
    type: order?.type ?? null,
    patientId: order?.patientId ?? null,
    visitId: order?.visitId ?? null,
    requesterId: order?.requesterId ?? null,
    priority: order?.priority ?? null,
    clinicalIndication: trim(order?.clinicalIndication),
    specialInstructions: trim(order?.specialInstructions),
    detail: {
      modality: d.modality ?? null,
      bodyRegion: trim(d.bodyRegion),
      clinicalHistorySummary: trim(d.clinicalHistorySummary),
      requestedTests: tests,
      requestTitle: trim(d.requestTitle),
      instructions: trim(d.instructions),
    },
    issuedDate: day(order?.createdAt),
  };
}

// ─── Consultation report (visit) ────────────────────────────────────────────
export function reportCanonical(visit: any) {
  const diag = (Array.isArray(visit?.diagnosis) ? visit.diagnosis : [])
    .map((x: any) => (typeof x === 'string' ? x : x?.text || ''))
    .map((s: string) => s.trim())
    .filter(Boolean);
  const structured = (Array.isArray(visit?.structuredDiagnosis) ? visit.structuredDiagnosis : [])
    .map((x: any) => ({ code: x?.code ?? null, label: trim(x?.labelFr) }));
  const chronic = (Array.isArray(visit?.chronicConditions) ? visit.chronicConditions : [])
    .map((x: any) => ({ code: x?.code ?? null, label: trim(x?.labelFr ?? x?.label) }));
  const v = visit?.vitals || {};
  return {
    kind: 'report',
    id: visit?.id ?? null,
    doctorId: visit?.doctorId ?? null,
    patientId: visit?.patientId ?? null,
    visitDate: day(visit?.visitDate || visit?.createdAt),
    chiefComplaint: trim(visit?.chiefComplaint),
    vitals: {
      weight: v.weight ?? null,
      height: v.height ?? null,
      bp: v.bp ?? null,
      temp: v.temp ?? null,
    },
    diagnosis: diag,
    structuredDiagnosis: structured,
    chronicConditions: chronic,
    notes: trim(visit?.notes),
  };
}

// ─── Radiology report (original or addendum) ───────────────────────────────
/**
 * What the radiologist signs: the report content, the exam it belongs to and
 * the patient. An addendum is signed on its own (its text + the original id).
 */
export function radiologyReportCanonical(result: any, order?: any, detail?: any) {
  const o = order || result?.order || {};
  const d = detail || o?.detail || {};
  return {
    kind: 'radiology_report',
    id: result?.id ?? null,
    parentResultId: result?.parentResultId ?? null,
    version: result?.version ?? 1,
    orderId: result?.orderId ?? o?.id ?? null,
    accessionNumber: o?.accessionNumber ?? null,
    patientId: o?.patientId ?? null,
    modality: d?.modality ?? null,
    bodyRegion: trim(d?.bodyRegion),
    studyInstanceUid: result?.dicomStudyInstanceUid ?? null,
    reportHtml: trim(result?.reportHtml),
    findings: trim(result?.findings),
    impression: trim(result?.impression),
    recommendations: trim(result?.recommendations),
    addendumText: trim(result?.addendumText),
    isCritical: !!result?.isCritical,
    criticalFindingNote: trim(result?.criticalFindingNote),
    reportDate: day(result?.finalizedAt),
  };
}
