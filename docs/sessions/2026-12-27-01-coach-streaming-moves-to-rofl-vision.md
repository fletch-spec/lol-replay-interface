---
session: c1318c9f-6c13-4195-a52d-cc773975d47e
date: 2026-12-27
model: claude-opus-5-6
duration: 839 min wall clock / ~141 min active
tokens: 273k out / 978k in / 35.8M cache read
branch: spike/stream here; streaming, then main, in rofl-vision
---

# 2026-12-27 - Coach streaming, built here, moved to rofl-vision

## Goal

Fletcher came back to this project after a break: replays can now only be played
from the account that played the game, and v1 is "a player and a coach sitting in
a discord call", with the player's screen streamed to the coach, who watches and
controls the replay in real time. The ask was to assess the project and plan how
to reach v1. It went much further than a plan, and most of it ended up in another
repo.

## What happened

- Built a working spike here: League's window streamed to a browser coach over
  WebRTC, with the coach's controls sent back. Then an Electron player app, so
  League never has to come to the front.
- Found capture sticking near 32 fps, caused by Windows' coarse timers, and fixed
  it with a small native timer module.
- **Only then found that rofl-vision, a newer rewrite of this panel, already
  existed.** Part of the plan and spike repeated things it already knew. The work
  was ported there, and this repo is now reference only.
- Tested the port on a real ARAM Mayhem replay, then with a laptop as the coach
  on the same network: every control passed, about 55 fps received, 90-134 ms from
  click to visible change. Fixed what both runs found, mostly layout, plus a saved
  scan that vanished on reload.
- Added an 80 ms video buffer that turns on only when frames are being dropped.
  The first attempt to measure this was useless: one PC has no network jitter.
  Simulating a bad link gave a clear answer.
- Merged it to `main` in rofl-vision. Fletcher parked the remaining manual tests
  and paused development.

## Changed

- **Files:** here, `spike/stream/` on branch `spike/stream`, and this log.
- **Issues:** none.
- **Briefs:** none here. rofl-vision's `briefs/INDEX.md` has the results.
- **Commits:** here, 3be88c3 and c28ed9d on `spike/stream`. In rofl-vision, all on
  `main`: ff0f4b0, b8b7de1, 30df51c, dca3bcd, 677b293.

## Left open

- **All further work belongs in rofl-vision.** This repo's brief queue and open
  issues were not touched or closed.
- `spike/stream` is pushed but not merged here, on purpose: the port replaced it.
- Parked by Fletcher, listed in rofl-vision's `briefs/INDEX.md`: full screen by
  hand in Chrome, smoothness by eye, a coach on a different network, and a short
  real session. The different network matters most and has never been tried.
- The buffer has only been proven on a simulated network, not on the laptop.
- Not started: a coach without Tailscale (needs hosted signalling plus STUN and
  TURN), shared cues, notes and loops, whiteboarding, an installer, and
  registering the app with Riot.

## Stats

| | |
|---|---|
| Model | claude-opus-5-6 |
| Duration | 839 min wall clock, ~141 min active |
| Turns | 152 assistant, 19 user prompts, 0 subagent |
| Tokens | 273k out, 978k in (new), 35,804k cache read |
| Tools | Bash 169, update_plan 44, browser_batch 15, wrap_up 12, PowerShell 8, WebSearch 5, Read 4, ToolSearch 3 |

_Measured by `node tools/session-stats.js`._
