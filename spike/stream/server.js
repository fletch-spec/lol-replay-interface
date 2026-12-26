// Phase 1 spike: signalling, player-side replay commands, measurement log.
// Loopback only. The coach reaches it through `tailscale serve` (HTTPS).
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { WebSocketServer } = require('../../app/node_modules/ws');

const PORT = Number(process.env.PORT || 3000);
const MOCK = process.env.MOCK === '1';
const TOKEN = process.env.TOKEN || crypto.randomBytes(12).toString('hex');
const PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN || '';
const LOG = path.join(__dirname, 'results', process.env.RUN || 'run.jsonl');
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
fs.mkdirSync(path.dirname(LOG), { recursive: true });
fs.writeFileSync(LOG, '');

const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });
const mock = { time: 100, length: 1200, speed: 1, paused: false, seeking: false, hud: true, at: Date.now() };

function mockApi(method, route, body) {
  const now = Date.now();
  if (!mock.paused) mock.time = Math.min(mock.length, mock.time + ((now - mock.at) / 1000) * mock.speed);
  mock.at = now;
  if (route === '/replay/render') {
    if (method === 'POST') { mock.hud = body.interfaceAll; send(peers.pattern, { type: 'hud', on: mock.hud }); }
    return { interfaceAll: mock.hud };
  }
  if (method === 'POST') { Object.assign(mock, body); send(peers.pattern, { type: 'paused', on: mock.paused }); }
  const { time, length, speed, paused, seeking } = mock;
  return { time, length, speed, paused, seeking };
}

function api(method, route, body) {
  if (MOCK) return Promise.resolve(mockApi(method, route, body));
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { Accept: 'application/json' };
    if (data) Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
    const req = https.request({ hostname: '127.0.0.1', port: 2999, path: route, method, agent, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode >= 300) return reject(new Error(`status_${res.statusCode}`));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch (e) { reject(new Error('bad_json')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('timeout')));
    req.end(data);
  });
}

const playback = (body) => api('POST', '/replay/playback', body);
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

// The only things a coach can do. Arguments are validated, never forwarded raw.
const COMMANDS = {
  pause: { ok: (a) => typeof a === 'boolean', run: (a) => playback({ paused: a }) },
  speed: { ok: (a) => [0.25, 0.5, 1, 2, 4].includes(a), run: (a) => playback({ speed: a }) },
  hud: { ok: (a) => typeof a === 'boolean', run: (a) => api('POST', '/replay/render', { interfaceAll: a }) },
  seek: {
    ok: (a) => num(a, 0, 36000),
    run: async (time) => {
      const { paused } = await api('GET', '/replay/playback');
      await playback({ paused: true });
      await playback({ time });
      if (paused) return;
      // The client drops an unpause that lands while it is still seeking.
      for (const end = Date.now() + 1500; Date.now() < end;) {
        if (!(await api('GET', '/replay/playback')).seeking) break;
        await new Promise((r) => setTimeout(r, 40));
      }
      await playback({ paused: false });
    },
  },
};

let queue = Promise.resolve();
function runCommand(msg) {
  const cmd = Object.hasOwn(COMMANDS, msg.name) ? COMMANDS[msg.name] : null;
  if (!cmd || !cmd.ok(msg.arg)) return Promise.resolve({ id: msg.id, ok: false, error: 'rejected' });
  const job = queue.then(async () => {
    const t = performance.now();
    try { await cmd.run(msg.arg); return { id: msg.id, ok: true, apiMs: performance.now() - t }; }
    catch (e) { return { id: msg.id, ok: false, error: e.message }; }
  });
  queue = job;
  return job;
}

const pages = { '/host': 'host.html', '/pattern': 'pattern.html', '/': 'coach.html', '/panel.js': 'panel.js' };
const PUBLIC = new Set(['/', '/panel.js']);
// tailscale serve also connects from loopback, so check the forwarded headers.
const isLocal = (req) => LOCAL_HOSTS.has(req.headers.host) && !req.headers['x-forwarded-for'];

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const file = pages[pathname];
  if (!file || (!PUBLIC.has(pathname) && !isLocal(req))) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': `text/${file.endsWith('.js') ? 'javascript' : 'html'}; charset=utf-8`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  fs.createReadStream(path.join(__dirname, file)).pipe(res);
});

const peers = { host: null, coach: null, pattern: null };
const send = (ws, msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
const log = (entry) => fs.appendFileSync(LOG, JSON.stringify({ at: Date.now(), ...entry }) + '\n');

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const role = q.get('role');
  const local = isLocal(req) && LOCAL_HOSTS.has((req.headers.origin || '').replace('http://', ''));
  const remote = PUBLIC_ORIGIN && req.headers.origin === PUBLIC_ORIGIN;
  const allowed = role === 'coach' ? (local || remote) && q.get('t') === TOKEN : (role === 'host' || role === 'pattern') && local;
  if (!allowed) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  wss.handleUpgrade(req, socket, head, (ws) => {
    if (peers[role]) peers[role].close(4000, 'replaced');
    peers[role] = ws;
    log({ event: 'join', role });
    if (peers.host && peers.coach && role !== 'pattern') send(peers.host, { type: 'coach-joined' });
    ws.on('error', () => {});
    ws.on('close', () => { if (peers[role] === ws) peers[role] = null; });
    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (msg.type === 'signal') send(role === 'host' ? peers.coach : peers.host, msg);
      else if (msg.type === 'command' && role === 'host') send(ws, { type: 'result', ...(await runCommand(msg)) });
      else if (msg.type === 'log') log({ role, event: msg.event, data: msg.data });
    });
  });
});

let polling = false;
setInterval(async () => {
  if (polling) return;
  polling = true;
  let state = null;
  try { state = await api('GET', '/replay/playback'); } catch { /* no replay */ }
  polling = false;
  send(peers.coach, { type: 'state', state });
  send(peers.host, { type: 'state', state });
}, 100);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`host  http://localhost:${PORT}/host`);
  console.log(`coach http://localhost:${PORT}/?t=${TOKEN}`);
  if (PUBLIC_ORIGIN) console.log(`coach ${PUBLIC_ORIGIN}/?t=${TOKEN}`);
});
