/**
 * Local app of the Shiffa imaging gateway (Windows app / any install).
 *
 * Listens on 127.0.0.1 only (never on the network):
 *   GET  /           status page (what the Start-menu "Shiffa Gateway" opens)
 *   GET  /status     JSON status, read by Shiffa in the browser to show
 *                    "gateway found on this computer"
 *   POST /pair       { activationCode } — pairs the gateway in one click from
 *                    Shiffa ("Connect this computer"), like a game launcher.
 *
 * Browser requests are only accepted from Shiffa's own origins (the browser
 * sets Origin, a web page cannot fake it), and pairing only while the gateway
 * is not paired yet — another website can neither read the status nor take
 * the gateway over.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const DEFAULT_ORIGINS = [
  'https://shiffa.online',
  'https://www.shiffa.online',
  'https://app.shiffa.online',
  'http://localhost:3000',
  'http://localhost:3001',
];

function startLocalApp({ port, version, getStatus, pair, log }) {
  const allowed = new Set(
    (process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : DEFAULT_ORIGINS).map((s) => s.trim()).filter(Boolean),
  );

  const send = (res, code, body, headers = {}) => {
    const isJson = typeof body !== 'string'
    res.writeHead(code, {
      'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(isJson ? JSON.stringify(body) : body);
  };

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    // Requests from a web page carry an Origin: only Shiffa's are answered.
    if (origin && !allowed.has(origin)) return send(res, 403, { error: 'origin not allowed' });
    const cors = origin
      ? {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          // Chrome "private network access": a public site calling localhost
          'Access-Control-Allow-Private-Network': 'true',
        }
      : {};
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    try {
      if (req.method === 'OPTIONS') return send(res, 204, '', cors);

      if (req.method === 'GET' && url.pathname === '/status') {
        return send(res, 200, { app: 'shiffa-gateway', version, ...(await getStatus()) }, cors);
      }

      if (req.method === 'POST' && url.pathname === '/pair') {
        // pairing must come from Shiffa in a browser (never from another program without Origin)
        if (!origin) return send(res, 403, { error: 'open Shiffa in your browser to connect this computer' });
        const raw = await readBody(req);
        let code = '';
        let apiUrl = '';
        try {
          const body = JSON.parse(raw || '{}');
          code = String(body.activationCode || '').trim().toUpperCase();
          apiUrl = String(body.apiUrl || '').trim();
        } catch {
          /* bad json */
        }
        if (!/^[A-Z0-9-]{4,40}$/.test(code)) return send(res, 400, { error: 'invalid activation code' }, cors);
        if (apiUrl && !validApiUrl(apiUrl)) return send(res, 400, { error: 'invalid server address' }, cors);
        const result = await pair(code, apiUrl || null);
        return send(res, result.ok ? 200 : 409, result, cors);
      }

      // Shiffa logo in the browser tab (installed next to the agent folder).
      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        const ico = [path.join(__dirname, '..', 'shiffa.ico'), path.join(__dirname, 'windows', 'shiffa.ico')].find((f) => fs.existsSync(f));
        if (!ico) return send(res, 404, { error: 'not found' });
        res.writeHead(200, { 'Content-Type': 'image/x-icon', 'Cache-Control': 'max-age=86400' });
        return res.end(fs.readFileSync(ico));
      }

      if (req.method === 'GET' && url.pathname === '/' && !origin) {
        return send(res, 200, page(version, await getStatus()));
      }
      return send(res, 404, { error: 'not found' }, cors);
    } catch (e) {
      log('ERROR', 'local app:', e?.message || String(e));
      return send(res, 500, { error: 'internal error' }, cors);
    }
  });

  server.on('error', (e) => log('ERROR', `Local app could not listen on 127.0.0.1:${port}: ${e.message}`));
  server.listen(port, '127.0.0.1', () => log('INFO', `Local app on http://127.0.0.1:${port}`));
  return server;
}

/** The Shiffa server the gateway talks to: HTTPS, or this computer (local testing). */
function validApiUrl(u) {
  try {
    const url = new URL(u);
    if (url.username || url.password) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  } catch {
    return false;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 10_000) {
        reject(new Error('body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Minimal status page (French + Arabic, like the waiting-room screen). */
function page(version, st) {
  const row = (ok, fr, ar) =>
    `<li class="${ok ? 'ok' : ok === false ? 'ko' : 'na'}"><span class="dot"></span><span>${fr}</span><span class="ar" dir="rtl">${ar}</span></li>`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="10"><link rel="icon" href="/favicon.ico"><title>Shiffa Gateway</title>
<style>
:root{--bg:#f6f8fc;--card:#fff;--line:#e4e8f0;--text:#111827;--muted:#6b7280;--ok:#15803d;--ko:#b91c1c}
@media (prefers-color-scheme:dark){:root{--bg:#0b1020;--card:#141b30;--line:#26304a;--text:#eef3ff;--muted:#9aa6c2;--ok:#4ade80;--ko:#f87171}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,"Segoe UI",sans-serif}
main{max-width:620px;margin:40px auto;padding:0 16px}h1{font-size:22px;margin:0 0 4px}.sub{color:var(--muted);margin:0 0 20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 20px;margin-bottom:14px}
ul{list-style:none;margin:0;padding:0}li{display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}li:last-child{border:0}
.dot{width:10px;height:10px;border-radius:99px;background:var(--muted);flex-shrink:0}.ok .dot{background:var(--ok)}.ko .dot{background:var(--ko)}
.ar{margin-inline-start:auto;color:var(--muted)}code{font:13px ui-monospace,monospace}.muted{color:var(--muted);font-size:13px}
</style></head><body><main>
<h1>Shiffa Gateway</h1><p class="sub">Passerelle d’imagerie · <span dir="rtl">بوابة التصوير</span> · v${esc(version)}</p>
<div class="card"><ul>
${row(st.paired, st.paired ? `Connectée à l’établissement <b>${esc(st.facility || '')}</b>` : 'Pas encore connectée — ouvrez Shiffa › Imagerie › Passerelle et cliquez « Connecter cet ordinateur »', st.paired ? 'متصلة بالمؤسسة' : 'غير متصلة بعد')}
${row(st.orthanc, st.orthanc ? 'Serveur d’images en marche' : 'Serveur d’images arrêté', st.orthanc ? 'خادم الصور يعمل' : 'خادم الصور متوقف')}
${row(st.worklist, 'Liste de travail des appareils', 'قائمة عمل الأجهزة')}
${row(st.online, st.online ? 'Connexion à Shiffa OK' : 'Pas de connexion à Shiffa (les envois reprendront)', st.online ? 'الاتصال بشفاء يعمل' : 'لا اتصال بشفاء')}
</ul></div>
<div class="card"><p class="muted">Appareils (scanner, échographe…) : envoyer les images vers <b>AE ${esc(st.aeTitle || 'SHIFFA')}</b>, port <b>${esc(st.dicomPort || 4242)}</b>, adresse IP de cet ordinateur.</p>
<p class="muted">En attente d’envoi : <b>${esc(st.queue ?? 0)}</b> examen(s).</p></div>
</main></body></html>`;
}

module.exports = { startLocalApp, validApiUrl };
