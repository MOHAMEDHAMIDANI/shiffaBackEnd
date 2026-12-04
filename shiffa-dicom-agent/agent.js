/**
 * Shiffa DICOM Gateway Agent (v3)
 * --------------------------------
 * Runs on-site next to Orthanc. Only makes OUTBOUND HTTPS calls to Shiffa.
 * One gateway can serve several facilities (of the same owner): each one has
 * its own secret, heartbeat, commands and pause state. A study goes to the
 * facility whose worklist entry it answers (accession), else the facility
 * whose AE title the device sent it to, else the first facility.
 *
 *   - every 30 s  heartbeat: health report + command acks; receives the
 *                 desired state (ACTIVE / PAUSED) and commands from the site
 *   - every 10 s  worklist: create entries for checked-in patients, delete
 *                 entries of cancelled / finished orders
 *   - every  5 s  Orthanc change feed: queue every StableStudy for upload
 *   - continuous  upload worker: ZIP from Orthanc -> Shiffa, retried forever
 *                 with backoff (nothing is dropped while offline)
 *
 * State lives in DATA_DIR: config.json + agent.db (SQLite).
 * Runs in Docker or natively (Windows app: services + local app on 127.0.0.1,
 * see local-app.js — pairing in one click from Shiffa).
 */

'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const APP_DIR = __dirname;
require('dotenv').config({ path: path.join(APP_DIR, '.env') });

const axios = require('axios');
const FormData = require('form-data');
const { startLocalApp } = require('./local-app');
const { startAnalyzers } = require('./lab-analyzers');

/** SQLite: Node's built-in module when available (no native build needed for
 *  the Windows app), else better-sqlite3 (Docker image). Same API subset. */
function openDatabase(file) {
  try {
    // eslint-disable-next-line global-require
    const { DatabaseSync } = require('node:sqlite');
    const d = new DatabaseSync(file);
    d.exec('PRAGMA journal_mode = WAL');
    return d;
  } catch {
    // eslint-disable-next-line global-require
    const Database = require('better-sqlite3');
    const d = new Database(file);
    d.pragma('journal_mode = WAL');
    return d;
  }
}

const AGENT_VERSION = require('./package.json').version;
const DATA_DIR = process.env.DATA_DIR || path.join(APP_DIR, 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const LEGACY_CONFIG_FILE = path.join(APP_DIR, 'config.json'); // v1 location
const SHIFFA_API = (process.env.SHIFFA_API_URL || 'https://api.shiffa.dz').replace(/\/$/, '');
const ORTHANC_URL = (process.env.ORTHANC_URL || 'http://orthanc:8042').replace(/\/$/, '');
const ORTHANC_AUTH = {
  username: process.env.ORTHANC_USER || 'shiffa',
  password: process.env.ORTHANC_PASS || '',
};
const BOOT_AT = new Date().toISOString();

fs.mkdirSync(DATA_DIR, { recursive: true });

// ── Logging (kept in memory for UPLOAD_LOGS) ────────────────────────────────
const LOG_RING = [];
function log(level, ...args) {
  const line = `${new Date().toISOString()} [${level}] ${args
    .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ')}`;
  LOG_RING.push(line);
  if (LOG_RING.length > 500) LOG_RING.shift();
  (level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log)(line);
}

// ── Config ──────────────────────────────────────────────────────────────────
// v3: { apiUrl?, facilities: [{ clinicId, webhookSecret, aeTitle, clinicName }] }
// v2 (one facility): { clinicId, webhookSecret, aeTitle, orthancPort, apiUrl? },
// migrated when read.
const MAX_FACILITIES = 20;
let config = { apiUrl: null, facilities: [] };

function normalizeConfig(raw) {
  if (!raw || typeof raw !== 'object') return { apiUrl: null, facilities: [] };
  const apiUrl = raw.apiUrl || null;
  if (Array.isArray(raw.facilities)) {
    return { apiUrl, facilities: raw.facilities.filter((f) => f && f.clinicId && f.webhookSecret) };
  }
  if (raw.clinicId && raw.webhookSecret) {
    return {
      apiUrl,
      facilities: [
        { clinicId: raw.clinicId, webhookSecret: raw.webhookSecret, aeTitle: raw.aeTitle || null, clinicName: raw.clinicName || null },
      ],
    };
  }
  return { apiUrl, facilities: [] };
}

function loadConfig() {
  for (const file of [CONFIG_FILE, LEGACY_CONFIG_FILE]) {
    if (!fs.existsSync(file)) continue;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      log('ERROR', `${file} unreadable: ${e.message}`);
      continue;
    }
    // saved in the v3 shape at the v3 location (the legacy file is never read again)
    saveConfig(normalizeConfig(raw));
    return true;
  }
  return false;
}

function saveConfig(cfg) {
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
  config = cfg;
}

const facilities = () => config.facilities || [];
const facilityById = (id) => facilities().find((f) => f.clinicId === id) || null;
const label = (f) => (f.clinicName ? `"${f.clinicName}"` : f.clinicId);

function updateFacility(clinicId, patch) {
  saveConfig({ ...config, facilities: facilities().map((f) => (f.clinicId === clinicId ? { ...f, ...patch } : f)) });
}

// ── Local database ──────────────────────────────────────────────────────────
const db = openDatabase(path.join(DATA_DIR, 'agent.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE IF NOT EXISTS uploads (
    orthancStudyId TEXT PRIMARY KEY,
    studyUid       TEXT,
    accession      TEXT,
    modality       TEXT,
    description    TEXT,
    seriesCount    INTEGER DEFAULT 0,
    imageCount     INTEGER DEFAULT 0,
    documentId     TEXT,             -- set once the ZIP is stored in Shiffa
    status         TEXT NOT NULL DEFAULT 'PENDING',  -- PENDING | DONE | ORPHANED (facility disconnected)
    attempts       INTEGER NOT NULL DEFAULT 0,
    nextAttemptAt  INTEGER NOT NULL DEFAULT 0,
    lastError      TEXT,
    createdAt      TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS acks (
    id     TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    result TEXT
  );
  -- accession -> facility, recorded when its worklist entry is created
  CREATE TABLE IF NOT EXISTS routes (
    accession  TEXT PRIMARY KEY,
    clinicId   TEXT NOT NULL,
    worklistId TEXT,
    createdAt  INTEGER NOT NULL
  );
`);
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('uploads', 'clinicId', 'TEXT'); // v3: the facility the study goes to
addColumn('acks', 'clinicId', 'TEXT');

const kvGet = (k, d = null) => {
  const r = db.prepare('SELECT v FROM kv WHERE k = ?').get(k);
  return r ? r.v : d;
};
const kvSet = (k, v) =>
  db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));
const kvDel = (k) => db.prepare('DELETE FROM kv WHERE k = ?').run(k);

function queueAck(clinicId, id, status, result) {
  db.prepare('INSERT OR REPLACE INTO acks (id, status, result, clinicId) VALUES (?, ?, ?, ?)').run(
    id,
    status,
    result ? JSON.stringify(result) : null,
    clinicId,
  );
}

/** Rows written by v2 (one facility, no clinicId) belong to that facility. */
function adoptLegacyRows() {
  const first = facilities()[0];
  if (first) {
    db.prepare('UPDATE uploads SET clinicId = ? WHERE clinicId IS NULL').run(first.clinicId);
    db.prepare('UPDATE acks SET clinicId = ? WHERE clinicId IS NULL').run(first.clinicId);
    const legacyState = kvGet('desiredState');
    if (legacyState && !kvGet(`desiredState:${first.clinicId}`)) kvSet(`desiredState:${first.clinicId}`, legacyState);
  } else {
    // not connected: studies queued for a facility that was disconnected are never sent elsewhere
    db.prepare(`UPDATE uploads SET status = 'ORPHANED' WHERE clinicId IS NULL AND status = 'PENDING'`).run();
    db.prepare('DELETE FROM acks WHERE clinicId IS NULL').run();
    kvDel('lastChangeIndex');
  }
  kvDel('desiredState');
}

// ── HTTP helpers ────────────────────────────────────────────────────────────
const shiffa = axios.create({ baseURL: SHIFFA_API, timeout: 15000 });
const orthanc = axios.create({ baseURL: ORTHANC_URL, auth: ORTHANC_AUTH, timeout: 10000 });

function agentHeaders(f) {
  return { 'x-clinic-id': f.clinicId, 'x-agent-secret': f.webhookSecret };
}

function errMsg(err) {
  if (err?.response) return `HTTP ${err.response.status} ${JSON.stringify(err.response.data)?.slice(0, 300)}`;
  return err?.message || String(err);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Runtime state ───────────────────────────────────────────────────────────
let lastStudyAt = kvGet('lastStudyAt');
let orthancOk = null;
let orthancVersion = null;
let orthancAet = null;
let worklistApi = null;
let analyzers = null;

/** Per facility: { desiredState: ACTIVE | PAUSED, online, refused (401s in a row) }. */
const fstate = new Map();
function st(f) {
  let s = fstate.get(f.clinicId);
  if (!s) {
    s = { desiredState: kvGet(`desiredState:${f.clinicId}`, 'ACTIVE'), online: null, refused: 0 };
    fstate.set(f.clinicId, s);
  }
  return s;
}
const isPaused = (f) => st(f).desiredState === 'PAUSED';
function setDesiredState(f, state) {
  st(f).desiredState = state;
  kvSet(`desiredState:${f.clinicId}`, state);
}

// ── ORTHANC HEALTH ──────────────────────────────────────────────────────────
async function probeOrthanc() {
  try {
    const { data } = await orthanc.get('/system');
    orthancOk = true;
    orthancVersion = data.Version || null;
    orthancAet = data.DicomAet || null;
  } catch (err) {
    if (orthancOk !== false) log('WARN', 'Orthanc unreachable:', errMsg(err));
    orthancOk = false;
    return;
  }
  try {
    await orthanc.get('/worklists', { params: { format: 'Short' } });
    worklistApi = true;
  } catch (err) {
    worklistApi = err?.response?.status === 404 ? false : worklistApi;
    if (worklistApi === false) {
      log('ERROR', 'Orthanc has no worklist REST API. Use an Orthanc image with the Worklists plugin >= 1.12.10 (set ORTHANC_IMAGE in .env).');
    }
  }
}

// ── WORKLIST ────────────────────────────────────────────────────────────────
let syncing = false;
let routesPrunedAt = 0;
async function syncWorklist() {
  if (syncing || worklistApi === false) return;
  syncing = true;
  try {
    for (const f of facilities()) {
      if (!isPaused(f)) await syncFacilityWorklist(f);
    }
    if (Date.now() - routesPrunedAt > 3_600_000) {
      routesPrunedAt = Date.now();
      db.prepare('DELETE FROM routes WHERE createdAt < ?').run(Date.now() - 180 * 86_400_000);
    }
  } finally {
    syncing = false;
  }
}

async function syncFacilityWorklist(f) {
  const headers = agentHeaders(f);
  try {
    const { data } = await shiffa.get('/dicom-agent/pending-work', { headers });
    if (data.paused) return;

    for (const item of data.create || []) {
      try {
        const res = await orthanc.post('/worklists/create', { Tags: item.tags });
        const worklistId = res.data?.ID ?? null;
        if (item.accessionNumber) {
          db.prepare('INSERT OR REPLACE INTO routes (accession, clinicId, worklistId, createdAt) VALUES (?, ?, ?, ?)').run(
            String(item.accessionNumber).trim(),
            f.clinicId,
            worklistId,
            Date.now(),
          );
        }
        await shiffa.post('/dicom-agent/mwl-result', { orderId: item.orderId, success: true, action: 'CREATE', worklistId }, { headers });
        log('INFO', `Worklist entry created for ${item.accessionNumber} (${label(f)})`);
      } catch (err) {
        log('WARN', `Worklist create failed for ${item.accessionNumber}:`, errMsg(err));
        await shiffa
          .post('/dicom-agent/mwl-result', { orderId: item.orderId, success: false, action: 'CREATE', error: errMsg(err).slice(0, 500) }, { headers })
          .catch(() => {});
      }
    }

    for (const item of data.remove || []) {
      let ok = true;
      if (item.worklistId) {
        try {
          await orthanc.delete(`/worklists/${encodeURIComponent(item.worklistId)}`);
        } catch (err) {
          // Already gone (housekeeping deleted it after the study arrived) is fine.
          ok = err?.response?.status === 404;
          if (!ok) log('WARN', `Worklist delete failed for ${item.accessionNumber}:`, errMsg(err));
        }
      }
      await shiffa.post('/dicom-agent/mwl-result', { orderId: item.orderId, success: ok, action: 'REMOVE' }, { headers }).catch(() => {});
    }
  } catch (err) {
    if (err?.response?.status !== 401) log('WARN', `pending-work failed (${label(f)}):`, errMsg(err));
  }
}

// ── ORTHANC CHANGE FEED -> upload queue ─────────────────────────────────────
let watching = false;
async function watchChanges() {
  if (watching || !facilities().length) return;
  watching = true;
  try {
    let since = Number(kvGet('lastChangeIndex', '-1'));
    if (since < 0) {
      // First run (or just connected): start from now; studies already in Orthanc are not re-sent.
      const { data } = await orthanc.get('/changes', { params: { last: true } });
      kvSet('lastChangeIndex', data.Last ?? 0);
      return;
    }
    for (let page = 0; page < 10; page++) {
      const { data } = await orthanc.get('/changes', { params: { since, limit: 100 } });
      for (const change of data.Changes || []) {
        if (change.ChangeType === 'StableStudy') await enqueueStudy(change.ID);
        since = change.Seq;
        kvSet('lastChangeIndex', since); // persisted after the study is safely queued
      }
      if (data.Done) {
        if (typeof data.Last === 'number' && data.Last > since) kvSet('lastChangeIndex', data.Last);
        break;
      }
    }
  } catch (err) {
    if (orthancOk !== false) log('WARN', 'Change feed failed:', errMsg(err));
  } finally {
    watching = false;
  }
}

/**
 * The facility a study goes to: the one whose worklist entry it answers
 * (accession number), else the one whose AE title the device sent it to,
 * else the first facility. Shiffa then matches it to its order within that
 * facility and its departments.
 */
async function routeStudy(accession, firstInstanceId) {
  const list = facilities();
  if (list.length <= 1) return list[0]?.clinicId || null;
  if (accession) {
    const r = db.prepare('SELECT clinicId FROM routes WHERE accession = ?').get(accession);
    if (r && facilityById(r.clinicId)) return r.clinicId;
  }
  if (firstInstanceId) {
    try {
      const { data } = await orthanc.get(`/instances/${firstInstanceId}/metadata/CalledAET`, { responseType: 'text' });
      const called = String(data || '').trim().toUpperCase();
      const f = called && list.find((x) => (x.aeTitle || '').trim().toUpperCase() === called);
      if (f) return f.clinicId;
    } catch {
      /* older Orthanc: no metadata */
    }
  }
  return list[0].clinicId;
}

async function enqueueStudy(orthancStudyId) {
  const { data: study } = await orthanc.get(`/studies/${orthancStudyId}`);
  const tags = study.MainDicomTags || {};
  const accession = (tags.AccessionNumber || '').trim() || null;
  let modality = null;
  let imageCount = 0;
  let firstInstanceId = null;
  try {
    const { data: series } = await orthanc.get(`/studies/${orthancStudyId}/series`);
    modality = series[0]?.MainDicomTags?.Modality ?? null;
    imageCount = series.reduce((n, s) => n + (s.Instances?.length || 0), 0);
    firstInstanceId = series.find((s) => s.Instances?.length)?.Instances[0] ?? null;
  } catch {
    /* counts are informative only */
  }
  const clinicId = await routeStudy(accession, firstInstanceId);
  if (!clinicId) return;
  db.prepare(
    `INSERT INTO uploads (orthancStudyId, studyUid, accession, modality, description, seriesCount, imageCount, clinicId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(orthancStudyId) DO UPDATE SET
       status = 'PENDING', attempts = 0, nextAttemptAt = 0, documentId = NULL, clinicId = excluded.clinicId,
       seriesCount = excluded.seriesCount, imageCount = excluded.imageCount`,
  ).run(
    orthancStudyId,
    tags.StudyInstanceUID || null,
    accession,
    modality,
    tags.StudyDescription || null,
    (study.Series || []).length,
    imageCount,
    clinicId,
  );
  const f = facilityById(clinicId);
  log('INFO', `Study queued: ${tags.StudyInstanceUID} (accession "${accession || ''}") for ${f ? label(f) : clinicId}`);
}

// ── UPLOAD WORKER ───────────────────────────────────────────────────────────
function backoffMs(attempts) {
  return Math.min(30_000 * 2 ** Math.min(attempts, 6), 30 * 60_000); // 30 s .. 30 min
}

let uploading = false;
async function processUploads() {
  if (uploading) return;
  const active = facilities().filter((f) => !isPaused(f)).map((f) => f.clinicId);
  if (!active.length) return;
  uploading = true;
  try {
    const job = db
      .prepare(
        `SELECT * FROM uploads WHERE status = 'PENDING' AND nextAttemptAt <= ?
           AND clinicId IN (${active.map(() => '?').join(',')}) ORDER BY createdAt LIMIT 1`,
      )
      .get(Date.now(), ...active);
    if (!job) return;
    const f = facilityById(job.clinicId);
    if (!f) return;
    try {
      let documentId = job.documentId;
      if (!documentId) {
        const archive = await orthanc.get(`/studies/${job.orthancStudyId}/archive`, {
          responseType: 'stream',
          timeout: 600_000,
        });
        const form = new FormData();
        form.append('file', archive.data, `${job.studyUid || job.orthancStudyId}.zip`);
        const { data } = await shiffa.post('/dicom-agent/upload-archive', form, {
          headers: { ...agentHeaders(f), ...form.getHeaders() },
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
          timeout: 3_600_000,
        });
        documentId = data.documentId;
        db.prepare('UPDATE uploads SET documentId = ? WHERE orthancStudyId = ?').run(documentId, job.orthancStudyId);
      }
      const { data: linked } = await shiffa.post(
        '/dicom-agent/study-ready',
        {
          studyInstanceUid: job.studyUid,
          accessionNumber: job.accession,
          documentId,
          seriesCount: job.seriesCount,
          imageCount: job.imageCount,
          modality: job.modality,
          studyDescription: job.description,
        },
        { headers: agentHeaders(f) },
      );
      db.prepare(`UPDATE uploads SET status = 'DONE', lastError = NULL WHERE orthancStudyId = ?`).run(job.orthancStudyId);
      lastStudyAt = new Date().toISOString();
      kvSet('lastStudyAt', lastStudyAt);
      log('INFO', `Study ${job.studyUid} sent to ${label(f)}${linked?.matched === false ? ' (no matching order: shown as unmatched)' : ''}`);
    } catch (err) {
      const attempts = job.attempts + 1;
      db.prepare('UPDATE uploads SET attempts = ?, nextAttemptAt = ?, lastError = ? WHERE orthancStudyId = ?').run(
        attempts,
        Date.now() + backoffMs(attempts),
        errMsg(err).slice(0, 500),
        job.orthancStudyId,
      );
      log('WARN', `Upload of ${job.studyUid} failed (attempt ${attempts}), will retry:`, errMsg(err));
    }
  } finally {
    uploading = false;
  }
}

// ── HEARTBEAT + COMMANDS ────────────────────────────────────────────────────
function lanIps() {
  // Inside Docker the container IPs are useless to a technician: the installer
  // passes the host's LAN IPs in HOST_LAN_IPS.
  if (process.env.HOST_LAN_IPS) {
    return process.env.HOST_LAN_IPS.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

function diskFreeGb() {
  try {
    const s = fs.statfsSync(DATA_DIR);
    return Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10;
  } catch {
    return null;
  }
}

const pendingCount = (clinicId) =>
  clinicId
    ? db.prepare(`SELECT COUNT(*) AS n FROM uploads WHERE status = 'PENDING' AND clinicId = ?`).get(clinicId).n
    : db.prepare(`SELECT COUNT(*) AS n FROM uploads WHERE status = 'PENDING'`).get().n;

/**
 * Forget a facility that Shiffa no longer accepts (disconnected there, or
 * this gateway was replaced by another one). Nothing of it is ever sent to
 * another facility: its waiting studies stay in Orthanc, marked ORPHANED,
 * and its worklist entries are removed from the image server.
 */
async function forgetFacility(clinicId) {
  const f = facilityById(clinicId);
  if (!f) return;
  saveConfig({ ...config, facilities: facilities().filter((x) => x.clinicId !== clinicId) });
  fstate.delete(clinicId);
  const orphaned = db
    .prepare(`UPDATE uploads SET status = 'ORPHANED', lastError = 'facility disconnected' WHERE clinicId = ? AND status = 'PENDING'`)
    .run(clinicId).changes;
  db.prepare('DELETE FROM acks WHERE clinicId = ?').run(clinicId);
  kvDel(`desiredState:${clinicId}`);
  const entries = db.prepare('SELECT worklistId FROM routes WHERE clinicId = ? AND worklistId IS NOT NULL').all(clinicId);
  db.prepare('DELETE FROM routes WHERE clinicId = ?').run(clinicId);
  log(
    'WARN',
    `Disconnected from ${label(f)} in Shiffa: this gateway no longer serves it` +
      (orphaned ? ` (${orphaned} study(ies) waiting for it will not be sent).` : '.'),
  );
  for (const e of entries) await orthanc.delete(`/worklists/${encodeURIComponent(e.worklistId)}`).catch(() => {});
  if (!facilities().length) {
    kvDel('lastChangeIndex'); // a later connection starts from then, never re-sends older studies
    log('INFO', 'No facility left: waiting to be connected from Shiffa (Imaging > Gateway > "Connect this computer").');
  }
  analyzers?.refresh?.().catch(() => {});
}

/**
 * One heartbeat for one facility. strict = Shiffa was just asked to check
 * (after a disconnect from the site): a refusal is final at once. Otherwise
 * 3 refusals in a row (~90 s) are needed, never a one-off error.
 */
async function beatFacility(f, strict = false) {
  const s = st(f);
  const acks = db.prepare('SELECT * FROM acks WHERE clinicId = ?').all(f.clinicId);
  let data;
  try {
    ({ data } = await shiffa.post(
      '/dicom-agent/heartbeat',
      {
        version: AGENT_VERSION,
        bootAt: BOOT_AT,
        orthancOk,
        orthancVersion,
        worklistApi,
        lanIps: lanIps(),
        // the AE title devices use for this facility (Orthanc accepts any called AE title)
        aeTitle: f.aeTitle || orthancAet,
        dicomPort: Number(process.env.DICOM_PORT) || 4242,
        queueDepth: pendingCount(f.clinicId),
        lastStudyAt,
        diskFreeGb: diskFreeGb(),
        paused: isPaused(f),
        facilities: facilities().length,
        runtime: process.env.SHIFFA_RUNTIME || (fs.existsSync('/.dockerenv') ? 'docker' : 'native'),
        acks: acks.map((a) => ({ id: a.id, status: a.status, result: a.result ? JSON.parse(a.result) : undefined })),
      },
      { headers: agentHeaders(f), timeout: 10000 },
    ));
  } catch (err) {
    s.online = false;
    if (err?.response?.status === 401) {
      s.refused += strict ? 3 : 1;
      if (s.refused >= 3) {
        await forgetFacility(f.clinicId);
        return 'forgotten';
      }
    }
    log('WARN', `Heartbeat failed (${label(f)}):`, errMsg(err));
    return 'error';
  }
  if (acks.length) {
    const del = db.prepare('DELETE FROM acks WHERE id = ?');
    acks.forEach((a) => del.run(a.id));
  }
  s.online = true;
  s.refused = 0;
  const patch = {};
  if (data.facilityName && data.facilityName !== f.clinicName) patch.clinicName = data.facilityName;
  if (data.aeTitle && data.aeTitle !== f.aeTitle) patch.aeTitle = data.aeTitle;
  if (Object.keys(patch).length) updateFacility(f.clinicId, patch);
  if (data.desiredState && data.desiredState !== s.desiredState) {
    setDesiredState(f, data.desiredState);
    log('INFO', `${label(f)}: state changed from the site: ${data.desiredState}`);
  }
  for (const cmd of data.commands || []) await runCommand(facilityById(f.clinicId) || f, cmd);
  return 'ok';
}

let beating = false;
async function heartbeat() {
  if (beating) return;
  beating = true;
  try {
    await probeOrthanc();
    for (const f of [...facilities()]) await beatFacility(f);
  } finally {
    beating = false;
  }
}

/** Check every facility with Shiffa now (asked by the site right after a disconnect). */
async function checkNow() {
  for (let i = 0; beating && i < 100; i++) await sleep(200);
  beating = true;
  try {
    await probeOrthanc();
    for (const f of [...facilities()]) await beatFacility(f, true);
  } finally {
    beating = false;
  }
}

async function runCommand(f, cmd) {
  log('INFO', `Command received (${label(f)}): ${cmd.type}`);
  try {
    switch (cmd.type) {
      case 'PAUSE':
      case 'RESUME':
        setDesiredState(f, cmd.type === 'PAUSE' ? 'PAUSED' : 'ACTIVE');
        queueAck(f.clinicId, cmd.id, 'DONE', { state: st(f).desiredState });
        break;

      case 'RESYNC_WORKLIST':
        // The server re-flagged every checked-in order; just sync now.
        queueAck(f.clinicId, cmd.id, 'DONE', {});
        setTimeout(() => syncWorklist().catch(() => {}), 500);
        break;

      case 'ROTATE_SECRET':
        if (!cmd.payload?.newSecret) throw new Error('missing secret');
        updateFacility(f.clinicId, { webhookSecret: cmd.payload.newSecret });
        // The server completes the rotation when it sees the new secret.
        queueAck(f.clinicId, cmd.id, 'DONE', {});
        break;

      case 'ECHO_TEST': {
        const { host, port, aet } = cmd.payload || {};
        const name = 'shiffa-echo-test';
        try {
          await orthanc.put(`/modalities/${name}`, { AET: aet, Host: host, Port: Number(port) });
          await orthanc.post(`/modalities/${name}/echo`, {}, { timeout: 15000 });
          queueAck(f.clinicId, cmd.id, 'DONE', { ok: true, host, port, aet });
        } catch (err) {
          queueAck(f.clinicId, cmd.id, 'FAILED', { ok: false, host, port, aet, error: errMsg(err) });
        } finally {
          await orthanc.delete(`/modalities/${name}`).catch(() => {});
        }
        break;
      }

      case 'UPLOAD_LOGS':
        queueAck(f.clinicId, cmd.id, 'DONE', { lines: LOG_RING.slice(-300) });
        break;

      case 'UPDATE':
        await selfUpdate(f, cmd);
        break;

      case 'RESTART':
        queueAck(f.clinicId, cmd.id, 'DONE', { restartingAt: new Date().toISOString() });
        await flushAcksThenExit();
        break;

      default:
        queueAck(f.clinicId, cmd.id, 'FAILED', { error: `Unknown command ${cmd.type}` });
    }
  } catch (err) {
    queueAck(f.clinicId, cmd.id, 'FAILED', { error: errMsg(err) });
  }
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * Downloads the agent's code files from Shiffa, checks them against the
 * sha256 manifest and restarts (Docker / the Windows service start it again).
 * A changed package.json / Dockerfile / orthanc.json needs the installer.
 */
async function selfUpdate(f, cmd) {
  const manifest = cmd.payload?.manifest;
  const entry = manifest?.files?.find((x) => x.name === 'agent.js');
  if (!entry) throw new Error('manifest has no agent.js');
  if (manifest.version === AGENT_VERSION) {
    queueAck(f.clinicId, cmd.id, 'DONE', { upToDate: true, version: AGENT_VERSION });
    return;
  }
  const { data } = await shiffa.get('/dicom-agent/assets/agent.js', { responseType: 'arraybuffer' });
  const buf = Buffer.from(data);
  if (sha256(buf) !== entry.sha256) throw new Error('checksum mismatch, update refused');

  const pkgEntry = manifest.files.find((x) => x.name === 'package.json');
  let needsReinstall = false;
  if (pkgEntry && pkgEntry.sha256 !== sha256(fs.readFileSync(path.join(APP_DIR, 'package.json')))) {
    // a new version number alone is not a dependency change
    try {
      const { data: remote } = await shiffa.get('/dicom-agent/assets/package.json');
      const local = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
      needsReinstall = JSON.stringify(remote?.dependencies || {}) !== JSON.stringify(local.dependencies || {});
    } catch {
      needsReinstall = true;
    }
  }

  // other code files of the agent (checked the same way)
  for (const name of ['local-app.js', 'lab-analyzers.js']) {
    const e = manifest.files.find((x) => x.name === name);
    if (!e) continue;
    const local = path.join(APP_DIR, name);
    if (fs.existsSync(local) && sha256(fs.readFileSync(local)) === e.sha256) continue;
    const { data: extra } = await shiffa.get(`/dicom-agent/assets/${name}`, { responseType: 'arraybuffer' });
    const b = Buffer.from(extra);
    if (sha256(b) !== e.sha256) throw new Error(`checksum mismatch for ${name}, update refused`);
    fs.writeFileSync(local + '.new', b);
    fs.renameSync(local + '.new', local);
  }

  const target = path.join(APP_DIR, 'agent.js');
  fs.writeFileSync(target + '.new', buf);
  fs.copyFileSync(target, target + '.bak');
  fs.renameSync(target + '.new', target);
  queueAck(f.clinicId, cmd.id, 'DONE', {
    from: AGENT_VERSION,
    to: manifest.version,
    note: needsReinstall ? 'Dependencies changed: run the installer again to finish the update.' : undefined,
  });
  log('INFO', `Updated agent to ${manifest.version}; restarting`);
  await flushAcksThenExit();
}

/** Exit code meaning "start me again": Docker restarts always, the Windows
 *  service wrapper (WinSW) only after a non-zero exit. */
const RESTART_EXIT_CODE = 3;

async function flushAcksThenExit() {
  // commands already delivered are not delivered again: this only sends the acks
  for (const f of [...facilities()]) await beatFacility(f).catch(() => {});
  setTimeout(() => process.exit(RESTART_EXIT_CODE), 500);
}

// ── MAIN ────────────────────────────────────────────────────────────────────
function every(ms, fn) {
  const run = () => fn().catch((e) => log('ERROR', fn.name, errMsg(e)));
  run();
  return setInterval(run, ms);
}

// ── PAIRING ─────────────────────────────────────────────────────────────────
let pairing = false;

/**
 * From the local app ("Connect this computer" in Shiffa) or ACTIVATION_CODE.
 * Adds the facility to the ones this gateway serves (or renews its secret).
 * apiUrl = the Shiffa server of the page that pairs it (one installer for
 * every environment); all facilities of a gateway use the same server.
 */
async function pairWith(code, apiUrl = null) {
  if (pairing) return { ok: false, code: 'GATEWAY_BUSY', error: 'pairing in progress' };
  pairing = true;
  try {
    const want = (apiUrl || shiffa.defaults.baseURL).replace(/\/$/, '');
    // facilities disconnected in Shiffa in the meantime are dropped first
    if (facilities().length) await checkNow();
    if (facilities().length && want !== shiffa.defaults.baseURL) {
      return {
        ok: false,
        code: 'GATEWAY_OTHER_SERVER',
        error: 'This gateway is connected to another Shiffa server. Disconnect it there first.',
      };
    }
    if (facilities().length >= MAX_FACILITIES) {
      return { ok: false, code: 'GATEWAY_TOO_MANY', error: `A gateway serves at most ${MAX_FACILITIES} facilities.` };
    }
    log('INFO', 'Connecting to a facility (activation code)...');
    const { data } = await shiffa.post(
      '/dicom-agent/bootstrap',
      {
        activationCode: code,
        companions: facilities().map((f) => ({ clinicId: f.clinicId, webhookSecret: f.webhookSecret })),
      },
      { baseURL: want },
    );
    if (!data?.clinicId || !data?.webhookSecret) throw new Error('unexpected answer from Shiffa');
    const entry = {
      clinicId: data.clinicId,
      webhookSecret: data.webhookSecret,
      aeTitle: data.aeTitle || null,
      clinicName: data.clinicName || null,
    };
    const again = !!facilityById(entry.clinicId);
    shiffa.defaults.baseURL = want;
    saveConfig({
      apiUrl: apiUrl ? want : config.apiUrl || null,
      facilities: [...facilities().filter((f) => f.clinicId !== entry.clinicId), entry],
    });
    fstate.delete(entry.clinicId);
    log('INFO', `${again ? 'Reconnected to' : 'Now serving'} ${label(entry)} (AE ${entry.aeTitle}, server ${want})`);
    setTimeout(() => {
      heartbeat().catch(() => {});
      analyzers?.refresh?.().catch(() => {});
    }, 200);
    return { ok: true, clinicId: entry.clinicId, facility: entry.clinicName, aeTitle: entry.aeTitle };
  } catch (err) {
    log('WARN', 'Pairing failed:', errMsg(err));
    const body = err?.response?.data || {};
    return { ok: false, code: body.code || null, error: body.message || 'pairing failed' };
  } finally {
    pairing = false;
  }
}

function onlineOf(list) {
  if (!list.length) return null;
  const states = list.map((f) => st(f).online);
  if (states.some((x) => x === false)) return false;
  return states.every((x) => x === true) ? true : null;
}

async function localStatus() {
  const list = facilities();
  const first = list[0];
  return {
    paired: list.length > 0,
    // v2 fields (first facility), kept for older Shiffa pages
    clinicId: first?.clinicId || null,
    facility: first?.clinicName || null,
    aeTitle: first?.aeTitle || orthancAet || null,
    facilities: list.map((f) => ({
      clinicId: f.clinicId,
      name: f.clinicName || null,
      aeTitle: f.aeTitle || null,
      online: st(f).online,
      paused: isPaused(f),
      queue: pendingCount(f.clinicId),
    })),
    server: list.length ? shiffa.defaults.baseURL : null,
    maxFacilities: MAX_FACILITIES,
    lanIps: lanIps(),
    dicomPort: Number(process.env.DICOM_PORT) || 4242,
    orthanc: orthancOk,
    worklist: worklistApi,
    online: onlineOf(list),
    queue: pendingCount(null),
    lastStudyAt,
  };
}

async function main() {
  loadConfig();
  if (config.apiUrl) shiffa.defaults.baseURL = config.apiUrl.replace(/\/$/, '');
  adoptLegacyRows();
  log('INFO', `Shiffa DICOM gateway agent ${AGENT_VERSION} starting (API ${shiffa.defaults.baseURL})`);

  const localPort = Number(process.env.LOCAL_APP_PORT || 47820);
  if (localPort > 0) {
    startLocalApp({
      port: localPort,
      version: AGENT_VERSION,
      getStatus: localStatus,
      pair: pairWith,
      refresh: async () => {
        await checkNow();
        return localStatus();
      },
      log,
    });
  }
  // Lab analyzers (ASTM / HL7): declared in Shiffa (Lab > Configuration), pulled for every facility.
  try {
    analyzers = startAnalyzers({
      db,
      log,
      apiUrl: shiffa.defaults.baseURL,
      getApiUrl: () => shiffa.defaults.baseURL,
      dataDir: DATA_DIR,
      getAuth: () => facilities()[0] || null,
      getAuths: () => facilities(),
    });
  } catch (e) {
    log('ERROR', `Lab analyzers not started: ${errMsg(e)}`);
  }

  if (!facilities().length) {
    const code = (process.env.ACTIVATION_CODE || '').trim();
    if (code) {
      const r = await pairWith(code);
      if (!r.ok) log('ERROR', 'Activation code refused. Connect this computer from Shiffa > Imaging > Gateway.');
    }
  }
  if (facilities().length) log('INFO', `Serving ${facilities().map(label).join(', ')} (server ${shiffa.defaults.baseURL})`);
  else log('INFO', 'Waiting to be connected from Shiffa (Imaging > Gateway > "Connect this computer")...');

  // The loops run all the time and do nothing for a facility that is not there.
  every(30_000, heartbeat);
  every(10_000, syncWorklist);
  every(5_000, watchChanges);
  every(3_000, processUploads);
}

process.on('SIGTERM', () => {
  log('INFO', 'SIGTERM received, stopping');
  db.close();
  process.exit(0);
});

main().catch((err) => {
  log('ERROR', 'Fatal startup error:', errMsg(err));
  setTimeout(() => process.exit(1), 5000);
});
