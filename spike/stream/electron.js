// Player app. Shares League without focusing it: this window shows the same
// video and controls as the coach page, and League can sit behind it.
//   npx electron . --origin https://<machine>.<tailnet>.ts.net [--coach-ip <LAN IP>]
//   npx electron . --check --port 3100      frame rate, delay and focus with a real replay
//   npx electron . --selftest --port 3100   timecode window and mock replay, no League
const { app, BrowserWindow, desktopCapturer, screen, session } = require('electron');
const https = require('https');
const crypto = require('crypto');

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const SELFTEST = process.argv.includes('--selftest');
const CHECK = SELFTEST || process.argv.includes('--check');
const PATTERN = process.argv.includes('--pattern');
const PORT = Number(arg('port', 3000));
const TITLE = SELFTEST ? 'SPIKE-PATTERN' : 'League of Legends (TM) Client';
const TOKEN = crypto.randomBytes(12).toString('hex');
const BASE = `http://localhost:${PORT}`;
Object.assign(process.env, { PORT, TOKEN, PUBLIC_ORIGIN: arg('origin', ''), RUN: arg('run', 'electron.jsonl') }, SELFTEST && { MOCK: '1' });

app.setPath('userData', require('path').join(app.getPath('temp'), `lol-spike-electron-${PORT}${PATTERN ? '-pattern' : ''}`));
// Precise timers for capture; see timer.rs. --coarse leaves them off to compare.
if (!process.argv.includes('--coarse')) {
  try { require('./timer.node'); } catch { console.warn('timer.node is not built: capture may drop to 32 fps'); }
}
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const web = { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false };

const leagueSource = async () => (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })).find((s) => s.name === TITLE);
const replayOpen = () => new Promise((r) => {
  const q = https.get({ hostname: '127.0.0.1', port: 2999, path: '/replay/playback', rejectUnauthorized: false, timeout: 1500 }, (res) => { res.resume(); r(res.statusCode === 200); });
  q.on('error', () => r(false)); q.on('timeout', () => q.destroy());
});

function openWindow(url, bounds) {
  const win = new BrowserWindow({ ...bounds, show: false, backgroundColor: '#0d1015', webPreferences: web });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  return win.loadURL(url).then(() => { win.showInactive(); return win; }); // never takes focus
}

app.whenReady().then(async () => {
  if (PATTERN) { const { workArea } = screen.getAllDisplays().at(-1); await openWindow(`${BASE}/pattern`, workArea); return; }
  require('./server.js');
  while (!(await fetch(BASE).then((r) => r.ok, () => false))) await sleep(50);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(['display-capture', 'fullscreen'].includes(permission) && wc.getURL().startsWith(BASE)));
  // Only ever hands over the League window, whatever the page asks for.
  session.defaultSession.setDisplayMediaRequestHandler(async (req, done) => {
    const source = req.securityOrigin.startsWith(BASE) ? await leagueSource() : null;
    source ? done({ video: source }) : done({});
  });
  const area = (screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id) || screen.getPrimaryDisplay()).workArea;
  if (SELFTEST) { // its own process, like League: sharing one GPU process starves the decoder
    const child = require('child_process').spawn(process.execPath, ['.', '--pattern', '--port', String(PORT)], { cwd: __dirname, stdio: 'ignore' });
    app.on('quit', () => child.kill());
    setTimeout(() => { console.error('FAILED self-test timed out'); app.exit(1); }, 50000);
  }
  while (!((SELFTEST || await replayOpen()) && await leagueSource())) await sleep(1000);
  const player = await openWindow(`${BASE}/host?mbps=${arg('mbps', 12)}&height=${arg('height', 1080)}&coachIp=${arg('coach-ip', '')}`,
    { x: area.x + 40, y: area.y + 40, width: Math.min(1500, area.width - 80), height: Math.min(900, area.height - 80) });
  const run = (code) => player.webContents.executeJavaScript(code, true);
  await sleep(500);
  const got = await run('startCapture()');
  console.log(`sharing "${TITLE}" ${got.width}x${got.height}`);
  if (CHECK) await require(arg('script', SELFTEST ? './electron-selftest.js' : './electron-check.js'))({ app, screen, player, run, openWindow, leagueSource, sleep, coachUrl: `${BASE}/?t=${TOKEN}` });
}).catch((e) => { console.error('FAILED', e); app.exit(1); });
app.on('window-all-closed', () => app.quit());
