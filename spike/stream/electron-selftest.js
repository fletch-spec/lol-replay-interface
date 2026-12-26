// Known-answer checks: a window that displays the clock, and a mock replay.
module.exports = async ({ app, player, run, openWindow, sleep, coachUrl }) => {
  const h = player.getBounds();
  const coach = await openWindow(coachUrl, { x: h.x + 60, y: h.y + 60, width: 900, height: 640 });
  const ask = (code) => coach.webContents.executeJavaScript(code, true);
  const fails = [], check = (name, ok, detail) => { console.log(ok ? 'ok  ' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); if (!ok) fails.push(name); };
  for (let i = 0; i < 40 && !(await ask('channel?.readyState === "open" && v.videoWidth > 0')); i++) await sleep(250);
  await sleep(2500);
  const age = await ask('measure("pattern", 5000)');
  check('every frame readable', age.unreadable === 0 && age.ages.n > 100, age);
  const coachClick = await ask('measure("response", 8)');
  check('coach clicks all seen', coachClick.misses === 0, coachClick.visible);
  const playerClick = await run('measure("response", 8)');
  check('player clicks all seen', playerClick.misses === 0, playerClick.visible);
  const bad = 'Promise.all([command("render", { cameraMode: "tps" }), command("speed", 99), command("constructor", 1), command("seek", "5"), command("seek", -1)]).then((r) => r.every((x) => x.error === "rejected"))';
  check('unsafe commands rejected, coach', await ask(bad));
  check('unsafe commands rejected, player', await run(bad));
  await ask('command("seek", 600)'); await sleep(300);
  const seen = [await run('state.time'), await ask('state.time')];
  check('coach seek seen by both', seen.every((t) => Math.abs(t - 600) < 2), seen);
  await run('command("speed", 2)'); await sleep(300);
  check('player speed seen by both', await run('state.speed') === 2 && await ask('state.speed') === 2);
  console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
  app.exit(fails.length ? 1 : 0);
};
