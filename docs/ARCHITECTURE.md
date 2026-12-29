# RAINLINE: design and architecture

> The rain started eleven years ago. The streets went first. We moved up.

A first-person rooftop parkour game that runs in a browser tab. You cross a flooded city at night, in the rain, on foot and on a
tether you can throw at almost anything, and relight five dead lanterns. Every lantern brings a district back to life. When all
five burn, the Spire wakes up, and you can climb above the *rainline*, the height where the rain stops.

## 1. What it must feel like

1. **Rain you want to sit in.** The rain is the main character. It has to sound soothing enough to leave running in a tab, and look good
   enough that people stop to watch a puddle. Hail, thunder, mist and sun breaking through are events inside a mostly rainy world.
2. **Momentum.** Three moves carry the game and every area must celebrate all of them. **The slide**: drop at full speed, hiss across a wet roof on your hip with a fan of water
   behind you, under a pipe, down a glass slope, off the edge. **The wallrun**: sideways along brick, glass and lit billboards, the city tilted, one hand trailing on the wall.
   **The tether**: it pulls you towards what you grabbed and lets you keep the speed when you let go. They chain into each other without a seam. Nothing should stop the player dead. Falling costs seconds, never progress: you land in water, hear it close over
   your head, and wake up on the last roof.
3. **The city answers.** Lighting a lantern sends a wave of light across the rooftops: windows, signs, reflections, a new layer of
   music, a shift in the weather, a stronger tether. Progress is something you can see from anywhere.
4. **A quiet story.** Your aunt Wren kept the lanterns. One night she climbed above the rainline and did not come back. She left you her
   glove, her mechanical swift, and notes in odd places. The climb ends above the clouds, at sunrise, where the rain finally stops and
   the kettle is on.

### Art direction

* **New York, sometime in the 2080s, eleven years after the flood.** Two cities stacked on top of each other. At roof level the old one: brick, limestone, fire escapes,
  cedar water towers, tar roofs, painted signs. Rising out of it the new one: slender supertall towers in glass, bronze and white composite with a single seam of light running up them,
  sky bridges, a maglev line threading between buildings, delivery drones with small navigation lights, landing decks, screens the size of facades, yellow water taxis on the flooded avenues.
  The future is elegant, precise and slightly worn, never toy-like. Old and new touch everywhere: a carbon-fibre walkway bolted to a cornice, a charging cradle beside a chimney, a smart-glass greenhouse on a tenement.
* **It is always night.** The reference is photographs of New York rooftops in the rain, plus the restraint of Blade Runner 2049, Her and Oblivion; not purple neon cyberpunk. The only daylight in the
  game is the sunrise above the clouds at the very end, which is why it lands.
* **Natural light.** Every bright thing is a believable lamp with a colour temperature (`PAL.sodium`, `lampWarm`, `lampSoft`, `lampNeutral`, `lampCool`, `tube`), a fixture
  you can see, and a pool of light that falls off quickly. Leave darkness between the pools. Clouds glow faintly from the city below. Sometimes the moon comes out while it rains.
* **Real materials.** Old brick, painted brick, stucco, limestone, cast concrete, tar and gravel roofs, galvanised ducts, rusted steel, cedar water tanks. Wet things shine, dry things under a canopy do not.
* **Lived-in roofs.** Roofs are full: water towers, air handlers, ducts, pipes, chimneys, skylights, stair huts, aerials, clothes lines, crates, chairs, plants. Everything is an obstacle or a foothold.
* Dark wet floors are mirrors. Put lit things behind puddles.
* Colour comes from signs, doors and small lamps: restrained, warm against cool. Each district has one accent.
* Vermilion red marks a good line: planks over edges, springboards, pipes. Material `runner`.
* Streets are flooded. Looking down you see dark water, mist and reflections, not cars.

## 2. World layout

Metres, Y up, **north is -Z**, east is +X. Water level is y = 0. The Spire stands at the origin. The clouds sit between y = 235 and y = 285;
above that the air is clear.

| Area | Bounds x | Bounds z | Roof heights | Accent | Identity |
|---|---|---|---|---|---|
| `saltmarket` (start) | -90..90 | 120..285 | 36..58 | vermilion | the Lower East Side that stayed: old brick tenements, water towers, stair huts, chimneys, fire escapes, clothes lines |
| `gantries` | -290..-115 | 10..175 | 44..84 | sodium amber | a supertall under construction: cranes, scaffolds, hanging loads, work lights, assembly robots |
| `glasshouse` | -235..-50 | -255..-95 | 46..76 | green | vertical farms and rooftop greenhouses glowing from inside, planted terraces, trees |
| `lanternway` | 50..235 | -255..-95 | 40..80 | red + warm white | Times Square after the flood: theatres, hotels, huge screens and billboards, narrow gaps, ziplines |
| `cisterns` | 115..290 | 10..175 | 40..70 | cool white + teal | flood engineering: rooftop reservoirs, aqueduct arches, giant pump towers, the maglev station, still water |
| `midtown` | -112..112 | -92..118, outside the Spire | 44..86 | none, just light | limestone and glass office towers around the Spire, sky bridges, long fast lines |
| `bridge` | 93..476 | 210..270 | 45..92 | warm white | the Old Bridge: stone towers with pointed arches, a wooden promenade, two decks of rusting cars, cables you can run up, and the far shore |
| `meadow` | -112..114 | -414..-260 | 57..71 | warm leaf green | the High Meadow: thirty-four round islands of grass on concrete stems, park lanterns, and a two-hundred-year-old oak full of lights |
| `spire` | -42..42 | -42..42 | 40..330 | warm white | an art deco giant carried on upwards in glass and bronze by later centuries, floodlit from its setbacks: the final climb |

**The Ring Line**, an elevated maglev, circles midtown exactly on the borders between the areas: a rounded rectangle through x = -113, x = 113, z = 115 and z = -95, track deck at y = 92,
trains reaching up to y = 97, pylons standing in the flooded streets well away from the gates (`src/world/future.js`, `src/game/traffic.js`). Nothing an area builds within 7 m of that line may be
taller than 84 m, and nothing may block it. The track itself is a fast route for whoever gets up there, and a passing train can be grabbed with the tether.

**Between the houses.** The districts are planned around their routes, with wide water between the blocks. `src/world/infill.js` then puts a slightly lower house into every gap that has room for
one and leaves alleys of two to five metres. It keeps the named canals open (`CANALS`), stays three metres below every route, and hangs washing, wires and red pipes into the alleys, so that whoever
falls can climb back up.

**The skyscrapers.** Twelve of them can be climbed (`src/world/balconies.js`): a gallery all the way round every 9.6 m, red ladders from each one to the next, balconies, two columns of warm air, and
the switch for the crown on the roof. Everything above y = 150 within 17 m of a tower's middle listens to that switch instead of the district's lantern (`power()` in `src/render/common.js`); `gild()` in
`src/world/future.js` hangs up the golden lamps, a colour nothing else on the skyline uses. `npm run towers` sends a climber up every one of them.

**The surf runs.** `src/world/catchers.js` builds gutters of steep glass along any smooth path; `src/world/districts/runs.js` lays six of them through the city. The panes overlap like shingles, so that
no edge ever faces the rider. `npm run surf` rides them all, `node tools/corridor.mjs` tells whether a path is free.

**Air.** Every area has its own light and haze (`src/game/climate.js`), blended over eighty metres at the borders.

When the world grows, `VOL` and `GRID` in `src/world/light-layout.js` and `WORLD` in `src/render/renderer.js` have to cover it. The shaders take their numbers from there.

The recommended lantern order is saltmarket, gantries, glasshouse, lanternway, cisterns, spire, but any order must work.
A plain backdrop of far towers fills the space beyond 330 m.

## 3. Movement metrics (level designers build to these, the controller implements them)

| Move | Numbers |
|---|---|
| Body | capsule radius 0.35, height 1.8 (0.95 while sliding), eye height 1.66 |
| Run | 8.8 m/s after about 0.9 s; uninterrupted flow builds to 10.5. Sprinting adds 1.9 to both |
| Jump | rises 1.45 m, about 0.78 s in the air. **Flat gap: 5.5 m easy, 7 m standard, 8.5 m with a ledge grab** |
| Drop | falls under 3.2 m cost nothing. Deeper falls slow you down unless you roll (slide just before landing). Nothing kills you but water, and water only costs seconds |
| Vault | obstacles 0.45 to 1.35 m high and up to 1.4 m deep are vaulted automatically while running at them. Deeper ones are stepped onto |
| Wall climb + mantle | the run carries up **4.0 m**, ledge included; after that the glove holds on for about 15 m (`grip`, 5 seconds, refilled by standing). `F.CLIMB` costs no grip, `F.SMOOTH` offers no hold. Overhangs up to 1.2 m are swung around. Ledges up to 2.4 m above the feet are grabbed in the air |
| Wallrun | about 12 m along a wall, rising 0.6 m then falling; jump off for about 5 m sideways. Needs a clear wall 2.5 m tall |
| Slide | fits under 1.05 m clearance. Starts with a burst of speed, 7 to 10 m on flat wet roof, as long as you like down a slope (it accelerates). Jumping out of it is the longest jump in the game: 9 m flat gap |
| Tether | range 45 m, pulls towards the hit point for up to 2.4 s, keeps momentum on release. 1 charge at the start, 2 after two lanterns, 3 after four. Recharges on landing, wallrun or zipline |
| Hop | a landing with the jump key held (or pressed in time) is already the next jump and costs no speed. Strafing without running forward while the view turns into it gains speed, up to 23 m/s |
| Surf | steep glass, 50 to 58 degrees (`F.SURF`): no friction, you go where you look. Below about 6 m/s it does not hold. Down a gutter of 6 to 12 degrees people settle at 20 to 28 m/s |
| Zipline | grabbed automatically when you jump into it, 12 to 20 m/s, let go with jump |
| Updraft | lifts 10 to 18 m, beside the skyscrapers up to 45 |
| Springboard | throws you about 4.5 m up |

## 4. Modules and ownership

```
src/
  main.js                 boot, fixed-step loop, wiring, debug API (window.__rl)
  core/      m.js rng.js events.js    math, seeded random, event bus (pure JS)
             input.js                 keyboard, mouse, gamepad, touch -> one InputState
             settings.js              persisted settings and progress
  world/     kit.js                   authoring API, records plain data (pure JS)
             props.js, architecture.js   prefabs built from the kit (pure JS)
             signs.js                    table of signs and billboards (pure JS)
             districts/*.js, city.js  the hand-made world (pure JS)
             infill.js, balconies.js, catchers.js   the houses in between, the way up the skyscrapers, the surf gutters (pure JS)
             collision.js             broadphase, capsule contacts, raycasts (pure JS)
  player/    controller.js            movement simulation at 120 Hz (pure JS)
             camera.js, hands.js      first-person presentation
  render/    renderer.js (frame order), city.js + city-shader.js (instanced city), facades.js (window layouts), forge.js (materials),
             lighting.js (lamps, baked bounce light), sky.js, rain.js, post.js, sign-atlas.js, common.js (shared uniforms and GLSL)
  audio/     index.js + parts         everything that makes sound, fully synthesised
  game/      weather.js climate.js director.js story.js guide.js traffic.js moments.js
  ui/        ...                      DOM overlay
tools/       build.mjs dev.mjs shot.mjs and test drivers
tests/       node --test suites for the pure-JS parts
```

"Pure JS" files import no three.js and touch no DOM, so the whole game except pixels and sound can be play-tested in Node.

Style: plain ES modules, no TypeScript, no framework, 2 spaces, single quotes, lines up to about 150 columns. Comments say why, not what.
Everything is deterministic: use `core/rng.js`, never `Math.random`, in world building and simulation.

Strangers' devices are weaker than they look: a shader may use at most **16 textures** and, on phones, about **224 uniform vectors** (every element of a uniform array costs one). This development machine allows 32 and 4096,
so mistakes do not show here. Counts from `tools/smoke.mjs`; the city shader is at 14 and 70. Shared facts live in textures for that reason: `uVol` (bounce light, use `bakedLight()` / `bakedLightOn()`), `uWater` (layer 0 rain rings,
layer 1 beads and hail), `table(x, row)` (signs, materials, facades). `GLSL_HEAD` replaces `pow`, `sqrt` and `normalize` by versions that cannot return
"not a number", and `sane()` guards everything that is written into the picture: one invalid pixel is enough for glow and reflections to turn it into a black box. Moving light sources: `uMoveA/B/C` in `src/render/common.js`.

GLSL must behave the same on every driver: never call `smoothstep(a, b, x)` with a >= b (undefined; write `1.0 - smoothstep(b, a, x)`), never `pow` a negative base, never divide by something that can be zero,
no implicit derivatives (`texture`, `dFdx`) inside branches or loops that depend on the pixel (use `textureLod`, `textureGrad` or take derivatives first), initialise every variable, no texture that is also the current render target.

## 5. The event bus

`bus.emit(name, payload)`, `bus.on(name, fn)`. Positions are world metres.

| Event | Payload | Sent when |
|---|---|---|
| `jump` | `{kind:'ground'\|'hop'\|'wall'\|'vault'\|'spring'\|'surf', speed}` | leaving the ground or a wall on purpose |
| `land` | `{impact, hard, rolled, surf, x, y, z}` | impact is downward m/s |
| `step` | `{foot:-1\|1, surf, speed, x, y, z}` | every footfall while running |
| `vault` | `{kind:'over'\|'onto', height, side}` | |
| `climb` | `{surf}` | start running up a wall |
| `mantle` | `{height}` | pulling up over a ledge |
| `wallrun` | `{side:-1\|1, surf}` | side -1 = wall on the left |
| `wallstep` | `{side, foot, surf}` | footfalls on the wall |
| `wallend` | `{}` | |
| `slide` | `{on, surf}` | |
| `roll` | `{speed}` | |
| `surf` | `{on, side, speed}` | on and off the glass |
| `run` | `{name, time, best, first, record}` | the end of a surf run |
| `crown` | `{name, count, total, x, y, z}` | the light on top of a skyscraper was switched on |
| `place` | `{id, title, first}` | arriving in another part of town |
| `tether-fire` | `{x, y, z, hit}` | trigger pulled; hit = found something |
| `tether-on` | `{x, y, z, surf, node}` | attached |
| `tether-off` | `{reason:'release'\|'arrive'\|'timeout', speed}` | |
| `tether-empty` | `{}` | tried with no charge left |
| `charges` | `{n, max}` | whenever either changes |
| `zip` | `{on, speed}` | |
| `updraft` | `{on, v}` | |
| `splash` | `{x, z, speed}` | hit the water |
| `respawn` | `{x, y, z}` | back on a roof |
| `weather` | `{name, dur}` | a new preset starts blending in |
| `lightning` | `{az, dist, power, delay}` | flash now, thunder after `delay` seconds |
| `lantern` | `{id, count, x, y, z, color}` | a lantern was lit |
| `upgrade` | `{kind:'charges'\|'range', value}` | |
| `note` | `{id, text, found, total}` | picked up one of Wren's notes |
| `say` | `{text, dur, who}` | subtitle line |
| `objective` | `{id, text}` | the current goal changed |
| `ending` | `{phase:'rise'\|'cloud'\|'above'\|'arrive'\|'done'}` | |
| `pause` | `{on}` | |
| `ui` | `{kind:'hover'\|'click'\|'open'\|'close'}` | interface sounds |
| `hail-hit` | `{x, y, z, surf, near}` | occasional, for close-up hail sounds |

## 6. Interfaces

### Player (`player/controller.js`)

```js
const world = new CollisionWorld(kit.colliders);          // world/collision.js
const player = new Player(world, kit, bus);               // reads kit.anchors, ziplines, updrafts, springs
player.yaw = ...; player.pitch = ...;                     // set by whoever owns the look: mouse, bot, replay
player.step(1 / 120, input);                              // fixed step, deterministic
```

`input`: `{ mx, mz, jump, sprint, slide, tether, jumpHit, slideHit, tetherHit }`. mx is strafe (-1 left, 1 right), mz is forward (1 = forward).
`jump`/`slide`/`tether` are "held", the `...Hit` flags are true for exactly one step.

Yaw 0 looks towards -Z (north); positive yaw turns left; pitch is positive upwards. Forward is `[-sin(yaw)cos(pitch), sin(pitch), -cos(yaw)cos(pitch)]`.

Read-only state for everyone else:

```js
pos {x,y,z}      // feet
prev {x,y,z}     // feet at the previous step, for render interpolation
vel {x,y,z}, speed (horizontal m/s), eyeH (smoothed eye height above the feet)
state            // 'ground' 'air' 'slide' 'wallrun' 'climb' 'mantle' 'vault' 'zip'   (the tether is an overlay, see below)
stateT           // seconds in this state
move             // for scripted moves (vault, mantle): {t: 0..1, kind, height, side}
grounded, surf   // surface name under the feet
wall             // {side, nx, nz, surf} while wallrunning, else null
climbing         // {grip: 0..1, holding, pulls, nx, nz} on a wall, else null ; grip on its own is always there
surfing, hops    // -1 left, 1 right, 0 not on glass ; landings in a row that turned into jumps
stride           // running phase, 1 per step pair, drives hands and head bob
flow             // 0..1 how long you have kept moving well
tether           // {on, x, y, z, t, len, node} ; charges, maxCharges, range
aim              // {ok, x, y, z, dist, node, surf} what the tether would hit now
teleport(x, y, z, yaw)
```

### CollisionWorld (`world/collision.js`)

```js
world.raycast(ox, oy, oz, dx, dy, dz, max, ignoreFlags = 0)  // -> {t, x, y, z, nx, ny, nz, col} | null
world.ground(x, z, fromY, maxDrop = 200)                     // -> {y, col} | null, highest surface at or below fromY
world.capsule(x, y, z, r, h, out)                            // contacts for an upright capsule standing at (x,y,z)
```

### CameraRig (`player/camera.js`) and Hands (`player/hands.js`)

```js
rig = new CameraRig(player, bus, settings); rig.update(dt, alpha)
rig.pos [x,y,z], rig.quat [x,y,z,w], rig.fov (vertical degrees), rig.rush 0..1 (speed feel, used by post effects)
hands = new Hands(player, bus, settings); hands.scene (three.js scene, camera at the origin looking down -Z)
hands.update(dt, rig, weather); hands.muzzle [x,y,z] world position the tether beam starts from
```

### Audio (`audio/index.js`)

```js
audio = new Audio(bus, settings); await audio.start()     // from a click
audio.update(dt, s)
// s = { weather, player, cover 0..1, height, lanterns 0..5, above 0..1, underwater 0..1, paused, title, night, ending }
```

### UI (`ui/index.js`)

```js
ui = new UI(document.getElementById('ui'), bus, settings, actions); ui.update(dt, s)
// actions = { start, resume, pause, respawn, restart, photo(on), weather(name), quality(name) }
```

## 7. Building the world: notes for prop, architecture and level authors

* Everything is made of kit primitives (`src/world/kit.js`): boxes, cylinders, cones, spheres, wedges, quads, rings, bushes, beams, pipes, ramps, cables, panes. The same call creates the visual and the collider.
  Set `col: false` on decoration, put small things in `k.detail(1, ...)` (drawn within 190 m) or `k.detail(2, ...)` (85 m).
* Materials are tinted by `c`. Materials with their own colour (brick, wood, stave, rust, tar, gravel, copper, ply) want pale tints; neutral ones (concrete, stucco, paint, membrane, canvas, walltile) take any colour.
  `wet` 0..1 makes puddles on top faces, `grime` 0..1 dirties the sides, `turn: true` rotates the texture.
* Lamps: `k.light()` has inverse-square falloff and baked shadows. `i: 1` is a good wall lamp, 0.1 a bulb on a string, 4 a floodlight. Keep `r` as small as looks right (5..16 m): at most eight lamps may reach
  any 8 m cell. Always show the fixture (`m: 'emit'`, e 6..16, small). `pw: 1` marks lamps, signs and emitters that only come alive when the district's lantern is lit: about two thirds of them.
* Preview: `node tools/shot.mjs --area saltmarket --view <name> --size 960x540 --out /path.png` (also `--pos x,y,z --look x,y,z`, `--weather`, `--night`, `--list file.json`). `--lit 0` shows the city before any lantern burns.
  Rendering is software-only here: about 3 s per frame after a 10 s start. Use `--list` to take many views in one go.
* Check: `node tools/check-world.mjs --area saltmarket`. Prove routes with `node tools/playtest.mjs`.
* Area bounds and the gates between areas are in `src/world/city.js`.
