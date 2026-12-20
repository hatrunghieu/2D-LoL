# 2D browser MOBA — planning review

**Proposed first milestone** — Finish a one-lane match against a bot, switch sides, and replay it from the recorded inputs. The [first playable match specification](FIRST_MATCH.md) gives the next implementer a map, two original heroes, combat rules, and pass criteria. It uses the TypeScript, Canvas, and shared simulation architecture from the draft below.

### Changes proposed to the roadmap

| Draft dependency | Proposed change | How to decide when to expand |
| --- | --- | --- |
| Phase 1 promises a solo duel. Bots arrive in Phase 4. | Include a simple opponent, death, respawn, a result screen, and restart in the first slice. | A fresh browser session can reach victory or defeat without developer controls. |
| A full map and roster precede the first network test. | Play the same duel over two sockets immediately after the local slice. Use full snapshots first. | Confirm input ownership, hidden information, and reconnect behavior before scaling to ten players. |
| The terrain cache covers the entire world at startup. | Cache visible tiles with a memory cap. A single 10,000 × 10,000 RGBA layer costs about 381 MiB at one pixel per unit. | Measure cold load, peak cache size, and frame times on a named test device. |
| The map scale is expressed as a percentage of another game. | Set targets in seconds for reaching lane, engaging the first wave, and returning after death. | Use actual playtest timings to tune the three-lane map. |

The proposal keeps the familiar controls, team roles, and long-term 5v5 goal. It uses original heroes, terrain, presentation, and balance. The earlier pitch and its content tables remain below for context. The proposed numbers and design changes are open for review.

---

## Earlier agent draft

# 2D League of Legends (Browser) — Architectural & Implementation Plan

A faithful 2D top-down League of Legends fan-project playable directly in the browser, featuring authentic LoL controls, a slightly compressed 3-lane Summoner's Rift, 10 iconic champions (2 per role), role-aware tactical bots, and room-based 1v1–5v5 multiplayer.

---

## 1. Agreed Product Decisions

| Area | Decision |
| --- | --- |
| **Theme / IP** | Faithful LoL fan-project (real champion names, Summoner's Rift terminology, faithful 2D kit translations) |
| **Visual Style** | Stylized crisp 2D vector / top-down silhouettes, animated weapons, clear hitboxes, custom particle VFX, glowing skillshots, painted-style procedural Rift terrain (60 FPS target) |
| **Tech Stack** | TypeScript + Vite + HTML5 Canvas 2D + shared deterministic simulation core (`packages/shared`) + authoritative Node.js WebSocket server (`ws`) |
| **Runtime Prerequisite** | Install Node.js LTS via `winget install OpenJS.NodeJS.LTS` (not currently installed on host machine) |
| **Game Modes** | Instant Solo vs Bots, Custom Room Lobbies (shareable room code/link, Blue/Red team picker, bot backfill, 1v1 to 5v5), Champion Select, and Practice/Sandbox toggle |
| **Map & Pacing** | Authentic 3-lane Summoner's Rift (Top/Mid/Bot, River, 4 jungle quadrants, Dragon & Baron pits, bushes, 3 lane turrets + Inhibitor + 2 Nexus turrets + Nexus + Fountain per side), ~68–70% compressed travel scale & brisk gold/XP pacing (~15–20 min matches) |
| **Initial Roster** | 10 iconic champions, balanced 2 per role for zero-mirror 5v5 |
| **Core MOBA Depth** | Lv 1–18 + skill leveling, Passive + Q/W/E/R, 6 selectable Summoner Spells (`D`/`F`), Fog of War + Bush stealth + Ward trinket (`4`), Recall (`B`), curated ~40-item shop (Starters, Boots, Components → Legendaries + Recommended Builds); no Runes in v1 |
| **Controls & Camera** | Authentic LoL controls: Right-click move/attack (browser context menu suppressed), Q/W/E/R, D/F, 4, B, P, Tab, Quick Cast w/ indicator toggle, A-click attack-move, S stop, Ctrl+Q/W/E/R level-up, Y camera lock toggle, Space center, edge-pan + minimap click-drag (+ optional WASD pan) |
| **Bot AI** | Role-aware tactical bots (Easy / Normal / Hard) covering Top/Jungle/Mid/ADC/Support, last-hitting, champion-specific skill combos, turret aggro respect, low-HP retreat/recall, recommended item buying, and mid/late-game Dragon/Baron/push grouping |
| **Audio & Feedback** | Procedural Web Audio API SFX, authentic LoL HUD, kill-feed & announcer banners, floating damage/gold text, and `Alt+Click` / `G` radial Smart Pings |

---

## 2. System Architecture & Repository Layout

A single deterministic TypeScript simulation core runs in **both** environments:
- **Solo vs Bots / Practice Mode**: Runs locally in the browser at 0ms latency.
- **Multiplayer Mode**: Runs authoritatively at 30 Hz on the Node.js WebSocket server; clients send lightweight input intents (move, attack, cast, buy, ping) and receive delta state snapshots with entity interpolation and responsive local feedback.
- **Deployment**: In production, the Node.js server serves both the static Vite bundle and the WebSocket endpoint on a single port (ready for localhost, LAN, or Fly.io / Render / VPS).

```text
E:\Projects\2D-LoL\
├── package.json                  # npm workspaces root + scripts (dev, build, test, start)
├── tsconfig.base.json
├── PLAN.md
└── packages/
    ├── shared/                   # Zero-DOM deterministic 30 Hz MOBA simulation
    │   └── src/
    │       ├── engine/           # Simulation loop, fixed-dt tick, RNG, event bus
    │       ├── map/              # Rift geometry, collision grid, navmesh/A*, bushes, vision/FoW
    │       ├── combat/           # Damage calc, armor/MR, shields, CC state machine, projectiles, zones
    │       ├── entities/         # Champion, Minion, Turret, Inhibitor, Nexus, JungleMonster, Ward
    │       ├── champions/        # 10 champion definitions + ability executors (data + behaviors)
    │       ├── items/            # ~40 item catalog, recipe combiner, passive effects, recommended builds
    │       ├── summoners/        # Flash, Ignite, Heal, Exhaust, Smite, Ghost
    │       ├── ai/               # Role planner, lane/jungle micro, champion combat profiles, difficulty
    │       └── protocol/         # Typed client->server commands & server->client delta snapshots
    ├── client/                   # Browser SPA (Vite + TypeScript + HTML5 Canvas 2D)
    │   └── src/
    │       ├── renderer/         # Procedural Rift terrain cache, champions, VFX particles, FoW overlay
    │       ├── input/            # Right-click, Quick/Normal Cast, A-move, camera pan, ping wheel
    │       ├── audio/            # Procedural Web Audio API SFX synthesizer
    │       ├── net/              # LocalSimTransport (0ms solo) vs WebSocketTransport (multiplayer)
    │       └── ui/               # Main menu, Room Lobby, Champ Select, In-Game HUD, Shop, Scoreboard
    └── server/                   # Authoritative Node.js WebSocket + static HTTP server
        └── src/
            ├── index.ts          # HTTP static server + `ws` upgrade on single port
            ├── RoomManager.ts    # Room codes, lobby teams, bot slots, Champ Select state
            └── MatchInstance.ts  # Hosts shared Simulation at 30 Hz, broadcasts per-team FoW-filtered deltas
```

### Key Architectural Invariants
1. **Transport Abstraction (`IGameTransport`)**: Client UI and Canvas renderer consume the exact same snapshot/event interface whether backed by `LocalSimTransport` (solo) or `WebSocketTransport` (multiplayer).
2. **Server-Side Fog-of-War Filtering**: In multiplayer, `MatchInstance` filters entity snapshots per team so enemy positions inside Fog of War or unwarded bushes are never leaked over the wire.
3. **Terrain & Pathfinding**: Map uses a `10000 × 10000` world-unit coordinate space backed by a `200 × 200` (`50u` cell) navigation & sight-blocking grid with smooth A* pathing + string-pulling (funnel/LOS smoothing) and circle-vs-grid wall sliding (including wall-hop validation for Flash, Lee Sin Q/W, Ezreal E, Ahri R, Yasuo E).
4. **Offscreen Terrain Caching**: The procedural painted-style Rift map (lanes, river, walls, pit decals, base tiles) is rendered once into tiled offscreen canvases on match start, so each frame only blits the visible camera viewport + draws dynamic entities, animated bushes, VFX, and the Fog of War mask at a locked 60 FPS.

---

## 3. Summoner's Rift 2D Map Specification

- **World Dimensions**: `10000 × 10000` units (Blue Base bottom-left, Red Base top-right; ~68–70% compressed LoL travel time, champion base MS ~330–355 u/s).
- **Lanes & Minions**:
  - Top, Mid, and Bot lane spline waypoints.
  - Waves spawn at `0:45` and every `30s`: 3 Melee + 3 Caster (+1 Cannon every 3rd wave; Super Minion replaces/joins when enemy Inhibitor is down; Inhibitor respawns after `4:00`).
- **Structures (per team — 11 turrets total)**:
  - Outer, Inner, Inhibitor turret per lane (`9`) + `2` Nexus turrets + `3` Inhibitors + `1` Nexus + Fountain (rapid heal/mana + shop zone + fountain laser).
  - Authentic Turret Targeting: Prioritizes minions/pets unless an enemy champion deals damage to an allied champion within turret range (`620u`), in which case it immediately locks onto the aggressor. Consecutive champion hits ramp damage (+40% per hit, max +120%).
- **Jungle & Neutral Objectives**:
  - Per quadrant: **Blue Sentinel** (ability haste + mana/energy regen buff), **Red Brambleback** (auto-attack burn + slow + HP regen buff), **Gromp**, **Murk Wolves**, **Crimson Raptors**, **Ancient Krugs**.
  - River: **Rift Scuttler** (grants river speed/vision shrine on kill).
  - **Dragon Pit** (bottom-right river): Spawns at `3:00`, respawns every `3:30`; each slay grants a stacking team buff (+6% AD/AP, +5% Armor/MR, +4% MS, +5% Ability Haste).
  - **Baron Pit** (top-left river): Spawns at `10:00`, respawns every `4:30`; grants **Hand of Baron** for `2:30` (bonus AD/AP, empowered recall, nearby allied minions gain massive range/damage/resistance aura).
- **Bushes & Fog of War**:
  - All iconic Rift brush clusters (river bushes, tri-bushes, lane side bushes, jungle corner bushes).
  - 2D grid shadowcasting from allied champions, minions, turrets, and Stealth Wards; units inside a bush are invisible to enemies outside unless revealed by a ward, same-bush ally, or attacking.

---

## 4. The 10 Initial Champions (2 per Role)

Every champion includes authentic base stats + per-level growth, custom vector silhouette + weapon animation, distinct VFX, Passive + Q/W/E/R (ranks 5/5/5/3, R at 6/11/16), and a custom recommended item build.

| Role | Champion | Resource | Passive | Q | W | E | R |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Top** | **Garen** | None | *Perseverance*: Rapid HP regen after 6s out of champion/epic combat | *Decisive Strike*: Cleanse slows, MS burst, next auto deals bonus damage + silences | *Courage*: Brief shield + damage reduction & tenacity burst | *Judgment*: 3s AoE sword spin dealing rapid physical ticks + armor shred | *Demacian Justice*: Target champion for missing-HP true damage execute |
| **Top** | **Darius** | Mana | *Hemorrhage*: Autos/abilities stack bleed (max 5); at 5 stacks gains *Noxian Might* (+bonus AD, instant 5-stack on hit) | *Decimate*: 0.75s windup ring swing; outer blade deals full damage, stacks bleed & heals missing HP | *Crippling Strike*: Empowered auto slowing target; refunds mana & 50% CD on kill | *Apprehend*: Cone axe pull + slow; passive armor penetration | *Noxian Guillotine*: Leap true-damage dunk scaling +20% per bleed stack; resets on kill |
| **Jungle** | **Lee Sin** | Energy | *Flurry*: Next 2 autos after any spell gain +40% AS and restore Energy | *Sonic Wave / Resonating Strike*: Skillshot mark → recast to dash & deal missing-HP bonus damage | *Safeguard / Iron Will*: Dash to ally, ward, or self (shield) → recast for lifesteal/omnivamp | *Tempest / Cripple*: AoE ground slam revealing enemies → recast to slow marked enemies | *Dragon's Rage*: High-damage kickback knocking target through enemies for AoE knockup + bonus damage |
| **Jungle** | **Master Yi** | Mana | *Double Strike*: Every 4th basic attack strikes twice | *Alpha Strike*: Untargetable multi-bounce slash (up to 4 targets); autos reduce CD by 1s | *Meditate*: Channel healing + heavy damage reduction; resets auto timer | *Wuju Style*: Bonus true damage on-hit for 5s | *Highlander*: Huge MS/AS boost + slow immunity; takedowns extend duration & reduce basic CDs by 70% |
| **Mid** | **Yasuo** | Flow (None) | *Way of the Wanderer*: Moving charges Flow shield; Crit Chance doubled | *Steel Tempest*: Linear thrust (CD scales with AS); 2 hits empower 3rd Q into knockup Tornado; circular slash if cast during E | *Wind Wall*: Creates directional barrier for 3.5s destroying all enemy projectiles | *Sweeping Blade*: Short targeted dash through enemy (per-target lockout CD) | *Last Breath*: Blink to Airborne enemy, suspend for 1s, deal damage, gain bonus armor pen on crits |
| **Mid** | **Ahri** | Mana | *Essence Theft*: Minion kills charge heal; champion takedowns grant burst heal | *Orb of Deception*: Boomerang skillshot dealing magic damage out and true damage on return | *Fox-Fire*: Brief MS burst + 3 auto-targeting flames prioritizing champs/charmed targets | *Charm*: Skillshot forcing enemy to walk slowly toward Ahri while unable to act | *Spirit Rush*: Up to 3 dashes firing 3 homing bolts each; champion takedown grants +1 charge |
| **ADC** | **Jinx** | Mana | *Get Excited!*: Massive decaying MS & uncapped AS burst on champion/turret/epic takedown | *Switcheroo!*: Toggle *Pow-Pow* (stacking AS minigun) vs *Fishbones* (+range, +10% AD AoE splash rockets costing mana) | *Zap!*: Telegraphed long-range shock beam dealing heavy physical damage + slow | *Flame Chompers!*: Toss 3 arming traps in a line that root enemies stepping on them | *Super Mega Death Rocket!*: Global accelerating rocket exploding on first champion for AoE missing-HP damage |
| **ADC** | **Ezreal** | Mana | *Rising Spell Force*: Landing abilities grants stacking AS (up to 5 stacks) | *Mystic Shot*: Fast skillshot applying on-hit effects & reducing all ability CDs by 1.5s | *Essence Flux*: Ring attaching to champion/epic/turret; next hit detonates for magic damage + mana refund | *Arcane Shift*: Instant blink firing a homing bolt (prioritizes W-marked targets) | *Trueshot Barrage*: Global wide piercing energy wave dealing heavy magic damage |
| **Support** | **Lux** | Mana | *Illumination*: Abilities mark enemies for 6s; auto-attacks or R detonate for bonus magic damage | *Light Binding*: Skillshot rooting up to 2 enemies in a line | *Prismatic Barrier*: Boomerang wand shielding Lux and passed-through allies twice | *Lucent Singularity*: Ground zone slowing enemies; recast or expire to detonate | *Final Spark*: 0.9s laser telegraph followed by long-range instant high-damage beam |
| **Support** | **Thresh** | Mana | *Damnation*: Slain units drop Souls; walking near (or lanterning) collects permanent Armor + AP | *Death Sentence*: Windup chain hook stunning & tugging target twice; recast to pull Thresh to target | *Dark Passage*: Toss shield lantern; an ally clicking near it dashes directly to Thresh | *Flay*: Directional sweep pushing or pulling enemies + slow; passive windup magic auto damage | *The Box*: Summons 5 spectral walls around Thresh; breaking a wall deals heavy damage + 99% slow |

---

## 5. Core MOBA Systems

### Combat & Crowd Control Engine
- **Damage Mitigation**: `effective = raw * (100 / (100 + resist))` after flat/percent Armor/Magic Penetration; True Damage bypasses resists; Shields absorb damage before HP.
- **Ability Haste**: `cooldown = baseCD * (100 / (100 + haste))`.
- **CC State Machine**: `Slow` (highest slow wins), `Root` (blocks movement/dashes, allows attacks/non-dash spells), `Silence` (blocks spells), `Stun` (blocks all), `Charm` (forced walk toward caster), `Airborne/Knockup` (ignores tenacity, enables Yasuo R), `Untargetable` (Yi Q).

### Summoner Spells (`D` & `F`, selectable in Champ Select)
- **Flash** (short instant blink over walls, 180s CD), **Ignite** (true-damage DoT + 40% Grievous Wounds, 120s CD), **Heal** (self + nearest ally heal & brief MS burst, 150s CD), **Exhaust** (slow + 35% damage reduction on enemy champ, 135s CD), **Smite** (high true damage to jungle monsters/minions + heal, 2 charges, upgrades on jungle clears), **Ghost** (extended MS burst + unit collision ignore, 135s CD).

### Curated Item Shop (~40 Items, 6 Slots + Ward Trinket)
- **Starters (6)**: Doran's Blade, Doran's Ring, Doran's Shield, Jungle Companion Blade (bonus monster burn/XP), Support Atlas (passive gold + quest upgrade), Health Potion (consumable).
- **Boots (6)**: Boots of Speed → Berserker's Greaves, Sorcerer's Shoes, Plated Steelcaps, Mercury's Treads, Ionian Boots of Lucidity.
- **Core Components (~12)**: Long Sword, Amplifying Tome, Ruby Crystal, Cloth Armor, Null-Magic Mantle, Dagger, Pickaxe, B.F. Sword, Needlessly Large Rod, Sheen, Caulfield's Warhammer, Lost Chapter.
- **Iconic Legendaries (~18)**: Infinity Edge, Kraken Slayer, Rapid Firecannon, Blade of the Ruined King, Trinity Force, Black Cleaver, Death's Dance, Guardian Angel, Sunfire Aegis, Thornmail, Spirit Visage, Warmog's Armor, Rabadon's Deathcap, Luden's Companion, Liandry's Torment, Rylai's Crystal Scepter, Banshee's Veil, Locket of the Iron Solari (passive aura/auto-shield).
- **Shop UX**: Open anywhere with `P` (buy/sell/undo only while in Fountain), automatic component deduction when upgrading, category filters + per-champion **Recommended** tab.

---

## 6. Controls, HUD, Audio & Smart Pings

- **Mouse & Keyboard**:
  - `Right-Click` ground = Move (animated green ring); `Right-Click` enemy = Attack/chase (red reticle); browser context menu disabled on canvas.
  - `Q / W / E / R` = Abilities (`Ctrl + Q/W/E/R` to level up); `D / F` = Summoner Spells; `4` = Stealth Ward; `B` = Recall; `P` = Shop; `Tab` (hold) = Scoreboard; `S` = Stop; `A + Left-Click` = Attack-Move (kites nearest target to cursor).
  - Casting Mode setting: Quick Cast (default), Quick Cast with Indicator (show range on key-down, cast on key-up), or Normal Cast.
  - Camera: Unlocked by default with edge-panning, minimap click/drag, and optional WASD pan; `Space` hold to center on champion; `Y` toggle lock.
- **Smart Pings**: `Alt + Left-Click` (or `G` + drag) radial wheel: **Danger**, **On My Way**, **Enemy Missing**, **Assist Me** — renders animated ping beacon on canvas & minimap + distinct chime.
- **Procedural Web Audio (`AudioEngine`)**: Synthesized Web Audio SFX (melee hit, ranged bolt, spell casts, turret lock-on warning beep, CS gold clink, level-up fanfare, ping chimes, multi-kill chords) with volume sliders & mute toggle.
- **LoL HUD**: Bottom-center champion panel (portrait, HP/Resource bars, Passive + Q/W/E/R with CD sweeps, D/F, 6 items + trinket + gold, live stats), bottom-right interactive minimap, top-right KDA/CS/time/team kills, right-side kill-feed, top-center announcer banners (*First Blood*, *Double–Pentakill*, *Turret Destroyed*, *Dragon/Baron Slain*), floating damage/crit/heal/gold popups.

---

## 7. Role-Aware Tactical Bot AI

Each bot runs a deterministic Behavior-Tree + Utility-Scorer at 5–10 Hz inside `packages/shared/src/ai/`:
1. **Role Assignment**: Assigns Top, Jungle, Mid, ADC, Support based on team picks (respecting human players' lane choices).
2. **Macro State Machine**:
   - *Early (`0:00–6:00`)*: Lane farming / jungle clear routes + ganks on pushed enemies.
   - *Mid (`6:00–12:00`)*: Tower plates/pushes, Dragon contests, grouping around outer-turret falls.
   - *Late (`12:00+`)*: Baron setups, 5-man sieges, defending exposed Inhibitors/Nexus.
3. **Micro Behaviors**:
   - **Last-Hitting & Wave Control**: Tracks incoming minion/turret damage to land killing blows.
   - **Turret Safety**: Never dives without minions unless securing a lethal low-HP kill; immediately retreats if turret acquires aggro.
   - **Champion Combat Profiles**: Bespoke combo/targeting rules for all 10 champions (e.g., Garen Q→E→R execute, Darius E→W→Q→R, Lee Sin Q1→Q2 + kick toward allies, Yasuo E→Q3→R + Wind Wall vs incoming skillshots, Ahri E→Q→W→R, Jinx Fishbones at range / Pow-Pow close, Thresh hook on exposed targets + lantern to low-HP allies).
   - **Recall & Shopping**: Retreats to safe brush/turret when HP < 25% or holding sufficient gold, recalls, buys next item in recommended build, returns to lane/objective.
4. **Difficulty Scaling**:
   - **Easy**: ~400ms reaction delay, ~45% last-hit accuracy, minimal skillshot lead, no dodging.
   - **Normal**: ~200ms reaction delay, ~70% last-hit accuracy, basic velocity lead, retreats cleanly.
   - **Hard**: ~80ms reaction delay, ~90% last-hit accuracy, accurate lead prediction, sidesteps telegraphed skillshots (Lux Q/R, Ezreal Q, Thresh Q, Ahri E), timed Smite on Dragon/Baron.

---

## 8. Phased Implementation Roadmap & Verification Plan

### Phase 0 — Environment & Monorepo Bootstrap
- Install Node.js LTS via `winget install OpenJS.NodeJS.LTS` and verify `node -v` / `npm -v`.
- Scaffold npm workspaces (`packages/shared`, `packages/client`, `packages/server`), TypeScript strict configs, Vite, and Vitest.
- **Verify**: `npm run build` and `npm test` pass cleanly; dev server serves blank canvas at `localhost:5173`.

### Phase 1 — Core Engine & Playable Vertical Slice
- Implement deterministic 30 Hz `Simulation`, `10000 × 10000` Rift grid + A* pathfinding + wall sliding, combat math, projectiles, minion waves, turrets (with authentic aggro), Inhibitors, and Nexus win condition.
- Build Canvas 2D renderer with cached Rift terrain, camera system (edge-pan, Space, Y, minimap), authentic LoL mouse/keyboard controls, and 2 starter champions (**Garen** & **Ezreal**) to validate melee + skillshot pipelines.
- **Verify**: Automated simulation unit tests (pathfinding, damage formula, turret aggro, win condition) + playable 1v1 solo match in browser at 60 FPS.

### Phase 2 — Full Summoner's Rift, Vision & Core MOBA Systems
- Complete all Rift terrain/bushes, all 6 jungle camp types, Scuttler, Dragon, and Baron Nashor.
- Implement Fog of War shadowcasting, bush stealth, Stealth Wards (`4`), Recall (`B`), Lv 1–18 XP/leveling, 6 Summoner Spells (`D`/`F`), and the full ~40-item Shop + Inventory UI.
- **Verify**: Unit tests for FoW/bush visibility, recipe combining, gold/XP scaling, Dragon/Baron buffs; manual browser check of warding, recalling, and shopping.

### Phase 3 — All 10 Champions, VFX & Practice Mode
- Implement remaining 8 champions (**Darius, Lee Sin, Master Yi, Yasuo, Ahri, Jinx, Lux, Thresh**) with full Passive + Q/W/E/R mechanics, custom vector silhouettes, weapon animations, and particle/beam/zone VFX.
- Add **Practice / Sandbox Mode** controls (instant gold, reset CDs, spawn target dummy, level up, toggle minions) for rapid champion testing.
- **Verify**: Per-champion Vitest suite validating every ability, edge-case interaction (Yasuo Wind Wall blocking Ezreal R/Lux Q/Thresh Q, Lee Sin Q2/W dashes, Thresh lantern click, Darius R reset, Yi Q untargetability), and interactive verification in Practice Mode.

### Phase 4 — Role-Aware Tactical Bot AI
- Build macro role planner, jungle clear routes, last-hitting, turret safety, recall/shopping, and bespoke combat profiles for all 10 champions across Easy / Normal / Hard difficulties.
- **Verify**: Automated headless 5v5 Bot-vs-Bot soak test (completes full match to Nexus destruction without crashes, stuck bots, or NaN states) + interactive Solo vs Bots playtest.

### Phase 5 — Authoritative Multiplayer, Lobbies & Champ Select
- Build `packages/server` (`ws` + HTTP static server on one port) with `RoomManager` (room codes, Blue/Red team assignment, bot backfill, 1v1–5v5) and `MatchInstance` (30 Hz authoritative sim + per-team FoW-filtered delta snapshots).
- Build Lobby UI, Champion Select UI (pick champion + D/F summoner spells + ready/lock-in), and `WebSocketTransport` with smooth client interpolation.
- **Verify**: Multi-tab/multi-client LAN playtest (2+ browser windows + bot backfill) verifying synced combat, FoW isolation, reconnection/disconnect handling, and single-port production build (`npm run build && npm start`).

### Phase 6 — Audio, Pings, HUD Polish & Performance QA
- Add procedural Web Audio API `AudioEngine`, `Alt+Click`/`G` Smart Ping wheel, full LoL HUD polish, Tab Scoreboard, Announcer banners, Kill-Feed, and End-of-Game stats screen.
- Profile 5v5 teamfight frame times and WebSocket bandwidth to ensure locked 60 FPS and low-latency sync.
- **Verify**: Full end-to-end 5v5 playtest checklist (Solo vs Bots + Multiplayer Room + all 10 champions).

---

## 9. Key Technical Risks & Mitigations

| Risk | Mitigation |
| --- | --- |
| **Skillshot / Wind Wall / Dash edge cases** (e.g., Yasuo W vs global ults, dashing into thick walls) | Model every projectile with a unified `Projectile` entity + `blockableByWindWall` flag; implement `resolveWallDash(from, to)` that snaps to the furthest valid open cell or crosses thin walls cleanly. |
| **Client/Server desync or bandwidth bloat in 5v5** | Server is strictly authoritative; transmit compact delta snapshots (quantized positions/angles + changed fields only) at 20–30 Hz with 50–80ms client interpolation buffer. |
| **Canvas 2D performance during 5v5 teamfights + FoW** | Pre-render static Rift terrain to cached offscreen canvases, render FoW on a low-res (`200 × 200`) offscreen alpha canvas scaled smoothly over the viewport, and pool particle objects to avoid GC pauses. |
| **Bots getting stuck on Rift geometry or feeding turrets** | Use grid A* with clearance padding + unstuck recovery timer; enforce hard turret-aggro retreat override in the bot behavior tree. |
