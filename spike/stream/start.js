// node start.js            share League, print the coach link
// node start.js --selftest timecode window + local coach + mock replay, then exit
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('../../app/node_modules/ws');

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const SELFTEST = process.argv.includes('--selftest');
const PORT = Number(arg('port', 3000)), CDP = PORT + 6000;
const CHROME = arg('browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const TITLE = SELFTEST ? 'SPIKE-PATTERN' : arg('title', 'League of Legends (TM) Client');
const token = require('crypto').randomBytes(12).toString('hex');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-spike-'));
const kids = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, args, opts) { const k = spawn(cmd, args, opts); kids.push(k); return k; }
let stopping = false;
async function stop(code) {
  if (stopping) return; stopping = true;
  for (const k of kids) k.kill();
  await sleep(1500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome still closing */ }
  process.exit(code);
}
process.on('SIGINT', () => stop(0));

function browser(name, port, url, extra = []) {
  run(CHROME, [`--user-data-dir=${path.join(profile, name)}`, `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--disable-features=CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns', ...extra, url], { stdio: 'ignore' });
}

async function page(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && x.url.includes('localhost'));
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
        let id = 0; const waits = new Map();
        ws.on('message', (d) => { const m = JSON.parse(d); waits.get(m.id)?.(m); waits.delete(m.id); });
        const evaluate = (expression) => new Promise((resolve, reject) => {
          waits.set(++id, (m) => (m.error || m.result.exceptionDetails ? reject(new Error(JSON.stringify(m.error || m.result.exceptionDetails.exception?.description))) : resolve(m.result.result.value)));
          ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
        });
        for (let n = 0; n < 60 && !(await evaluate('location.href !== "about:blank" && document.readyState === "complete"')); n++) await sleep(100);
        return evaluate;
      }
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error(`no page on ${port}`);
}

(async () => {
  run(process.execPath, [path.join(__dirname, 'server.js')], { stdio: 'inherit', env: { ...process.env, PORT, TOKEN: token, MOCK: SELFTEST ? '1' : process.env.MOCK || '', PUBLIC_ORIGIN: arg('origin', '') } });
  await sleep(500);
  const base = `http://localhost:${PORT}`;
  if (SELFTEST) { browser('pattern', CDP + 2, `--app=${base}/pattern`, ['--window-size=1920,1080', '--window-position=0,0']); await page(CDP + 2); await sleep(500); }
  if (!SELFTEST) {
    console.log('waiting for a replay to be open…');
    const up = () => new Promise((r) => {
      const q = require('https').get({ hostname: '127.0.0.1', port: 2999, path: '/replay/playback', rejectUnauthorized: false, timeout: 1500 }, (res) => {
        let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { try { r(res.statusCode === 200 && JSON.parse(b).length > 0); } catch { r(false); } });
      });
      q.on('error', () => r(false)); q.on('timeout', () => q.destroy());
    });
    while (!(await up())) await sleep(1000);
    await sleep(3000);
    console.log('replay is open');
  }
  browser('host', CDP, `${base}/host?mbps=${arg('mbps', 12)}&height=${arg('height', 1080)}&codec=${arg('codec', 'H264')}&coachIp=${arg('coach-ip', '')}`, [`--auto-select-desktop-capture-source=${TITLE}`, '--window-size=700,400']);
  const host = await page(CDP); await sleep(700);
  const got = await host('startCapture()');
  // Confirm the shared window really is the one asked for before anyone joins.
  const hwnd = Number(String(got.deviceId).split(':')[1]);
  const name = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `Add-Type -Name W -Namespace S -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);'; $b = New-Object System.Text.StringBuilder 256; [void][S.W]::GetWindowText([IntPtr]${hwnd}, $b, 256); $b.ToString()`]).toString().trim();
  console.log(`capture "${name}" ${got.width}x${got.height} @${got.frameRate}`);
  if (!name.includes(TITLE)) { await host('stream.getTracks().forEach((t) => t.stop())'); throw new Error(`captured "${name}", wanted "${TITLE}"`); }
  if (!SELFTEST) { console.log('sharing - open the coach link'); return; }
  browser('coach', CDP + 1, `${base}/?t=${token}`, ['--window-size=1280,900']);
  const coach = await page(CDP + 1);
  for (let i = 0; i < 40 && !(await coach('channel?.readyState === "open" && v.videoWidth > 0')); i++) await sleep(250);
  await sleep(2500);
  console.log('host ', JSON.stringify(await host('prev')));
  console.log('coach', JSON.stringify(await coach('prev')));
  console.log('age  ', JSON.stringify(await coach('measure("pattern", 5000)')));
  console.log('click', JSON.stringify(await coach('measure("response", 10)')));
  console.log('bad commands', JSON.stringify(await coach('Promise.all([command("render",{cameraMode:"tps"}),command("speed",99),command("constructor",1),command("seek","5")])')));
  console.log('seek ', JSON.stringify(await coach('command("seek",600).then(async r=>{await sleep(300);return [r,state]})')));
  await stop(0);
})().catch((e) => { console.error('FAILED', e.message); stop(1); });
