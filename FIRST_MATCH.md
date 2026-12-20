# Glasswake — first playable match

Proposal for [the browser MOBA plan](PLAN.md). Glasswake is a working title. All values here are starting points for a playtest.

**The question for the first build** is whether a player can read an incoming shot, dodge it, land a last hit, and decide when to push the tower. Build the smallest match that lets a player make those decisions repeatedly and see a result.

Choose a hero and a side. The bot takes the other hero. Escort waves across a tidal causeway, break the opposing tower, then destroy the exposed engine. On the result screen, offer **Rematch** and **Swap heroes**. Keep the seed and side fixed when swapping heroes so the player can try the same matchup from the other perspective.

## 1. Place the first encounter

Use a 6,400 × 2,400 world. Coordinates start at the upper left. All distances are in world units. Mirror west-side points across x = 3,200 for the east team.

| Feature | Placement | Rule |
| --- | --- | --- |
| West spawn | (480, 1200) | Respawn at full health. Heal 10% max HP each second within 220 of spawn. |
| West engine | (800, 1200) | 1,800 HP. Immune until its tower falls. Show the lock and its reason on hover. |
| West wave | (1000, 1200) | March east on the centerline until an enemy is in reach. |
| West tower | (1960, 1200) | 1,400 HP and 600 range. Display its threat circle when the player approaches. |
| Two reefs | x = 2700–3700, y = 760–980 and 1420–1640 | Solid to heroes and projectiles. Leave the center lane and both outside routes open. |
| Tide lanes | x = 2650–3750, y = 520–720 and 1680–1880 | One strip grants both teams 35% movement speed while inside it. Start north, switch every 20 seconds, and pulse the next strip for 2 seconds beforehand. |

The tide gives a melee player a way around a guarded lane. Leaving the wave costs an opportunity to last-hit. Use moving chevrons on the active strip and a dashed outline on the next one so the state reads without color. The tide never closes a route or changes the navigation grid.

**Timing check.** Spawn heroes at 0 seconds. At 340 and 320 units/s, uninterrupted runs to center take 8.0 and 8.5 seconds. Spawn the first waves at 8 seconds and repeat every 24 seconds. Each front minion moves 8 units per tick and stops at 144 center-to-center distance. With no player interference the fronts meet after 266 movement steps, about 16.87 seconds from match start. That gives players roughly eight seconds to contest a route before farming starts.

Use a fixed 900-unit vertical view at 16:9 and letterbox to the same world view on other aspect ratios for the duel. Show the active tide and both routes on a small overview map, since the strips fall outside a lane-centered camera. Scale the drawing buffer separately for pixel density. Convert pointer coordinates through the canvas bounds, letterbox offset, and camera transform. Test targeting after resizing and at 125% browser zoom.

## 2. Make the matchup readable

Both heroes start with a basic attack and two abilities. Use a 32-unit body radius. Measure reach center to center. The first slice uses physical damage, no random crits, and no mana. Reserve E and R until the two core interactions work.

| Hero | HP / armor / speed | Basic attack | Q | W |
| --- | --- | --- | --- | --- |
| **Brin**, a shipwright with a broad copper mallet | 1,130 / 30 / 340 | 68 damage, 150 reach, 6-tick windup, 27-tick period | **Rivet Line** drives a 300 × 100 rectangle forward after 9 ticks. Deal 95 and slow victims by 30% for 30 ticks. Cooldown 5 s. | **Dry Dock** plants a visible ring of radius 185 at Brin's feet for 2 s. Gain a 100-point shield while inside. Leaving ends it. Cooldown 10 s. |
| **Sela**, a surveyor with a triangular sail | 920 / 18 / 320 | 56 damage, 475 reach, 5-tick windup, 24-tick period, bolt speed 1,200/s | **Sounding** fires a 22-radius probe after 8 ticks, speed 1,000/s, range 800. Deal 110 to the first enemy unit hit. A reef stops it and refunds half the base cooldown. Cooldown 6 s. | **Tack** slides up to 210 toward the cursor over 6 ticks. Stop at the first wall. Crossing into the active tide during the slide reduces its cooldown by 3 s. Cooldown 11 s. |

Show the mallet's impact rectangle and the probe's aim line during windup. Keep their directions fixed once committed. Give the shield a separate white segment on the health bar. Show the slide endpoint before release in indicator mode. Abilities hit units only. Basic attacks can hit structures.

### Commands and combat

- Right-click ground to move or an enemy to chase and repeatedly attack. A + click moves toward the point and attacks the in-range enemy nearest the cursor. S clears the order. Space centers the camera while held. Bind gameplay keys only during play, and suppress the context menu only on the arena.
- A move or stop before basic attack release cancels the windup. At release, recheck reach and target life. A successful release commits the attack period measured from windup start. Movement after release preserves the hit and the next attack time. A released bolt tracks its living target until impact or a reef collision.
- Q and W start cooldown on acceptance. Ignore invalid casts without spending cooldown. Lock movement and basic attacks during Q windup and W slide. Keep the latest movement order for when the lock ends. A new cast can cancel an unreleased basic attack. Death ends pending windups and movement.
- Sweep projectiles over the full tick segment against expanded walls and unit circles. Choose the earliest contact, with terrain winning ties. For equal unit contacts use the smaller entity ID. A probe can hit minions, so standing behind the wave is meaningful.
- For this slice use `floor(raw × 100 / (100 + max(0, armor)))` per hit. Shields absorb the result before HP. Unlisted armor is zero. For example, Brin's basic deals 57 to Sela, and Sela's deals 43 to Brin. Apply each kill and its reward once.

### Close the match loop

1. **Wave.** Spawn three melee minions (300 HP, 24 damage, 144 reach) followed by two ranged minions (180 HP, 30 damage, 300 reach), spaced 55 units apart. Attack every 30 ticks. Prefer opposing minions, then heroes, then unlocked structures in reach. Resume marching when clear. For this slice units pass through each other.
2. **Last hits.** Award a hero 1 scrap for a minion killing blow, or 3 for an enemy hero. Every 5 scrap adds 4 basic damage, up to five upgrades per hero per match. Show the next threshold under the health bar. This tests farming incentives before building the shop.
3. **Tower.** Shoot for 150 damage every 30 ticks. Prefer the nearest enemy minion, then the nearest enemy hero. If an enemy hero in range damages a defending hero in range, prioritize the attacker for 60 ticks or until they leave or die. Warn on lock and preserve the existing shot timer. Reduce incoming structure damage by 80% unless a living attacking minion is within 600 of that structure.
4. **Death.** Remove dead units from targeting immediately. Return heroes at spawn after 8 seconds with scrap and upgrades intact. Clear temporary effects and orders. Cooldowns continue while dead. Keep the camera usable and show the countdown.
5. **Finish.** Check both engines after resolving the tick. Simultaneous destruction is a draw. Freeze simulation, display the result, time, kills, and last hits, and allow a fresh match without a page reload. Clear queued input, timers, and effects between matches.

## 3. Give the duel an opponent

Run a bot decision every 6 ticks using the same observation and command interface as a player. Use the seed to choose each bot's initial decision offset (0–5 ticks) and break ties between equally good targets. Use this priority order and log the selected reason in debug builds.

1. Below 25% HP or targeted by the tower, retreat out of danger. If low, continue to spawn and heal to 80% before returning.
2. Take an available last hit. Otherwise, if a hero is in Q range and Q is ready, aim at the current visible position. Brin shields when trading. Sela slides away when Brin gets within 200. Use basic attacks against an exposed enemy hero between casts when safe.
3. With a friendly wave under the enemy tower, attack the tower. Push the engine once unlocked. Otherwise attack the closest enemy minion and follow the wave, staying outside hostile tower range when unsupported.
4. If a move order makes no progress for 2 seconds, replan around the reef with body clearance. Record the start, goal, and tick if the retry also fails.

Keep the first bot simple enough to explain a loss from the replay. Defer jungle routes, difficulty settings, and coordinated team fights until the duel works.

## 4. Build in this order

| Step | Deliverable | Exit test |
| --- | --- | --- |
| 0. Bootstrap | Check for Node and npm, then set up the proposed workspaces, strict TypeScript and Vitest. | Root build and test scripts work on a clean install. |
| 1. Headless lane | Fixed ticks, commands, movement, two reefs, waves, structures, and match end in shared code. | With one side's wave spawner disabled in a test fixture, the other side destroys the tower before the engine. Mirror the fixture and verify the winner flips. |
| 2. Browser duel | Local transport, two heroes, bot, tide, camera, HUD, and restart. | Play both heroes. Cancel a windup, kite after release, dodge a probe, draw tower aggro, respawn, and finish a match. |
| 3. Two clients | Host the duel on the proposed WebSocket server. Add one test patch of concealed terrain and a reconnect flow. | Two tabs agree on the result. Inspect the enemy connection during concealment and reconnect. No hidden location appears in a snapshot or event. |
| 4. Expand | Add three original lanes, team vision, recall, economy, and objectives. Replace scrap with shop gold. Then grow the roster and role bots. | Record travel times, resource gains by role, tower deaths, and match lengths before committing to a full item catalog or tuning 5v5. |

### Shared simulation contract

Use a 30 Hz fixed step in both runtimes. Store durations as integer ticks and positions at a defined precision. Keep wall-clock time, rendering, and sound outside the simulation. Each tick runs in this order.

1. Expire effects, spawn waves, respawn heroes, and update the tide.
2. Collect player and bot commands. Order by assigned tick, player slot, then sequence number. Ignore duplicate sequences. Validate against current state.
3. Move units, release attacks and casts, then advance projectiles. Resolve hits in stable source and event order. Resolve deaths, rewards, structure unlocks, and match end.
4. Produce each team's view and events, then record the replay checkpoint. Render between snapshots independently of the tick rate.

Record the rules version, seed, starting slots, and accepted commands including bot orders with their assigned ticks. Disable bot decisions during replay. Keep bot randomness separate from combat randomness. Compare canonical simulation state hashes every 30 ticks in Node and the browser, including cooldowns, pending attacks, and combat random generator state. Exclude bot decision state. A failure should report the first divergent tick interval.

**Networking.** Bind each connection to its slot. The client sends sequence, intent, and target. The host assigns the execution tick and validates target visibility, range, and cooldowns. Start with full team views at 15 Hz, each carrying the tick and last processed input sequence. Filter hidden entities, target references, sounds, and hit events before serialization. On disconnect, stop the hero and reserve the slot for 20 seconds using a private reconnect token. On return, send a fresh team view and discard stale interpolation history. After timeout, give the slot to a bot. Measure bandwidth before adding deltas.

**Rendering.** Start with 512 × 512 pixel terrain tiles and a 32-tile least-recently-used cache (32 MiB of raw RGBA at that resolution). Cap actual backing bytes when increasing pixel density. Draw tide, units, telegraphs, and HUD separately. Log frame times and tile churn during repeated camera sweeps.

## 5. Decide whether to expand

- **Timing regression.** Start Brin's basic at tick 100. Stop at 105 and expect zero damage. Repeat with stop at 107 and expect one hit at 106 and no new windup before 127. Verify a probe blocked by a reef gives a 90-tick refund exactly once.
- **Match regression.** Run 10 seeded bot duels with sides swapped for each seed. Fail on non-finite state, duplicate rewards, an invalid spawn, or any match still running after 12 simulated minutes. Save the first failing replay. Investigate stalemates before adding a time limit.
- **Player test.** Play at least three games with each hero. Record time to first last hit, first tower, match end, and whether a player used the tide to start or avoid a fight. Aim for 4–8 minutes for this duel. Keep the draft's 15–20 minute target for the eventual team mode. If neither side uses the tide, revisit route length and readability before expanding it across the map.
- **Browser test.** Record device, browser, resolution, and pixel ratio. Target p95 frame time at or below 16.7 ms over 60 seconds of combat at 1080p. Blur the tab during an indicator cast and verify it cancels cleanly. Pause local play when hidden. In multiplayer, discard stale inputs and refresh the team view on return.
