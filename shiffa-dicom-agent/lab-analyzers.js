/**
 * Lab analyzers (LIS phase B4): the gateway listens for results sent by lab
 * analyzers on the local network and forwards them to Shiffa, where they land
 * as entered (not validated) results matched by tube barcode.
 *
 *   ASTM E1381/E1394 over TCP (ENQ / STX frames / EOT, ACK after each)
 *   HL7 v2 over MLLP (0x0B ... 0x1C 0x0D), answered with an ACK (MSA|AA)
 *
 * Configuration (no file to edit): once the gateway is paired with the lab
 * (Shiffa > Lab > Configuration > "Connecter cet ordinateur"), it pulls the
 * analyzers declared there (name, protocol, port) every 5 minutes and opens one
 * TCP listener per analyzer. Results go back with the gateway's own secret.
 *
 * Optional, for a gateway not paired with Shiffa: data/analyzers.json
 *   [{ "name": "Mindray BC-5000", "protocol": "ASTM", "port": 5001, "key": "lab_..." }]
 * (key shown once when the analyzer is created). Results that cannot be sent
 * (offline) are kept in the local database and retried.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const axios = require('axios');

const ENQ = 0x05, ACK = 0x06, NAK = 0x15, EOT = 0x04, STX = 0x02, ETX = 0x03, ETB = 0x17, CR = 0x0d, LF = 0x0a;
const VT = 0x0b, FS = 0x1c;

/** ASTM records (H, P, O, R, L…) of one transmission → [{ barcode, code, value, unit }]. */
function parseAstm(text) {
  const out = [];
  let barcode = null;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.replace(/^\d/, ''); // frame number left by some analyzers
    const f = line.split('|');
    const type = (f[0] || '').trim().toUpperCase();
    if (type === 'O') {
      // O|seq|specimen id (barcode)^...|instrument specimen id|...
      barcode = ((f[2] || f[3] || '').split('^')[0] || '').trim() || barcode;
    } else if (type === 'R' && barcode) {
      // R|seq|^^^TEST CODE^...|value|unit|reference|flag|...
      const parts = (f[2] || '').split('^');
      const code = (parts[3] || parts.find((p) => p.trim()) || '').trim();
      const value = (f[3] || '').split('^')[0].trim();
      if (code && value !== '') out.push({ barcode, code, value, unit: (f[4] || '').trim() || undefined });
    }
  }
  return out;
}

/** HL7 v2 ORU message → results + the control id to acknowledge. */
function parseHl7(text) {
  const segments = text.split(/\r\n?|\n/).filter(Boolean);
  const out = [];
  let barcode = null;
  let controlId = '';
  for (const seg of segments) {
    const f = seg.split('|');
    if (f[0] === 'MSH') controlId = f[9] || '';
    if (f[0] === 'OBR') barcode = ((f[3] || f[2] || '').split('^')[0] || '').trim() || barcode;
    if (f[0] === 'SPM' && !barcode) barcode = ((f[2] || '').split('^')[0] || '').trim() || barcode;
    if (f[0] === 'OBX' && barcode) {
      const code = ((f[3] || '').split('^')[0] || '').trim();
      const value = (f[5] || '').split('^')[0].trim();
      if (code && value !== '') out.push({ barcode, code, value, unit: ((f[6] || '').split('^')[0] || '').trim() || undefined });
    }
  }
  return { results: out, controlId };
}

function hl7Ack(controlId) {
  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `MSH|^~\\&|SHIFFA|GATEWAY|||${ts}||ACK|${Date.now()}|P|2.5\rMSA|AA|${controlId}\r`;
}

/**
 * @param getAuths () => [{ clinicId, webhookSecret }] of every facility the gateway serves
 *                 (getAuth: the single facility of a v2 agent).
 * @param getApiUrl () => the Shiffa server the gateway is connected to (apiUrl: fixed fallback).
 */
function startAnalyzers({ db, log, apiUrl, getApiUrl, dataDir, getAuth, getAuths }) {
  const api = () => ((getApiUrl && getApiUrl()) || apiUrl || '').replace(/\/$/, '');
  const auths = () => {
    const list = getAuths ? getAuths() : getAuth ? [getAuth()] : [];
    return (list || []).filter((a) => a && a.clinicId && a.webhookSecret);
  };
  const authFor = (clinicId) => auths().find((a) => a.clinicId === clinicId) || null;
  db.exec(`CREATE TABLE IF NOT EXISTS lab_results_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT, analyzer TEXT NOT NULL, payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, createdAt TEXT DEFAULT (datetime('now')))`);

  /** id → { def, server }. id = "api:<uuid>" (declared in Shiffa) or "file:<name>" (analyzers.json). */
  const listeners = new Map();

  function fileAnalyzers() {
    const file = process.env.LAB_ANALYZERS_FILE || path.join(dataDir, 'analyzers.json');
    if (!fs.existsSync(file)) return [];
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
        .filter((a) => a && a.name && a.port && a.key)
        .map((a) => ({ id: `file:${a.name}`, name: a.name, protocol: a.protocol, port: Number(a.port), key: a.key }));
    } catch (e) {
      log('ERROR', `analyzers.json unreadable: ${e.message}`);
      return [];
    }
  }

  /** Analyzers declared in Shiffa, per facility. null for a facility = not refreshed (offline). */
  async function apiAnalyzers() {
    const out = new Map();
    for (const auth of auths()) {
      try {
        const { data } = await axios.get(`${api()}/lab-instrument/gateway/instruments`, {
          headers: { 'x-clinic-id': auth.clinicId, 'x-agent-secret': auth.webhookSecret },
          timeout: 15_000,
        });
        out.set(
          auth.clinicId,
          (data || [])
            .filter((a) => a.port)
            .map((a) => ({ id: `api:${a.id}`, clinicId: auth.clinicId, name: a.name, protocol: a.protocol, port: Number(a.port) })),
        );
      } catch (e) {
        log('WARN', `[lab] analyzer list not refreshed: ${(e.response && e.response.status) || e.message}`);
        out.set(auth.clinicId, null); // keep this facility's listeners while offline
      }
    }
    return out;
  }

  async function send(analyzerId, results) {
    if (!results.length) return;
    db.prepare(`INSERT INTO lab_results_queue (analyzer, payload) VALUES (?, ?)`).run(analyzerId, JSON.stringify(results));
    await flush();
  }

  let flushing = false;
  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      const rows = db.prepare(`SELECT id, analyzer, payload, attempts FROM lab_results_queue ORDER BY id LIMIT 20`).all();
      for (const r of rows) {
        const l = listeners.get(r.analyzer);
        const def = l && l.def;
        // the facility that declared this analyzer (results are never sent to another one)
        const auth = def && def.clinicId ? authFor(def.clinicId) : auths().length === 1 ? auths()[0] : null;
        let url;
        let headers;
        if (def && def.key) {
          url = `${api()}/lab-instrument/results`;
          headers = { 'x-lab-instrument-key': def.key };
        } else if (r.analyzer.startsWith('api:') && auth) {
          url = `${api()}/lab-instrument/gateway/${r.analyzer.slice(4)}/results`;
          headers = { 'x-clinic-id': auth.clinicId, 'x-agent-secret': auth.webhookSecret };
        } else {
          db.prepare(`DELETE FROM lab_results_queue WHERE id = ?`).run(r.id);
          continue;
        }
        const label = (def && def.name) || r.analyzer;
        try {
          const { data } = await axios.post(url, { results: JSON.parse(r.payload) }, { headers, timeout: 20_000 });
          db.prepare(`DELETE FROM lab_results_queue WHERE id = ?`).run(r.id);
          log('INFO', `[lab] ${label}: ${data.accepted} result(s) sent, ${(data.skipped || []).length} skipped`);
        } catch (e) {
          const status = e.response && e.response.status;
          if (status === 401 || status === 400 || status === 404) {
            log('ERROR', `[lab] ${label}: refused by Shiffa (${status}), dropped`);
            db.prepare(`DELETE FROM lab_results_queue WHERE id = ?`).run(r.id);
          } else {
            db.prepare(`UPDATE lab_results_queue SET attempts = attempts + 1 WHERE id = ?`).run(r.id);
            break; // offline: retry later, keep the order
          }
        }
      }
    } finally {
      flushing = false;
    }
  }

  function listen(a) {
    const server = net.createServer((sock) => {
      sock.setKeepAlive(true);
      if ((a.protocol || 'ASTM').toUpperCase() === 'HL7') {
        let buf = Buffer.alloc(0);
        sock.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          let end;
          while ((end = buf.indexOf(FS)) >= 0) {
            const start = buf.indexOf(VT);
            const msg = buf.slice(start >= 0 ? start + 1 : 0, end).toString('latin1');
            buf = buf.slice(end + 2);
            const { results, controlId } = parseHl7(msg);
            sock.write(Buffer.concat([Buffer.from([VT]), Buffer.from(hl7Ack(controlId), 'latin1'), Buffer.from([FS, CR])]));
            send(a.id, results).catch(() => {});
          }
        });
      } else {
        let text = '';
        sock.on('data', (chunk) => {
          for (let i = 0; i < chunk.length; i++) {
            const b = chunk[i];
            if (b === ENQ) {
              text = '';
              sock.write(Buffer.from([ACK]));
            } else if (b === EOT) {
              const results = parseAstm(text);
              text = '';
              send(a.id, results).catch(() => {});
            } else if (b === STX) {
              // frame starts: read up to ETX/ETB, then checksum + CR LF
              let j = i + 1;
              let frame = '';
              while (j < chunk.length && chunk[j] !== ETX && chunk[j] !== ETB) frame += String.fromCharCode(chunk[j++]);
              text += frame.replace(/^\d/, '') + '\r';
              i = Math.min(chunk.length - 1, j + 4); // skip ETX/ETB + 2 checksum chars + CR LF
              sock.write(Buffer.from([ACK]));
            } else if (b === LF || b === CR || b === NAK) {
              // separators / retransmission requests: ignored
            }
          }
        });
      }
      sock.on('error', (e) => log('WARN', `[lab] ${a.name}: ${e.message}`));
    });
    server.on('error', (e) => log('ERROR', `[lab] ${a.name} cannot listen on ${a.port}: ${e.message}`));
    server.listen(a.port, () => log('INFO', `[lab] ${a.name} (${a.protocol || 'ASTM'}) listening on port ${a.port}`));
    return server;
  }

  /** Open / close / restart listeners so they match the wanted analyzers. */
  function reconcile(wanted) {
    const next = new Map(wanted.map((a) => [a.id, a]));
    for (const [id, l] of listeners) {
      const w = next.get(id);
      if (!w || w.port !== l.def.port || (w.protocol || 'ASTM') !== (l.def.protocol || 'ASTM')) {
        l.server.close();
        listeners.delete(id);
        log('INFO', `[lab] ${l.def.name}: listener closed`);
      } else {
        l.def = w; // a name / key change needs no restart
      }
    }
    for (const [id, a] of next) {
      if (listeners.has(id)) continue;
      if ([...listeners.values()].some((l) => l.def.port === a.port)) {
        log('ERROR', `[lab] ${a.name}: port ${a.port} already used by another analyzer`);
        continue;
      }
      listeners.set(id, { def: a, server: listen(a) });
    }
  }

  /** clinicId -> analyzers last read from Shiffa (facilities no longer served are dropped). */
  let lastApi = new Map();
  async function refresh() {
    const fromApi = await apiAnalyzers();
    const next = new Map();
    for (const [clinicId, list] of fromApi) next.set(clinicId, list || lastApi.get(clinicId) || []);
    lastApi = next;
    reconcile([...[...lastApi.values()].flat(), ...fileAnalyzers()]);
  }

  refresh().catch((e) => log('ERROR', `[lab] ${e.message}`));
  setInterval(() => refresh().catch(() => {}), 5 * 60_000);
  setInterval(() => flush().catch(() => {}), 30_000);
  return { refresh };
}

module.exports = { startAnalyzers, parseAstm, parseHl7 };
