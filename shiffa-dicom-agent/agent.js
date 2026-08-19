/**
 * Shiffa DICOM Sync Agent
 * -----------------------
 * Runs on-site at each radiology center alongside Orthanc.
 * Only ever makes OUTBOUND calls — no inbound ports needed.
 *
 * On first boot: exchanges activation code for permanent config.
 * At runtime:
 *   - Every 10s: poll Shiffa for pending worklist items → push to local Orthanc
 *   - Continuously: watch Orthanc /changes feed → notify Shiffa when study is stable
 *   - Every 30s: send heartbeat to Shiffa fleet dashboard
 */

require('dotenv').config({ path: require('path').join(__dirname, '.env') }); // Always load from agent directory

const axios      = require('axios');
const FormData   = require('form-data');
const crypto     = require('crypto');
const Database   = require('better-sqlite3'); // local SQLite queue for offline buffering
const fs         = require('fs');
const path       = require('path');

// ── Config ─────────────────────────────────────────────────────────────────
const CONFIG_FILE    = path.join(__dirname, 'config.json');
const SHIFFA_API     = process.env.SHIFFA_API_URL || 'https://api.shiffa.app';
const ORTHANC_URL    = process.env.ORTHANC_URL    || 'http://localhost:8042';
const ORTHANC_AUTH   = {
  username: process.env.ORTHANC_USER || 'admin',
  password: process.env.ORTHANC_PASS || 'orthanc',
};

let config = {}; // { clinicId, webhookSecret, aeTitle }

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    console.log(`[Agent] Loaded config for clinic ${config.clinicId}`);
    return true;
  }
  return false;
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  config = cfg;
}

// ── Local Queue (offline buffering) ────────────────────────────────────────
const db = new Database(path.join(__dirname, 'queue.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS outbound_queue (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    type      TEXT NOT NULL,   -- 'STUDY_READY' | 'MWL_RESULT'
    payload   TEXT NOT NULL,   -- JSON
    attempts  INTEGER DEFAULT 0,
    createdAt TEXT DEFAULT (datetime('now'))
  )
`);

function enqueue(type, payload) {
  db.prepare('INSERT INTO outbound_queue (type, payload) VALUES (?, ?)')
    .run(type, JSON.stringify(payload));
}

function dequeueAll() {
  return db.prepare('SELECT * FROM outbound_queue ORDER BY id LIMIT 20').all();
}

function deleteFromQueue(id) {
  db.prepare('DELETE FROM outbound_queue WHERE id = ?').run(id);
}

function incrementAttempts(id) {
  db.prepare('UPDATE outbound_queue SET attempts = attempts + 1 WHERE id = ?').run(id);
}

// ── Agent Headers ───────────────────────────────────────────────────────────
function agentHeaders() {
  return {
    'x-clinic-id':    config.clinicId,
    'x-agent-secret': config.webhookSecret,
  };
}

// ── PROVISIONING (First Boot) ───────────────────────────────────────────────
async function bootstrap() {
  const code = process.env.ACTIVATION_CODE;
  if (!code) {
    console.error('[Agent] No ACTIVATION_CODE set and no config.json found. Cannot start.');
    process.exit(1);
  }

  console.log('[Agent] First boot — exchanging activation code...');
  const res = await axios.post(`${SHIFFA_API}/dicom-agent/bootstrap`, { activationCode: code });
  saveConfig(res.data);
  console.log(`[Agent] Bootstrapped successfully for clinic ${config.clinicId}`);
}

// ── WORKLIST SYNC ────────────────────────────────────────────────────────────
let isSyncing = false;
async function syncWorklist() {
  if (isSyncing) return;
  isSyncing = true;
  try {
    const { data: orders } = await axios.get(
      `${SHIFFA_API}/dicom-agent/pending-work`,
      { headers: agentHeaders(), timeout: 8000 },
    );

    for (const order of orders) {
      try {
        // Build DICOM worklist payload for Orthanc
        const mwlPayload = buildMwlPayload(order);
        await axios.post(
          `${ORTHANC_URL}/worklists/${order.accessionNumber}`,
          mwlPayload,
          { auth: ORTHANC_AUTH, timeout: 5000 },
        );
        // Confirm success to Shiffa
        await axios.post(`${SHIFFA_API}/dicom-agent/mwl-result`,
          { orderId: order.id, success: true },
          { headers: agentHeaders() },
        );
      } catch (err) {
        console.error(`[Agent] MWL push failed for order ${order.accessionNumber}:`, err.message);
        await axios.post(`${SHIFFA_API}/dicom-agent/mwl-result`,
          { orderId: order.id, success: false },
          { headers: agentHeaders() },
        ).catch(() => {}); // best-effort
      }
    }
  } catch (err) {
    console.warn('[Agent] Could not reach Shiffa for pending-work:', err.message);
    // Not fatal — will retry in 10s
  } finally {
    isSyncing = false;
  }
}

function buildMwlPayload(order) {
  // Maps AncillaryOrderEntity fields to Orthanc's worklist REST format
  return {
    PatientName:          `${order.patient?.lastName}^${order.patient?.firstName}`,
    PatientID:            order.patient?.nationalId ?? order.patient?.id,
    PatientBirthDate:     order.patient?.dateOfBirth?.replace(/-/g, '') ?? '',
    PatientSex:           order.patient?.gender?.[0]?.toUpperCase() ?? 'U',
    StudyDescription:     order.radiologyDetail?.bodyRegion ?? '',
    Modality:             order.radiologyDetail?.modality ?? 'OT',
    ScheduledStationAETitle: config.aeTitle,
    AccessionNumber:      order.accessionNumber,
    RequestedProcedureID: order.id,
  };
}

// ── ORTHANC CHANGE FEED (Study Ready Detection) ──────────────────────────────
let lastChangeIndex = 0;
let isWatching = false;
const processedStudies = new Set();

async function watchOrthancChanges() {
  if (isWatching) return;
  isWatching = true;
  try {
    const { data } = await axios.get(
      `${ORTHANC_URL}/changes?since=${lastChangeIndex}&limit=20`,
      { auth: ORTHANC_AUTH, timeout: 5000 },
    );

    for (const change of data.Changes) {
      if (change.ChangeType === 'StableStudy' && !processedStudies.has(change.ID)) {
        const { data: study } = await axios.get(
          `${ORTHANC_URL}/studies/${change.ID}`,
          { auth: ORTHANC_AUTH },
        );
        const studyUid      = study.MainDicomTags?.StudyInstanceUID;
        const accessionNum  = study.MainDicomTags?.AccessionNumber;

        if (studyUid && accessionNum) {
          console.log(`[Agent] Detected stable study ${studyUid}. Downloading ZIP archive from Orthanc...`);
          
          try {
            const archiveRes = await axios({
              method: 'GET',
              url: `${ORTHANC_URL}/studies/${change.ID}/archive`,
              auth: ORTHANC_AUTH,
              responseType: 'stream',
              timeout: 120000 
            });

            const form = new FormData();
            form.append('file', archiveRes.data, `${studyUid}.zip`);
            
            console.log(`[Agent] Uploading ZIP archive to Shiffa Cloud...`);
            const uploadRes = await axios.post(`${SHIFFA_API}/dicom-agent/upload-archive`, form, {
              headers: {
                ...agentHeaders(),
                ...form.getHeaders()
              },
              maxBodyLength: Infinity,
              maxContentLength: Infinity,
              timeout: 300000 
            });

            const documentId = uploadRes.data.documentId;
            console.log(`[Agent] Upload successful. Document ID: ${documentId}`);

            // Enqueue STUDY_READY (local SQLite — survives if Shiffa is momentarily unreachable)
            enqueue('STUDY_READY', { studyInstanceUid: studyUid, accessionNumber: accessionNum, documentId });
            // Mark processed so this study is never re-uploaded this session
            processedStudies.add(change.ID);
          } catch (uploadErr) {
            console.error(`[Agent] Failed to upload archive for study ${studyUid}:`, uploadErr.message);
            // DO NOT return here — we still advance lastChangeIndex below.
            // Returning would trap the agent in an infinite loop re-uploading
            // the same study every 5 seconds forever.
          }
        }
      }
      // Always advance the index, even if upload failed
      lastChangeIndex = change.Seq;
    }
  } catch (err) {
    // Orthanc momentarily unreachable — not fatal
  } finally {
    isWatching = false;
  }
}

// ── OUTBOUND QUEUE FLUSH ────────────────────────────────────────────────────
let isFlushing = false;
async function flushQueue() {
  if (isFlushing) return;
  isFlushing = true;
  try {
    const items = dequeueAll();
  for (const item of items) {
    if (item.attempts > 10) {
      // Give up after 10 attempts (~5 minutes of retries)
      console.error(`[Agent] Giving up on queued item ${item.id} after 10 attempts`);
      deleteFromQueue(item.id);
      continue;
    }
    try {
      const payload = JSON.parse(item.payload);
      if (item.type === 'STUDY_READY') {
        await axios.post(
          `${SHIFFA_API}/dicom-agent/study-ready`,
          payload,
          { headers: agentHeaders(), timeout: 10000 },
        );
      }
      deleteFromQueue(item.id);
    } catch (err) {
      incrementAttempts(item.id);
      // Will retry on next flush cycle
    }
  }
  } finally {
    isFlushing = false;
  }
}

// ── HEARTBEAT ────────────────────────────────────────────────────────────────
let isHeartbeating = false;
async function sendHeartbeat() {
  if (isHeartbeating) return;
  isHeartbeating = true;
  try {
    await axios.post(
      `${SHIFFA_API}/dicom-agent/heartbeat`,
      {},
      { headers: agentHeaders(), timeout: 5000 },
    );
  } catch (err) {
    // Not fatal — fleet dashboard will show as degraded/offline after 3 min
  }
}

// ── MAIN LOOP ────────────────────────────────────────────────────────────────
async function main() {
  if (!loadConfig()) {
    await bootstrap();
  }

  console.log(`[Agent] Starting for clinic ${config.clinicId}`);

  // Worklist sync: every 10 seconds
  setInterval(syncWorklist, 10_000);
  // Orthanc change watcher: every 5 seconds (near real-time study detection)
  setInterval(watchOrthancChanges, 5_000);
  // Queue flush: every 15 seconds (retry anything that failed while offline)
  setInterval(flushQueue, 15_000);
  // Heartbeat: every 30 seconds
  setInterval(sendHeartbeat, 30_000);

  // Run immediately on start
  syncWorklist();
  sendHeartbeat();
}

main().catch(err => {
  console.error('[Agent] Fatal startup error:', err);
  process.exit(1);
});
