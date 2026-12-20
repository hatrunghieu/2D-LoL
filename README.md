# League 2D — Summoner's Rift 5v5 (Browser MOBA)

A browser-based 2D top-down 5v5 League of Legends fan project built with **TypeScript**, **Vite**, **HTML5 Canvas 2D**, a shared deterministic **30 Hz** simulation engine (`packages/shared`), and an authoritative **Node.js WebSocket** server (`packages/server`).

## Features

- **5 Iconic Champions** with authentic Passive + `Q / W / E / R` kits, local Data Dragon portraits & skill icons, and 60 FPS Canvas 2D VFX:
  - **Garen** (Top), **Lee Sin** (Jungle), **Ahri** (Mid), **Ezreal** (ADC), **Lux** (Support)
- **Summoner's Rift 5v5 Map**:
  - Exact `200×200` terrain grid (`8000×8000` world units) extracted from Summoner's Rift, with 2.5D SDF-shaded tiles, river caustics, and baked minimap.
  - 22 turrets (with authentic aggro, `+40%` damage ramp, and `-80%` Backdoor Protection), 6 inhibitors, 2 nexuses, 3-lane minion waves, Dragon, Baron Nashor, Blue/Red buff & minor jungle camps, Fog of War, and bush stealth.
- **Core LoL Mechanics**:
  - Nonlinear Riot stat growth, Ability Haste (`100 / (100 + AH)`), Movement Speed soft caps (`415 / 490`, floor `220`), 4-step Penetration/Reduction, negative resistance amplification, multiplicative Tenacity (Airborne immune), Recall interruption on direct HP damage, Lifesteal & Red Buff burn/slow (melee & ranged), Grievous Wounds (`-40%`), Blue/Red buff transfer on kill, Shutdown Bounties, and `50%` Assist Pool.
- **6 Summoner Spells (`D` / `F`)**: Flash, Ignite, Heal, Exhaust, Smite, Ghost — selectable in Champion Select and live Multiplayer Lobbies.
- **27-Item Shop (`P`)**: Starters, Boots, AD/Crit, AP, Tank, and counter-build items (*Mercury's Treads*, *Lord Dominik's Regards*, *Void Staff*, *Black Cleaver*, *Infinity Edge*).
- **Game Modes**:
  - **Solo 5v5 vs Bots** (role-aware bots with lane farming, jungle routing, smart Summoner Spells, and Recall)
  - **Practice Tool** (`+5000g`, `+1 Level`, `Refresh CDs & HP`, `Spawn Dummy`, `Toggle Minions`, `Teleport Mid`)
  - **Multiplayer Rooms (1–10 players)** with shareable room codes, live `update_slot` team/champion/spell editing, bot backfill, server-side Fog-of-War filtering, and 20s disconnect reconnect grace.
- **Controls & Feedback**:
  - **4-Way Smart Ping Radial Wheel** (`Alt + Left-Click` or `G` + drag): *Danger*, *On My Way*, *Assist*, *Missing* with distinct map beacons & Web Audio chimes.

## Quick Start

Requires **Node.js 20+**.

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3001` in your browser.

### Deploy on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/hatrunghieu/2D-LoL)

Uses [render.yaml](./render.yaml) (Node 22, Singapore region, Free plan, `/health` check). If creating a Web Service manually instead:

- **Build Command**: `npm ci --include=dev && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/health`
- **Region**: `Singapore`

### Development & Verification

```bash
npm run dev:server   # Start authoritative WS + HTTP server
npm run dev:client   # Start Vite dev server
npm run typecheck    # TypeScript check across all 3 workspaces
npm test             # Run Vitest unit, soak, and multiplayer tests
```

To re-fetch official champion/skill/summoner/item icons locally into `packages/client/public/assets/`:

```bash
node scripts/fetch-lol-assets.mjs
```

## Controls

| Key / Input | Action |
| --- | --- |
| `Right-Click` | Move / Attack target (also works on minimap) |
| `Q / W / E / R` | Cast abilities (`Ctrl + Q/W/E/R` to level up) |
| `D / F` | Cast Summoner Spells |
| `4` | Place Stealth Ward |
| `B` | Recall to Fountain |
| `P` | Open / Close Item Shop |
| `A + Left-Click` | Attack-Move |
| `S` | Stop / Cancel pending windup |
| `Tab` (hold) | 5v5 Scoreboard |
| `Alt + Left-Click` / `G` | 4-Way Smart Ping Radial Wheel |
| `Space` (hold) / `Y` | Center camera / Toggle camera lock |

## Project Structure

```text
packages/
├── shared/   # Deterministic 30 Hz MOBA simulation, Rift map/navgrid, combat math, bot AI, protocol
├── client/   # Vite + HTML5 Canvas 2D renderer, SDF tile cache, VFX engine, audio, HUD & lobby UI
└── server/   # Authoritative Node.js HTTP static + WebSocket server (RoomManager, MatchInstance)
scripts/
├── extract-rift-map.mjs   # Extracts 200x200 terrain grid from Summoner's_Rift_Minimap.webp
└── fetch-lol-assets.mjs   # Downloads Riot Data Dragon portraits, skills, summoners & item icons
```

## Documentation

- [PLAN.md](./PLAN.md) — Architectural & implementation roadmap
- [LOL_MECHANICS_REFERENCE.md](./LOL_MECHANICS_REFERENCE.md) — Vietnamese reference for LoL formulas, waves, economy, objectives, CC & codebase mapping

## Disclaimer

Non-commercial fan-made project for educational and personal use. League of Legends, champion names, and Data Dragon assets are trademarks and copyrighted property of Riot Games, Inc.
