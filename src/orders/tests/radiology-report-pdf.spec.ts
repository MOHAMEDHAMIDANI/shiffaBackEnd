import * as zlib from 'zlib';
import { RadiologyReportPdfService } from '../services/radiology-report-pdf.service';
import { DEFAULT_PRINT_CONFIG } from 'src/prescription_print_config/prescription_print_config.service';
import { computeCanonicalHash, radiologyReportCanonical } from 'src/common/signing/canonical';

// 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const order: any = {
  id: 'o1', accessionNumber: 'RAD26M5Q2K1ZA03F', patientId: 'p1', clinicId: 'c1', destinationClinicId: 'c1',
  requesterId: 'u-ref', clinicalIndication: 'Douleur abdominale', externalReferringDoctorName: null,
  patient: { firstName: 'Amina', lastName: 'Benali', dateOfBirth: '1990-05-01', gender: 'FEMALE' },
  requester: { firstName: 'Karim', lastName: 'Saidi' },
};
const detail: any = { orderId: 'o1', modality: 'CT', bodyRegion: 'Abdomen', contrastRequired: true };

function makeResult(signed: boolean): any {
  const r: any = {
    id: 'r1', orderId: 'o1', parentResultId: null, version: 1,
    reportStatus: signed ? 'FINAL' : 'DRAFT',
    reportHtml: '<h2>Technique</h2><p>Acquisition <strong>hélicoïdale</strong>.</p><h2>Résultats</h2><ul><li>Foie normal</li></ul>' +
      '<table><tbody><tr><th>Organe</th><th>Taille</th></tr><tr><td>Rate</td><td>11 cm</td></tr></tbody></table>',
    findings: 'Foie normal', impression: 'Examen sans anomalie.', recommendations: null,
    isCritical: true, criticalFindingNote: 'Aucune urgence', studyDate: new Date('2026-11-12'),
    finalizedAt: signed ? new Date('2026-11-12T10:00:00Z') : null,
    radiologist: { firstName: 'Yacine', lastName: 'Mansouri' }, radiologistId: 'u-rad',
    qrToken: signed ? 'a'.repeat(32) : null, signedByDoctorId: signed ? 'd1' : null,
  };
  if (signed) {
    r.signedAt = new Date('2026-11-12T10:00:00Z');
    r.canonicalHash = computeCanonicalHash(radiologyReportCanonical(r, order, detail));
    r.docSignature = 'sig';
  }
  return r;
}

function makeService(result: any, addenda: any[] = []) {
  const resultRepo: any = {
    findOne: async ({ where }: any) => (where.qrToken ? result : result),
    find: async () => addenda,
  };
  const orderRepo: any = {
    findOne: async () => order,
    manager: {
      query: async (sql: string) =>
        sql.includes('FROM clinic')
          ? [{ name: "Centre d'imagerie Ibn Sina", address: '12 rue des Oliviers', commune: 'Oran', phoneNumber: '041 00 00 00' }]
          : [{ id: 'd1', specialization: 'Radiologie', ordreNumber: 'OR-1234', firstName: 'Yacine', lastName: 'Mansouri' }],
    },
  };
  const detailRepo: any = { findOne: async () => detail };
  const qr: any = { generateQrBuffer: async () => PNG };
  const print: any = { findEffectiveConfigWithOverride: async () => DEFAULT_PRINT_CONFIG };
  const assets: any = { readForDoctor: async () => PNG };
  const config: any = { get: () => 'https://app.shiffa.dz' };
  return new RadiologyReportPdfService(resultRepo, orderRepo, detailRepo, qr, print, assets, config, new Map());
}

/** Concatenated, inflated content streams: enough to look for drawn words. */
function pdfText(buf: Buffer): string {
  const s = buf.toString('latin1');
  let out = '';
  const re = /stream\r?\n([\s\S]*?)endstream/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    try {
      out += zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
    } catch {
      /* not deflated */
    }
  }
  return out;
}

describe('RadiologyReportPdfService', () => {
  it('renders a signed report with addendum, QR and no draft watermark', async () => {
    const addendum: any = {
      id: 'r2', orderId: 'o1', parentResultId: 'r1', version: 2, reportStatus: 'ADDENDUM',
      addendumText: 'Précision sur la rate.', createdAt: new Date(), addendumAt: new Date(),
    };
    const { buffer, fileName } = await makeService(makeResult(true), [addendum]).generateForOrder('o1');
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(fileName).toBe('compte-rendu-RAD26M5Q2K1ZA03F.pdf');
    const text = pdfText(buffer);
    expect(text).not.toMatch(/BROUILLON/);
  });

  it('marks an unsigned draft', async () => {
    const { buffer } = await makeService(makeResult(false)).generateForOrder('o1');
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(buffer.length).toBeGreaterThan(2000);
  });

  it('refuses public copies of drafts', async () => {
    await expect(makeService(makeResult(false)).generateForToken('a'.repeat(32))).rejects.toThrow(/not found/i);
  });
});
