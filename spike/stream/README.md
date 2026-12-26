# Phase 1 spike: stream a replay to a coach

Throwaway code that answers one question: can a coach in a plain browser watch
and control a player's replay with little enough delay? Not wired into `app/`.

- `electron.js` - player app: captures League, runs the server, never takes focus
- `host.html` / `coach.html` - player and coach pages; both use `panel.js`, the shared video and controls
- `server.js` - loopback-only server: signalling, link token, allowlisted commands run on the player's side
- `timer.rs` - native helper that keeps capture above 50 fps (see below)
- `electron-check.js` / `electron-selftest.js`, `pattern.html` - checks with and without League

```bash
cd app && npm install && cd ../spike/stream
npm install && npx install-electron --no && npm run timer   # needs Rust with MSVC
npm run selftest      # no League needed
npm run check         # with a replay open
npx electron . --origin https://<machine>.<tailnet>.ts.net [--coach-ip <LAN IP>]
```

The last form needs `tailscale serve` proxying to port 3000. It waits for a
replay, shares League, and prints the coach link.

## Electron player app, 2026-12-26

Same desktop and replay as below. The coach page ran on the same PC, so these
have no network delay in them.

| | Result |
|---|---|
| Capture, League uncovered / fully covered | 54-56 fps / 54-55 fps |
| Streaming at 2580x1080, League uncovered / fully covered | 51-55 fps / 50-54 fps, 0 dropped by the decoder |
| Frames shown on the coach page | 42-48 fps |
| Click to visible, player / coach, median | 49-58 ms / 97-114 ms |
| Focus | another app was in front at every sample |
| Pause from either side | seen by both |

**The player can use the same interface as the coach, with League behind it.**
League must not be minimised, which stops it drawing (not tested here).

### The 33 fps problem: found and fixed

Capturing this 3440x1440 window takes about 18 ms per frame. Some time after
launch, Windows timers in the capturing process fall back to 15.6 ms ticks, and
18 ms rounds up to two ticks: 31 ms, or 32 fps. `timer.rs` keeps 1 ms timers on
from inside the process.

Two copies capturing the same window at once, 37 s each, start order swapped:

| | Run 1 | Run 2 |
|---|---|---|
| With helper | 52-55 fps throughout | 51-54 fps throughout |
| Without | 52-55, then 32-34 fps | 32-33 fps throughout |

What starts the fallback is unknown; it is not a fixed delay. A web page cannot
load the helper, so this fix needs an app on the player's side. The coach only
receives video and can stay in a browser.

## First run in Chrome, 2026-12-26

This used a Chrome runner, since replaced by `electron.js`.

Desktop (Ryzen 7 9700X, RTX 5060, League 3440x1440 borderless, patch 26.24)
to a laptop (i7-9750H, RTX 2060, 1080p 60 Hz, Wi-Fi 6 at 5 GHz) on the same LAN, about 12 minutes of an ARAM replay.

| | Live League to laptop | Self-test, one PC |
|---|---|---|
| Click to visible change, median | 153 ms and 172 ms (two runs, 32/32 detected) | 88-121 ms |
| Click to visible change, worst | 217 ms | 134 ms |
| Picture | 2580x1080 | 1906x1072 |
| Frame rate | 32-33 fps | 50-52 fps |
| Bandwidth, median / p95 | 6.1 / 12.3 Mbps | about 1 Mbps |
| Frames skipped on the coach's screen | 22 of 1,950 over one minute (1.1%) | not measured |
| Encode time | 7.4 ms, hardware H.264 | 5-6 ms |

"Click to visible" pauses the replay, toggles the HUD from the coach page and
times the first changed frame, so it includes League's own response.

**Delay passes** the 300 ms target. **Frame rate fails** the 60 fps target; see the
fix above.

### Other findings

- All coach controls worked: play/pause, 5 s skips, slider, 0.5x, 1x and 2x.
- Readability depends on how large the coach page shows the video. At native size
  the minimap, names, spell icons and team health bars were sharp. In a pane about
  650 px wide, icons and health bars were not readable. Give v1's coach page a
  video-first layout and a fullscreen mode.
- Receiving WebRTC video does not need HTTPS. Only capture and the clipboard do.
- The first connection failed. The coach's browser hid its LAN address behind an
  mDNS `.local` name the player's machine could not resolve. `--coach-ip` works
  around that here; v1 needs STUN and a TURN relay.
- A test window drawn by the capturing app itself starves the coach's decoder.
  The self-test runs it as a separate process, as League is.
- Discord was encoding video at the same time, so the GPU load recorded
  (38% median) is not the cost of this stream.

### Not tested

Whether motion looks smooth to a person (the laptop side was checked by a Claude
session from stills and frame timings), health bars over champions in a fight,
audio, the Electron app with the laptop, two different networks, a weaker player PC, exclusive fullscreen, streamer mode
(issue #16), and long sessions.
