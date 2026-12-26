// The interface both sides use: video, replay controls, measurement.
// Each page supplies command(name, arg) and feeds setState().
document.head.insertAdjacentHTML('beforeend', `<style>
body{margin:0;background:#0d1015;color:#e6e9ef;font:15px system-ui;display:flex;flex-direction:column;height:100vh}
video{flex:1;min-height:0;width:100%;background:#000}
.bar{display:flex;gap:8px;padding:10px;align-items:center;flex-wrap:wrap}button{font:inherit;padding:8px 14px}input{flex:1;min-width:160px}
pre{padding:0 10px 10px;margin:0;white-space:pre-wrap;color:#9fb0c5}</style>`);
document.body.insertAdjacentHTML('afterbegin', `<video id="v" autoplay muted playsinline></video>
<div class="bar"><button id="play">Play / pause</button><button data-by="-5">« 5s</button><button data-by="5">5s »</button>
<input type="range" id="seek" min="0" max="1" step="1" aria-label="Replay position"><span id="time"></span>
<button data-speed="0.5">0.5×</button><button data-speed="1">1×</button><button data-speed="2">2×</button>
<button id="full">Full screen</button><button id="measure">Measure</button></div><pre id="info"></pre>`);

const $ = (id) => document.getElementById(id), v = $('v'), info = $('info');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wall = () => performance.timeOrigin + performance.now();
let state = null, busy = false, dragging = false;

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function setState(next) {
  state = next;
  $('time').textContent = state ? `${fmt(state.time)} / ${fmt(state.length)} ${state.paused ? 'paused' : state.speed + '×'}` : 'No replay running';
  if (state && !dragging) { $('seek').max = state.length; $('seek').value = state.time; }
}
$('play').onclick = () => state && command('pause', !state.paused);
$('seek').oninput = () => { dragging = true; };
$('seek').onchange = async () => { await command('seek', Number($('seek').value)); dragging = false; };
$('full').onclick = () => v.requestFullscreen();
document.querySelectorAll('[data-by]').forEach((b) => { b.onclick = () => state && command('seek', Math.max(0, Math.min(state.length, state.time + Number(b.dataset.by)))); });
document.querySelectorAll('[data-speed]').forEach((b) => { b.onclick = () => command('speed', Number(b.dataset.speed)); });

// Pending replies, shared by both transports.
const results = new Map();
function pending(id) {
  return new Promise((resolve) => {
    results.set(id, resolve);
    setTimeout(() => { if (results.delete(id)) resolve({ id, ok: false, error: 'timeout' }); }, 5000);
  });
}
function settle(m) { results.get(m.id)?.(m); results.delete(m.id); }

const small = Object.assign(document.createElement('canvas'), { width: 96, height: 54 }), sg = small.getContext('2d', { willReadFrequently: true });
function pixels() { sg.drawImage(v, 0, 0, 96, 54); return sg.getImageData(0, 0, 96, 54).data; }
function diff(a, b) { let d = 0; for (let i = 1; i < a.length; i += 4) d += Math.abs(a[i] - b[i]); return d / (a.length / 4); }
const frame = () => new Promise((r) => { const t = setTimeout(() => r(false), 1000); v.requestVideoFrameCallback(() => { clearTimeout(t); r(true); }); });
const summary = (a) => { const s = [...a].sort((x, y) => x - y), at = (p) => s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : null; return { n: s.length, min: at(0), p50: at(0.5), p95: at(0.95), max: at(1) }; };

// Click to visible: pause, toggle the HUD, time the first frame that differs.
async function measureResponse(rounds = 16) {
  const start = state && { paused: state.paused };
  if (!start) return { error: 'no replay' };
  await command('pause', true); await sleep(1200);
  const visible = [], acks = [], apis = []; let misses = 0, on = true;
  for (let i = 0; i < rounds; i++) {
    const before = pixels().slice();
    await sleep(150 + Math.random() * 200);
    const noise = diff(before, pixels());
    on = !on;
    const t0 = performance.now();
    command('hud', on).then((r) => { if (r.ok) { acks.push(performance.now() - t0); apis.push(r.apiMs); } });
    let seen = null;
    while (performance.now() - t0 < 1500) { if (await frame() && diff(before, pixels()) > Math.max(1.5, noise * 4)) { seen = performance.now() - t0; break; } }
    if (seen === null) misses++; else visible.push(seen);
    await sleep(450);
  }
  await command('hud', true);
  await command('pause', start.paused);
  return { visible: summary(visible), ack: summary(acks), api: summary(apis), misses };
}

window.measure = async (kind, amount) => {
  busy = true;
  try { const r = kind === 'pattern' ? await measurePattern(amount) : await measureResponse(amount); send({ type: 'log', event: kind || 'response', data: r }); info.textContent = JSON.stringify(r); setTimeout(() => { busy = false; }, 4000); return r; }
  catch (e) { busy = false; throw e; }
};
$('measure').onclick = () => window.measure('response');
