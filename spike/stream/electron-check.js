// Frame rate with League uncovered, then fully covered by the player window;
// then both sides driving the same replay. Focus must never change.
const { execFileSync } = require('child_process');
const foreground = () => execFileSync('powershell.exe', ['-NoProfile', '-Command',
  `Add-Type -Name F -Namespace S -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p);'; $p = 0; [void][S.F]::GetWindowThreadProcessId([S.F]::GetForegroundWindow(), [ref]$p); (Get-Process -Id $p).ProcessName`]).toString().trim();

module.exports = async ({ app, screen, player, run, openWindow, leagueSource, sleep, coachUrl }) => {
  const rate = (ms = 3000) => run(`(async () => { const t = stream.getVideoTracks()[0], n = () => t.stats.totalFrames; const a = n(), s = performance.now(); await sleep(${ms}); return +((n() - a) / ((performance.now() - s) / 1000)).toFixed(1); })()`);
  const fresh = (n) => (async () => { const out = []; for (let i = 0; i < n; i++) { await run('stream.getTracks().forEach((t) => t.stop()); startCapture()'); await sleep(700); out.push(await rate(2500)); } return out.join('  '); })();
  const before = foreground();
  console.log('focused app at start:', before);
  await sleep(1000);
  console.log('League uncovered, new captures (fps):', await fresh(3));

  const home = player.getBounds();
  player.setBounds(screen.getPrimaryDisplay().bounds);
  player.moveAbove((await leagueSource()).id);
  await sleep(1000);
  console.log('League covered,   new captures (fps):', await fresh(3));
  console.log('League covered,   click to visible in this window:', JSON.stringify(await run('measure("response", 8)')));
  player.setBounds(home);
  console.log('focused app now:', foreground());

  const coach = await openWindow(coachUrl, { x: home.x + 60, y: home.y + 60, width: 900, height: 640 });
  const ask = (code) => coach.webContents.executeJavaScript(code, true);
  for (let i = 0; i < 40 && !(await ask('channel?.readyState === "open" && v.videoWidth > 0')); i++) await sleep(250);
  const over = []; // long enough to catch the coarse-timer slowdown
  for (let i = 0; i < 6; i++) over.push(await rate(2500));
  console.log('streaming, fps over 15 s:', over.join('  '));
  player.setBounds(screen.getPrimaryDisplay().bounds);
  player.moveAbove((await leagueSource()).id);
  await sleep(1000);
  const hidden = [];
  for (let i = 0; i < 5; i++) hidden.push(await rate(2500));
  console.log('streaming, League covered:', hidden.join('  '), '| coach click to visible:', JSON.stringify((await ask('measure("response", 6)')).visible));
  player.setBounds(home);
  console.log('streaming, host :', JSON.stringify(await run('({ cap: prev.captureFps, sent: prev.fps, w: prev.w, h: prev.h, enc: prev.encoder, ms: +prev.encodeMs.toFixed(1) })')));
  console.log('streaming, coach:', JSON.stringify(await ask('({ fps: prev.fps, dropped: prev.dropped })')));
  const was = await run('state');
  await ask('command("pause", true)'); await sleep(400);
  const a = [await run('state.paused'), await ask('state.paused')];
  await run('command("pause", false)'); await sleep(400);
  const b = [await run('state.paused'), await ask('state.paused')];
  console.log('coach pauses -> [player, coach] see paused:', a, '| player resumes ->', b);
  if (was) await run(`command("pause", ${was.paused})`);
  const after = foreground();
  console.log('focused app at end:', after);
  app.exit(0);
};
