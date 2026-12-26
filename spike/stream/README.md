# Phase 1 spike: stream a replay to a coach

Throwaway code that answers one question: can a coach in a plain browser watch
and control a player's replay with little enough delay? Not wired into `app/`.

- `server.js` - loopback-only server: signalling, link token, allowlisted commands run on the player's side
- `host.html` - player page: captures the League window, sends it over WebRTC
- `coach.html` - coach page: video, controls, `Measure`
- `pattern.html` - timecode window for the self-test
- `start.js` - starts everything in an isolated Chrome profile

```bash
cd app && npm install && cd ../spike/stream
node start.js --selftest --port 3100      # no League needed, about 40 s
node start.js --origin https://<machine>.<tailnet>.ts.net [--coach-ip <LAN IP>]
```

The second form needs `tailscale serve` proxying to port 3000. It waits for a
replay, shares League, and prints the coach link.

## Results, 2026-12-26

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

**Delay passes** the 300 ms target. **Frame rate fails** the 60 fps target.

### Open: capture sits at 33 fps or about 52 fps

The shared League capture held 32-33 fps for the whole session, while other
captures of the same window at the same time usually reached 51-55. A given
setup can land on either. The cause is unknown. Ruled out by test:

- requested frame rate or size, cursor setting, encoding, the peer connection
- League's draw rate (a second capture was faster at the same moment)
- the browser window being in front of or behind League
- the launch flags `start.js` uses

`--webrtc-max-cpu-consumption-percentage` is not in Chrome 159. Next to try:
Electron's capture, then OBS with MediaMTX.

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
- Discord was encoding video at the same time, so the GPU load recorded
  (38% median) is not the cost of this stream.

### Not tested

Whether motion looks smooth to a person (the laptop side was checked by a Claude
session from stills and frame timings), health bars over champions in a fight,
audio, two different networks, a weaker player PC, exclusive fullscreen, streamer mode
(issue #16), and long sessions.
