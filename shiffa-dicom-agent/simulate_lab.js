#!/usr/bin/env node
/**
 * Lab analyzer simulator: sends one result message to the gateway, exactly like a real analyzer,
 * so a lab install can be tested on site without the machine.
 *
 *   npm run simulate:lab -- <port> <tube barcode> [astm|hl7] [CODE=value ...] [--host 127.0.0.1]
 *
 *   npm run simulate:lab -- 5001 LAB26AB12 astm GLU=0.95 CREA=8.2
 *   npm run simulate:lab -- 5002 LAB26AB12 hl7 HGB=13.4 WBC=6.8
 *
 * <port> is the analyzer's port (Lab > Configuration > Analyzers), <tube barcode> the label printed
 * on the tube (Lab > Specimens). The CODEs must be the analyzer codes mapped to tests in
 * Lab > Configuration (e.g. GLU -> Glycémie). The result then shows in Lab > Results as "entered",
 * waiting for technical validation. The gateway status page (http://127.0.0.1:47820) shows the
 * message received and its upload.
 */
const net = require('net');

const ENQ = 0x05, STX = 0x02, ETX = 0x03, EOT = 0x04, ACK = 0x06, CR = 0x0d, LF = 0x0a, VT = 0x0b, FS = 0x1c;

function usage(msg) {
  if (msg) console.error(msg);
  console.error('Usage: node simulate_lab.js <port> <tube barcode> [astm|hl7] [CODE=value ...] [--host 127.0.0.1]');
  process.exit(1);
}

const args = process.argv.slice(2);
const hostAt = args.indexOf('--host');
const host = hostAt >= 0 ? args.splice(hostAt, 2)[1] : '127.0.0.1';
const [portArg, barcode, protoArg, ...pairs] = args;
const port = Number(portArg);
if (!port || !barcode) usage();
const protocol = /^hl7$/i.test(protoArg || '') ? 'HL7' : 'ASTM';
const values = (/^(astm|hl7)$/i.test(protoArg || '') ? pairs : [protoArg, ...pairs].filter(Boolean)).map((p) => {
  const [code, value] = String(p).split('=');
  if (!code || value === undefined) usage(`Bad value "${p}" (expected CODE=value)`);
  return { code: code.trim(), value: value.trim() };
});
if (!values.length) values.push({ code: 'GLU', value: '0.95' });

const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

/** ASTM E1394 records, one per frame, with the frame number and checksum (E1381). */
function astmFrames() {
  const records = [
    'H|\\^&|||SIMULATOR^1.0|||||||P|1',
    'P|1',
    `O|1|${barcode}||^^^ALL|R|${ts}`,
    ...values.map((v, i) => `R|${i + 1}|^^^${v.code}|${v.value}|||N||F||||${ts}`),
    'L|1|N',
  ];
  return records.map((rec, i) => {
    const body = `${(i + 1) % 8}${rec}\r`;
    const withEtx = Buffer.concat([Buffer.from(body, 'latin1'), Buffer.from([ETX])]);
    const sum = withEtx.reduce((s, b) => (s + b) & 0xff, 0);
    const cs = sum.toString(16).toUpperCase().padStart(2, '0');
    return Buffer.concat([Buffer.from([STX]), withEtx, Buffer.from(cs, 'latin1'), Buffer.from([CR, LF])]);
  });
}

function hl7Message() {
  const control = `SIM${Date.now()}`;
  const segs = [
    `MSH|^~\\&|SIMULATOR|LAB|SHIFFA|GATEWAY|${ts}||ORU^R01|${control}|P|2.5`,
    'PID|1',
    `OBR|1||${barcode}|ALL`,
    ...values.map((v, i) => `OBX|${i + 1}|NM|${v.code}||${v.value}||||||F`),
  ];
  return Buffer.concat([Buffer.from([VT]), Buffer.from(segs.join('\r') + '\r', 'latin1'), Buffer.from([FS, CR])]);
}

const sock = net.createConnection({ host, port }, () => {
  console.log(`Connected to the gateway ${host}:${port} (${protocol}), tube ${barcode}: ${values.map((v) => `${v.code}=${v.value}`).join(', ')}`);
  if (protocol === 'HL7') {
    sock.write(hl7Message());
    return;
  }
  const frames = astmFrames();
  let step = -1; // -1: waiting for the ACK of ENQ
  sock.write(Buffer.from([ENQ]));
  sock.on('data', (chunk) => {
    if (!chunk.includes(ACK)) return console.error('The gateway did not acknowledge (NAK).');
    step++;
    if (step < frames.length) sock.write(frames[step]);
    else {
      sock.write(Buffer.from([EOT]));
      console.log('Sent. Check Lab > Results (and the gateway status page).');
      setTimeout(() => sock.end(), 300);
    }
  });
});
if (protocol === 'HL7') {
  sock.on('data', (chunk) => {
    const text = chunk.toString('latin1');
    console.log(/MSA\|AA/.test(text) ? 'Accepted by the gateway (MSA|AA). Check Lab > Results.' : `Gateway answered: ${text}`);
    sock.end();
  });
}
sock.on('error', (e) => {
  console.error(`Cannot reach the gateway on ${host}:${port}: ${e.message}`);
  console.error('Is the gateway running, and is this the analyzer port shown in Lab > Configuration?');
  process.exit(1);
});
