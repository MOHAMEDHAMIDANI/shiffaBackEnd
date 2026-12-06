import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SpecialtyRecordService, SpecialtyActor } from './specialty-record.service';
import { specialtyModules } from '../catalog/specialty-catalog.service';
import { getRecordType } from './record-types';

/** Minimal in-memory TypeORM repository (find/findOne with plain equality + In/IsNull). */
function fakeRepo<T extends { id?: string }>() {
  const rows: any[] = [];
  let n = 0;
  const match = (row: any, where: any) =>
    Object.entries(where ?? {}).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && '_type' in v) {
        if (v._type === 'isNull') return row[k] == null;
        if (v._type === 'in') return v._value.includes(row[k]);
      }
      return row[k] === v;
    });
  return {
    rows,
    create: (x: any) => ({ ...x }),
    save: async (x: any) => {
      if (!x.id) {
        x.id = `id-${++n}`;
        x.createdAt = new Date();
        rows.push(x);
      }
      x.updatedAt = new Date();
      return x;
    },
    findOne: async ({ where }: any) => rows.find((r) => match(r, where)) ?? null,
    find: async ({ where }: any) => rows.filter((r) => match(r, where)),
  };
}

function setup(opts: { sex?: 'FEMALE' | 'MALE'; bookletActive?: any; visits?: Record<string, { patientId: string; status: string; signedAt?: Date | null }> } = {}) {
  const records = fakeRepo();
  const episodes = fakeRepo();
  const booklet = { savePregnancy: jest.fn(async (_p: string, _a: any, dto: any) => ({ id: dto.id ?? 'preg-1' })) };
  const dataSource = {
    query: jest.fn(async (sql: string, params?: any[]) => {
      if (sql.includes('FROM patient')) return [{ gender: opts.sex ?? 'FEMALE', dateOfBirth: '1992-04-10' }];
      if (sql.includes('FROM pregnancy')) return opts.bookletActive ? [opts.bookletActive] : [];
      // documents: doc-a / doc-b belong to pat-1, doc-x to another patient
      if (sql.includes('FROM medical_document')) {
        const owner: Record<string, string> = { 'doc-a': 'pat-1', 'doc-b': 'pat-1', 'doc-x': 'pat-2' };
        return (params?.[0] as string[]).filter((id) => owner[id] === params?.[1]).map((id) => ({ id }));
      }
      if (sql.includes('FROM visit')) {
        const v = opts.visits?.[params?.[0]];
        return v ? [{ signedAt: null, ...v }] : [];
      }
      return [];
    }),
  };
  const svc = new SpecialtyRecordService(records as any, episodes as any, {} as any, booklet as any, dataSource as any);
  return { svc, records, episodes, booklet };
}

const actor = (specialtyKey: string): SpecialtyActor => ({
  userId: 'user-1',
  doctorId: 'doc-1',
  facilityId: 'fac-1',
  specialtyKey,
  modules: specialtyModules(specialtyKey),
});

describe('SpecialtyRecordService', () => {
  it('a gynecologist follows a pregnancy end to end', async () => {
    const { svc, booklet, episodes } = setup();
    const gyn = actor('GYNECOLOGY');

    const ep = await svc.createEpisode('pat-1', gyn, { kind: 'PREGNANCY', data: { lmp: '2026-01-01', rh: 'NEG' } });
    expect(ep.status).toBe('ACTIVE');
    expect(ep.computed.edd).toBe('2026-10-08');
    expect(ep.flags.map((f) => f.key)).toContain('rh_neg');
    expect(booklet.savePregnancy).toHaveBeenCalledWith('pat-1', expect.objectContaining({ verified: true }), expect.objectContaining({ lmpDate: '2026-01-01' }));
    expect(episodes.rows[0].linkRef).toBe('preg-1');

    const visit = await svc.createRecord('pat-1', gyn, {
      recordType: 'ANTENATAL_VISIT',
      recordedOn: '2026-06-01',
      data: { bpSys: 150, bpDia: 95, urineProtein: '2' },
    });
    expect(visit.episodeId).toBe(ep.id);
    expect(visit.computed.ga).toBe(151);
    expect(visit.flags.map((f) => f.key)).toContain('preeclampsia');

    await svc.createRecord('pat-1', gyn, { recordType: 'DELIVERY', recordedOn: '2026-09-30', data: { mode: 'VAGINAL', birthWeight: 3200 } });
    expect(episodes.rows[0].status).toBe('DELIVERED');
    expect(booklet.savePregnancy).toHaveBeenLastCalledWith('pat-1', expect.anything(), expect.objectContaining({ id: 'preg-1', status: 'DELIVERED' }));

    const view = await svc.overview('pat-1', 'PREGNANCY');
    expect(view.records).toHaveLength(2);
    expect(view.episodes[0].banner).toBeNull(); // closed
  });

  it('refuses a record outside the doctor\'s specialty', async () => {
    const { svc } = setup();
    await expect(
      svc.createRecord('pat-1', actor('DENTAL'), { recordType: 'GYN_CONSULT', data: { breastExam: 'NORMAL' } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('needs an active pregnancy before an antenatal visit', async () => {
    const { svc } = setup();
    await expect(
      svc.createRecord('pat-1', actor('GYNECOLOGY'), { recordType: 'ANTENATAL_VISIT', data: { bpSys: 120 } }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid values with the field list', async () => {
    const { svc } = setup();
    await svc.createEpisode('pat-1', actor('GYNECOLOGY'), { kind: 'PREGNANCY', data: { lmp: '2026-01-01' } });
    await expect(
      svc.createRecord('pat-1', actor('GYNECOLOGY'), { recordType: 'ANTENATAL_VISIT', data: { bpSys: 999 } }),
    ).rejects.toMatchObject({ response: { errors: [{ field: 'bpSys' }] } });
  });

  it('no pregnancy for a male patient, and only one active pregnancy', async () => {
    const male = setup({ sex: 'MALE' });
    await expect(male.svc.createEpisode('p', actor('GYNECOLOGY'), { kind: 'PREGNANCY', data: { lmp: '2026-01-01' } })).rejects.toBeInstanceOf(BadRequestException);
    const { svc } = setup();
    await svc.createEpisode('p', actor('GYNECOLOGY'), { kind: 'PREGNANCY', data: { lmp: '2026-01-01' } });
    await expect(svc.createEpisode('p', actor('GYNECOLOGY'), { kind: 'PREGNANCY', data: { lmp: '2026-02-01' } })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a pregnancy declared by the patient in the booklet shows up for the doctor', async () => {
    const { svc, episodes } = setup({ bookletActive: { id: 'preg-9', lmp_date: '2026-03-01', gravida: 2, para: 1, recorded_by_user_id: 'u-pat' } });
    const view = await svc.overview('pat-1', 'PREGNANCY');
    expect(view.episodes).toHaveLength(1);
    expect(episodes.rows[0]).toMatchObject({ linkRef: 'preg-9', data: { lmp: '2026-03-01', gravida: 2, para: 1 } });
  });

  it('the patient keeps diaries; the neurologist reads them, other types stay closed', async () => {
    const { svc } = setup();
    const entry = await svc.createDiaryEntry('pat-1', 'patient-user', { recordType: 'SEIZURE_DIARY', data: { count: 3, durationMin: 6, kind: 'CONVULSIVE' } });
    expect(entry.doctorId).toBeNull();
    expect(entry.flags.map((f) => f.key)).toEqual(expect.arrayContaining(['status', 'cluster']));
    const glucose = await svc.createDiaryEntry('pat-1', 'patient-user', { recordType: 'GLUCOSE_LOG', data: { glucose: 0.5, moment: 'NIGHT' } });
    expect(glucose.flags.map((f) => f.key)).toEqual(['severeHypo']);

    await expect(svc.createDiaryEntry('pat-1', 'patient-user', { recordType: 'EPILEPSY_REVIEW', data: { seizures: 1 } })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.createDiaryEntry('pat-1', 'patient-user', { recordType: 'HEADACHE_DIARY', data: { intensity: 4 }, recordedOn: '2999-01-01' })).rejects.toBeInstanceOf(BadRequestException);

    const neuro = await svc.overview('pat-1', 'NEURO', ['NEURO']);
    expect(neuro.records.map((r) => r.recordType)).toEqual(['SEIZURE_DIARY']);

    // the patient changes / removes only their own diary entries, not a doctor's record
    expect((await svc.updateDiaryEntry('pat-1', entry.id, { data: { count: 1 } })).flags).toEqual([]);
    const review = await svc.createRecord('pat-1', actor('NEUROLOGY'), { recordType: 'EPILEPSY_REVIEW', data: { seizures: 2 } });
    await expect(svc.deleteDiaryEntry('pat-1', review.id)).rejects.toThrow('Diary entry not found');
    await svc.deleteDiaryEntry('pat-1', entry.id);
    expect((await svc.overview('pat-1', 'NEURO', ['NEURO'])).records.map((r) => r.recordType)).toEqual(['EPILEPSY_REVIEW']);
  });

  it('only the author removes a record', async () => {
    const { svc } = setup();
    const r = await svc.createRecord('pat-1', actor('GYNECOLOGY'), { recordType: 'GYN_CONSULT', data: { breastExam: 'NORMAL' } });
    await expect(svc.deleteRecord('pat-1', r.id, { ...actor('GYNECOLOGY'), userId: 'someone-else' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.deleteRecord('pat-1', r.id, actor('GYNECOLOGY'))).resolves.toEqual({ ok: true });
  });

  it('records go only into an open visit of the same patient', async () => {
    const { svc } = setup({
      visits: {
        open: { patientId: 'pat-1', status: 'IN_PROGRESS' },
        done: { patientId: 'pat-1', status: 'COMPLETED' },
        signed: { patientId: 'pat-1', status: 'DRAFT', signedAt: new Date() },
        other: { patientId: 'pat-2', status: 'DRAFT' },
      },
    });
    const card = actor('CARDIOLOGY');
    const bp = (visitId: string) => svc.createRecord('pat-1', card, { recordType: 'BP_FOLLOWUP', data: { bpSys: 150, bpDia: 95 }, visitId });
    const ok = await bp('open');
    expect(ok.visitId).toBe('open');
    await expect(bp('done')).rejects.toMatchObject({ response: { code: 'VISIT_CLOSED' } });
    await expect(bp('signed')).rejects.toMatchObject({ response: { code: 'VISIT_CLOSED' } });
    await expect(bp('other')).rejects.toBeInstanceOf(BadRequestException);
    await expect(bp('missing')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a record of a closed visit can no longer be changed or removed', async () => {
    const visits: Record<string, any> = { v1: { patientId: 'pat-1', status: 'IN_PROGRESS' } };
    const { svc } = setup({ visits });
    const card = actor('CARDIOLOGY');
    const r = await svc.createRecord('pat-1', card, { recordType: 'BP_FOLLOWUP', data: { bpSys: 130, bpDia: 85 }, visitId: 'v1' });
    visits.v1.status = 'COMPLETED';
    await expect(svc.updateRecord('pat-1', r.id, card, { data: { bpSys: 120, bpDia: 80 } })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.deleteRecord('pat-1', r.id, card)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a cardiologist cannot write a pregnancy record, a GP can write both', async () => {
    const { svc } = setup();
    await expect(svc.createRecord('pat-1', actor('CARDIOLOGY'), { recordType: 'GYN_CONSULT', data: { breastExam: 'NORMAL' } })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.createRecord('pat-1', actor('GENERAL_MEDICINE'), { recordType: 'DIABETES_VISIT', data: { hba1c: 7.4 } })).resolves.toMatchObject({ module: 'DIABETES' });
  });

  it("photos: only the patient's own documents, only on types that take them", async () => {
    const { svc } = setup();
    const derm = actor('DERMATOLOGY');
    const lesion = (attachments: string[]) => svc.createRecord('pat-1', derm, { recordType: 'SKIN_LESION', data: { site: 'BACK' }, attachments });
    await expect(lesion(['doc-a', 'doc-b'])).resolves.toMatchObject({ attachments: ['doc-a', 'doc-b'] });
    await expect(lesion(['doc-a', 'doc-x'])).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.createRecord('pat-1', actor('CARDIOLOGY'), { recordType: 'BP_FOLLOWUP', data: { bpSys: 120, bpDia: 80 }, attachments: ['doc-a'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('3D chart pictures: kept per chart field that has a value, dropped when the values change without new ones', async () => {
    const { svc, records } = setup();
    const derm = actor('DERMATOLOGY');
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const rec = await svc.createRecord('pat-1', derm, {
      recordType: 'SKIN_LESION',
      data: { site: 'BACK', location: { view: 'back', x: 40, y: 30, p3: [1, 2, 3] } },
      chartImages: { location: jpeg, site: jpeg, other: jpeg },
    });
    const row = records.rows.find((r: any) => r.id === rec.id);
    expect(row.chartImages).toEqual({ location: jpeg }); // only the chart field
    // not a picture, or a chart without a value: nothing kept
    const def = getRecordType('SKIN_LESION')!;
    expect(svc.checkChartImages(def, { site: 'BACK' }, { location: jpeg })).toBeNull();
    expect(svc.checkChartImages(def, { location: {} }, { location: 'data:text/html;base64,PHA+' })).toBeNull();
    expect(svc.checkChartImages(def, { location: {} }, { location: 'x'.repeat(10) })).toBeNull();
    // the values change without new pictures: the old ones go (the PDF then draws 2D)
    await svc.updateRecord('pat-1', rec.id, derm, { data: { site: 'BACK', location: { view: 'front', x: 50, y: 50 } } });
    expect(row.chartImages).toBeNull();
    // new pictures with the new values: kept
    await svc.updateRecord('pat-1', rec.id, derm, { data: { site: 'BACK', location: { view: 'front', x: 50, y: 50 } }, chartImages: { location: jpeg } });
    expect(row.chartImages).toEqual({ location: jpeg });
  });

  it('session notes are confidential: only the same specialty reads them, never the patient or the visit report', async () => {
    const { svc } = setup({ visits: { v1: { patientId: 'pat-1', status: 'IN_PROGRESS' } } });
    const psy = actor('PSYCHIATRY');
    const note = await svc.createRecord('pat-1', psy, { recordType: 'SESSION_NOTE', data: { notes: 'Private notes' }, visitId: 'v1' });
    await svc.createRecord('pat-1', psy, { recordType: 'PHQ9', data: { item1: '1', item2: '1', item3: '0', item4: '0', item5: '0', item6: '0', item7: '0', item8: '0', item9: '0' }, visitId: 'v1' });

    const types = (o: { records: Array<{ recordType: string }> }) => o.records.map((r) => r.recordType).sort();
    expect(types(await svc.overview('pat-1', 'MENTAL', specialtyModules('PSYCHIATRY')))).toEqual(['PHQ9', 'SESSION_NOTE']);
    expect(types(await svc.overview('pat-1', 'MENTAL', specialtyModules('CARDIOLOGY')))).toEqual(['PHQ9']);
    expect(types(await svc.overview('pat-1', 'MENTAL'))).toEqual(['PHQ9']); // patient portal
    expect((await svc.printableForVisit('v1')).map((b) => b.title)).toEqual(['Dépression (PHQ-9)']);
    await expect(svc.printInput('pat-1', note.id, { patientView: true })).rejects.toThrow('Record not found');
    await expect(svc.printInput('pat-1', note.id, { patientView: false, readerModules: specialtyModules('CARDIOLOGY') })).rejects.toThrow('Record not found');
    await expect(svc.printInput('pat-1', note.id, { patientView: false, readerModules: specialtyModules('PSYCHIATRY') })).resolves.toMatchObject({ id: note.id });
    // a colleague of the same specialty reads them but does not rewrite them
    await expect(svc.updateRecord('pat-1', note.id, { ...psy, userId: 'colleague' }, { data: { notes: 'x' } })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a fracture follow-up starts on the injury date', async () => {
    const { svc } = setup();
    const ep = await svc.createEpisode('pat-1', actor('ORTHOPEDICS'), { kind: 'FRACTURE', data: { site: 'DISTAL_RADIUS', side: 'LEFT', injuryDate: '2026-11-20', mechanism: 'FALL' } });
    expect(ep.startedOn).toBe('2026-11-20');
    expect(ep.flags.map((f: any) => f.key)).toContain('fragility');
    expect(ep.banner?.fr).toMatch(/^Poignet \(radius distal\) gauche · J\+\d+$/);
  });

  it('a cancer follow-up starts on the diagnosis date and its cycles belong to it', async () => {
    const { svc } = setup();
    const onco = actor('ONCOLOGY');
    const ep = await svc.createEpisode('pat-1', onco, { kind: 'CANCER', data: { site: 'BREAST', diagnosisDate: '2026-03-02', t: 'T2', n: 'N1', m: 'M0', stage: 'II', mdt: true } });
    expect(ep.startedOn).toBe('2026-03-02');
    expect(ep.banner?.fr).toBe('Sein · T2 N1 M0 · stade II');
    const cycle = await svc.createRecord('pat-1', onco, { recordType: 'CHEMO_CYCLE', data: { protocol: 'AC', cycle: 1, decision: 'GIVEN', weight: 60, height: 160 } });
    expect(cycle.episodeId).toBe(ep.id);
    await expect(svc.createRecord('pat-1', actor('NUTRITION'), { recordType: 'CHEMO_CYCLE', data: { protocol: 'AC', cycle: 2, decision: 'GIVEN', weight: 60, height: 160 } })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
