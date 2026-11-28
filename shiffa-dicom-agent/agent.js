/**
 * Shiffa DICOM Gateway Agent (v2)
 * --------------------------------
 * Runs on-site next to Orthanc. Only makes OUTBOUND HTTPS calls to Shiffa.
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
let config = {}; // { clinicId, webhookSecret, aeTitle }

function loadConfig() {
  for (const file of [CONFIG_FILE, LEGACY_CONFIG_FILE]) {
    if (fs.existsSync(file)) {
      config = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (file !== CONFIG_FILE) saveConfig(config); // migrate v1 location
      return true;
    }
  }
  return false;
}

function saveConfig(cfg) {
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
  config = cfg;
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
    status         TEXT NOT NULL DEFAULT 'PENDING',  -- PENDING | DONE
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
`);

const kvGet = (k, d = null) => {
  const r = db.prepare('SELECT v FROM kv WHERE k = ?').get(k);
  return r ? r.v : d;
};
const kvSet = (k, v) =>
  db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));

function queueAck(id, status, result) {
  db.prepare('INSERT OR REPLACE INTO acks (id, status, result) VALUES (?, ?, ?)').run(
    id,
    status,
    result ? JSON.stringify(result) : null,
  );
}

// ── HTTP helpers ────────────────────────────────────────────────────────────
const shiffa = axios.create({ baseURL: SHIFFA_API, timeout: 15000 });
const orthanc = axios.create({ baseURL: ORTHANC_URL, auth: ORTHANC_AUTH, timeout: 10000 });

function agentHeaders() {
  return { 'x-clinic-id': config.clinicId, 'x-agent-secret': config.webhookSecret };
}

function errMsg(err) {
  if (err?.response) return `HTTP ${err.response.status} ${JSON.stringify(err.response.data)?.slice(0, 300)}`;
  return err?.message || String(err);
}

// ── Runtime state ───────────────────────────────────────────────────────────
let desiredState = kvGet('desiredState', 'ACTIVE'); // ACTIVE | PAUSED
let lastStudyAt = kvGet('lastStudyAt');
let orthancOk = null;
let orthancVersion = null;
let orthancAet = null;
let worklistApi = null;

// ── PROVISIONING ────────────────────────────────────────────────────────────
async function bootstrap(code) {
  log('INFO', 'First boot: exchanging activation code...');
  const { data } = await shiffa.post('/dicom-agent/bootstrap', { activationCode: code });
  saveConfig(data);
  log('INFO', `Bootstrap successful for facility ${config.clinicId}`);
}

// ── ORTHANC HEALTH ──────────────────────────────────────────────────────────
async function probeOrthanc() {
  try {
    const { data } = await orthanc.get('/system');
    orthancOk = true;
    orthancVersion = data.Version || null;
    orthancAet = data.DicomAet || null;
  } catch (err) {
    orthancOk = false;
    log('WARN', 'Orthanc unreachable:', errMsg(err));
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
async function syncWorklist() {
  if (syncing || desiredState === 'PAUSED' || worklistApi === false) return;
  syncing = true;
  try {
    const { data } = await shiffa.get('/dicom-agent/pending-work', { headers: agentHeaders() });
    if (data.paused) return;

    for (const item of data.create || []) {
      try {
        const res = await orthanc.post('/worklists/create', { Tags: item.tags });
        await shiffa.post(
          '/dicom-agent/mwl-result',
          { orderId: item.orderId, success: true, action: 'CREATE', worklistId: res.data?.ID ?? null },
          { headers: agentHeaders() },
        );
        log('INFO', `Worklist entry created for ${item.accessionNumber}`);
      } catch (err) {
        log('WARN', `Worklist create failed for ${item.accessionNumber}:`, errMsg(err));
        await shiffa
          .post(
            '/dicom-agent/mwl-result',
            { orderId: item.orderId, success: false, action: 'CREATE', error: errMsg(err).slice(0, 500) },
            { headers: agentHeaders() },
          )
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
      await shiffa
        .post(
          '/dicom-agent/mwl-result',
          { orderId: item.orderId, success: ok, action: 'REMOVE' },
          { headers: agentHeaders() },
        )
        .catch(() => {});
    }
  } catch (err) {
    log('WARN', 'pending-work failed:', errMsg(err));
  } finally {
    syncing = false;
  }
}

// ── ORTHANC CHANGE FEED -> upload queue ─────────────────────────────────────
let watching = false;
async function watchChanges() {
  if (watching) return;
  watching = true;
  try {
    let since = Number(kvGet('lastChangeIndex', '-1'));
    if (since < 0) {
      // First run: start from now; studies already in Orthanc are not re-sent.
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

async function enqueueStudy(orthancStudyId) {
  const { data: study } = await orthanc.get(`/studies/${orthancStudyId}`);
  const tags = study.MainDicomTags || {};
  let modality = null;
  let imageCount = 0;
  try {
    const { data: series } = await orthanc.get(`/studies/${orthancStudyId}/series`);
    modality = series[0]?.MainDicomTags?.Modality ?? null;
    imageCount = series.reduce((n, s) => n + (s.Instances?.length || 0), 0);
  } catch {
    /* counts are informative only */
  }
  db.prepare(
    `INSERT INTO uploads (orthancStudyId, studyUid, accession, modality, description, seriesCount, imageCount)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(orthancStudyId) DO UPDATE SET
       status = 'PENDING', attempts = 0, nextAttemptAt = 0, documentId = NULL,
       seriesCount = excluded.seriesCount, imageCount = excluded.imageCount`,
  ).run(
    orthancStudyId,
    tags.StudyInstanceUID || null,
    (tags.AccessionNumber || '').trim() || null,
    modality,
    tags.StudyDescription || null,
    (study.Series || []).length,
    imageCount,
  );
  log('INFO', `Study queued: ${tags.StudyInstanceUID} (accession "${tags.AccessionNumber || ''}")`);
}

// ── UPLOAD WORKER ───────────────────────────────────────────────────────────
function backoffMs(attempts) {
  return Math.min(30_000 * 2 ** Math.min(attempts, 6), 30 * 60_000); // 30 s .. 30 min
}

let uploading = false;
async function processUploads() {
  if (uploading || desiredState === 'PAUSED') return;
  uploading = true;
  try {
    const job = db
      .prepare(`SELECT * FROM uploads WHERE status = 'PENDING' AND nextAttemptAt <= ? ORDER BY createdAt LIMIT 1`)
      .get(Date.now());
    if (!job) return;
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
          headers: { ...agentHeaders(), ...form.getHeaders() },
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
        { headers: agentHeaders() },
      );
      db.prepare(`UPDATE uploads SET status = 'DONE', lastError = NULL WHERE orthancStudyId = ?`).run(job.orthancStudyId);
      lastStudyAt = new Date().toISOString();
      kvSet('lastStudyAt', lastStudyAt);
      log('INFO', `Study ${job.studyUid} sent${linked?.matched === false ? ' (no matching order: shown as unmatched)' : ''}`);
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

let beating = false;
let onlineOk = null;
let refusedInARow = 0;
async function heartbeat() {
  if (beating) return;
  beating = true;
  try {
    await probeOrthanc();
    const acks = db.prepare('SELECT * FROM acks').all();
    const { data } = await shiffa.post(
      '/dicom-agent/heartbeat',
      {
        version: AGENT_VERSION,
        bootAt: BOOT_AT,
        orthancOk,
        orthancVersion,
        worklistApi,
        lanIps: lanIps(),
        aeTitle: orthancAet,
        dicomPort: Number(process.env.DICOM_PORT) || 4242,
        queueDepth: db.prepare(`SELECT COUNT(*) AS n FROM uploads WHERE status = 'PENDING'`).get().n,
        lastStudyAt,
        diskFreeGb: diskFreeGb(),
        paused: desiredState === 'PAUSED',
        runtime: process.env.SHIFFA_RUNTIME || (fs.existsSync('/.dockerenv') ? 'docker' : 'native'),
        acks: acks.map((a) => ({ id: a.id, status: a.status, result: a.result ? JSON.parse(a.result) : undefined })),
      },
      { headers: agentHeaders(), timeout: 10000 },
    );
    if (acks.length) {
      const del = db.prepare('DELETE FROM acks WHERE id = ?');
      acks.forEach((a) => del.run(a.id));
    }
    if (data.desiredState && data.desiredState !== desiredState) {
      desiredState = data.desiredState;
      kvSet('desiredState', desiredState);
      log('INFO', `State changed from the site: ${desiredState}`);
    }
    onlineOk = true;
    refusedInARow = 0;
    for (const cmd of data.commands || []) await runCommand(cmd);
  } catch (err) {
    onlineOk = false;
    log('WARN', 'Heartbeat failed:', errMsg(err));
    // Disconnected from Shiffa (credentials revoked): after 3 refusals in a
    // row (~90 s, never on a one-off error) forget the facility and wait to
    // be connected again — e.g. to another facility.
    if (err?.response?.status === 401) {
      refusedInARow += 1;
      if (refusedInARow >= 3) {
        log('WARN', 'This gateway was disconnected from its facility in Shiffa: forgetting it, waiting to be connected again.');
        try {
          fs.renameSync(CONFIG_FILE, CONFIG_FILE + '.disconnected');
        } catch {
          /* already gone */
        }
        for (const old of [LEGACY_CONFIG_FILE]) {
          try {
            if (fs.existsSync(old)) fs.renameSync(old, old + '.disconnected');
          } catch {
            /* read-only */
          }
        }
        setTimeout(() => process.exit(RESTART_EXIT_CODE), 300);
      }
    }
  } finally {
    beating = false;
  }
}

async function runCommand(cmd) {
  log('INFO', `Command received: ${cmd.type}`);
  try {
    switch (cmd.type) {
      case 'PAUSE':
      case 'RESUME':
        desiredState = cmd.type === 'PAUSE' ? 'PAUSED' : 'ACTIVE';
        kvSet('desiredState', desiredState);
        queueAck(cmd.id, 'DONE', { state: desiredState });
        break;

      case 'RESYNC_WORKLIST':
        // The server re-flagged every checked-in order; just sync now.
        queueAck(cmd.id, 'DONE', {});
        setTimeout(syncWorklist, 500);
        break;

      case 'ROTATE_SECRET':
        if (!cmd.payload?.newSecret) throw new Error('missing secret');
        saveConfig({ ...config, webhookSecret: cmd.payload.newSecret });
        // The server completes the rotation when it sees the new secret.
        queueAck(cmd.id, 'DONE', {});
        break;

      case 'ECHO_TEST': {
        const { host, port, aet } = cmd.payload || {};
        const name = 'shiffa-echo-test';
        try {
          await orthanc.put(`/modalities/${name}`, { AET: aet, Host: host, Port: Number(port) });
          await orthanc.post(`/modalities/${name}/echo`, {}, { timeout: 15000 });
          queueAck(cmd.id, 'DONE', { ok: true, host, port, aet });
        } catch (err) {
          queueAck(cmd.id, 'FAILED', { ok: false, host, port, aet, error: errMsg(err) });
        } finally {
          await orthanc.delete(`/modalities/${name}`).catch(() => {});
        }
        break;
      }

      case 'UPLOAD_LOGS':
        queueAck(cmd.id, 'DONE', { lines: LOG_RING.slice(-300) });
        break;

      case 'UPDATE':
        await selfUpdate(cmd);
        break;

      case 'RESTART':
        queueAck(cmd.id, 'DONE', { restartingAt: new Date().toISOString() });
        await flushAcksThenExit();
        break;

      default:
        queueAck(cmd.id, 'FAILED', { error: `Unknown command ${cmd.type}` });
    }
  } catch (err) {
    queueAck(cmd.id, 'FAILED', { error: errMsg(err) });
  }
}

/**
 * Downloads agent.js from Shiffa, checks it against the sha256 manifest and
 * restarts. Docker (restart: unless-stopped) brings the new code up.
 * Only agent.js is hot-updated; a changed package.json / Dockerfile /
 * docker-compose.yml / orthanc.json needs the installer to be run again.
 */
async function selfUpdate(cmd) {
  const manifest = cmd.payload?.manifest;
  const entry = manifest?.files?.find((f) => f.name === 'agent.js');
  if (!entry) throw new Error('manifest has no agent.js');
  if (manifest.version === AGENT_VERSION) {
    queueAck(cmd.id, 'DONE', { upToDate: true, version: AGENT_VERSION });
    return;
  }
  const { data } = await shiffa.get('/dicom-agent/assets/agent.js', { responseType: 'arraybuffer' });
  const buf = Buffer.from(data);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (sha !== entry.sha256) throw new Error('checksum mismatch, update refused');

  const pkgEntry = manifest.files.find((f) => f.name === 'package.json');
  const localPkgSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(APP_DIR, 'package.json'))).digest('hex');
  const needsReinstall = pkgEntry && pkgEntry.sha256 !== localPkgSha;

  // other code files of the agent (checked the same way)
  for (const name of ['local-app.js']) {
    const e = manifest.files.find((f) => f.name === name);
    if (!e) continue;
    const local = path.join(APP_DIR, name);
    const localSha = fs.existsSync(local) ? crypto.createHash('sha256').update(fs.readFileSync(local)).digest('hex') : null;
    if (localSha === e.sha256) continue;
    const { data: extra } = await shiffa.get(`/dicom-agent/assets/${name}`, { responseType: 'arraybuffer' });
    const b = Buffer.from(extra);
    if (crypto.createHash('sha256').update(b).digest('hex') !== e.sha256) throw new Error(`checksum mismatch for ${name}, update refused`);
    fs.writeFileSync(local + '.new', b);
    fs.renameSync(local + '.new', local);
  }

  const target = path.join(APP_DIR, 'agent.js');
  fs.writeFileSync(target + '.new', buf);
  fs.copyFileSync(target, target + '.bak');
  fs.renameSync(target + '.new', target);
  queueAck(cmd.id, 'DONE', {
    from: AGENT_VERSION,
    to: manifest.version,
    note: needsReinstall ? 'Dependencies changed: run the installer again to finish the update.' : undefined,
  });
  log('INFO', `Updated agent.js to ${manifest.version}; restarting`);
  await flushAcksThenExit();
}

/** Exit code meaning "start me again": Docker restarts always, the Windows
 *  service wrapper (WinSW) only after a non-zero exit. */
const RESTART_EXIT_CODE = 3;

async function flushAcksThenExit() {
  beating = false;
  await heartbeat().catch(() => {});
  setTimeout(() => process.exit(RESTART_EXIT_CODE), 500);
}

// ── MAIN ────────────────────────────────────────────────────────────────────
function every(ms, fn) {
  const run = () => fn().catch((e) => log('ERROR', fn.name, errMsg(e)));
  run();
  return setInterval(run, ms);
}

// ── PAIRING (first boot) ────────────────────────────────────────────────────
let pairedResolve = null;
const paired = new Promise((r) => (pairedResolve = r));
let pairing = false;

/**
 * From the local app ("Connect this computer" in Shiffa) or ACTIVATION_CODE.
 * apiUrl = the Shiffa server of the page that pairs it (one installer for
 * every environment); remembered in config.json.
 */
async function pairWith(code, apiUrl = null) {
  if (config.clinicId) return { ok: false, error: 'already paired' };
  if (pairing) return { ok: false, error: 'pairing in progress' };
  pairing = true;
  const previous = shiffa.defaults.baseURL;
  try {
    if (apiUrl) shiffa.defaults.baseURL = apiUrl.replace(/\/$/, '');
    await bootstrap(code);
    if (apiUrl) saveConfig({ ...config, apiUrl: shiffa.defaults.baseURL });
    pairedResolve();
    return { ok: true, aeTitle: config.aeTitle || null };
  } catch (err) {
    shiffa.defaults.baseURL = previous;
    log('WARN', 'Pairing failed:', errMsg(err));
    return { ok: false, error: err?.response?.data?.message || 'pairing failed' };
  } finally {
    pairing = false;
  }
}

async function localStatus() {
  return {
    paired: !!config.clinicId,
    clinicId: config.clinicId || null,
    facility: config.clinicName || null,
    aeTitle: config.aeTitle || orthancAet || null,
    dicomPort: Number(process.env.DICOM_PORT) || config.orthancPort || 4242,
    orthanc: orthancOk,
    worklist: worklistApi,
    online: onlineOk,
    queue: db.prepare(`SELECT COUNT(*) AS n FROM uploads WHERE status = 'PENDING'`).get().n,
    lastStudyAt,
  };
}

async function main() {
  log('INFO', `Shiffa DICOM gateway agent ${AGENT_VERSION} starting (API ${SHIFFA_API})`);
  const localPort = Number(process.env.LOCAL_APP_PORT || 47820);
  if (localPort > 0) startLocalApp({ port: localPort, version: AGENT_VERSION, getStatus: localStatus, pair: pairWith, log });
  // Lab analyzers (ASTM / HL7): declared in Shiffa (Lab > Configuration), pulled after pairing.
  try {
    // Analyzer list comes from Shiffa once paired (re-read every 5 min); analyzers.json is optional.
    startAnalyzers({ db, log, apiUrl: SHIFFA_API, dataDir: DATA_DIR, getAuth: () => (config.clinicId ? config : null) });
  } catch (e) {
    log('ERROR', `Lab analyzers not started: ${errMsg(e)}`);
  }

  if (!loadConfig()) {
    const code = (process.env.ACTIVATION_CODE || '').trim();
    if (code) {
      const r = await pairWith(code);
      if (!r.ok) log('ERROR', 'Activation code refused. Connect this computer from Shiffa > Imaging > Gateway.');
    }
    if (!config.clinicId) {
      log('INFO', 'Waiting to be connected from Shiffa (Imaging > Gateway > "Connect this computer")...');
      // keep the local status page right (the image server may start after us)
      probeOrthanc().catch(() => {});
      const probing = setInterval(() => probeOrthanc().catch(() => {}), 15_000);
      await paired;
      clearInterval(probing);
    }
  }
  if (config.apiUrl) shiffa.defaults.baseURL = config.apiUrl;
  log('INFO', `Facility ${config.clinicId} (server ${shiffa.defaults.baseURL})`);

  await probeOrthanc();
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
