# RAINLINE

**A rooftop parkour game about rain. It runs in a browser tab: one HTML file, no downloads, no assets.**

### [▶ Play it in your browser](https://barelyships.github.io/browsergametest/)

Or download `rainline.html` from the [latest release](https://github.com/barelyships/browsergametest/releases/latest) and open it: it is the whole game, and it needs no internet.
A computer with a graphics card, a mouse and headphones are what it was made for.

![The Reservoir, with the lantern, the Ring Line and the Spire standing upside down in it](docs/images/reservoir.jpg)

New York, some time in the 2080s. It has been raining for eleven years, the streets are canals, and life has moved up to the roofs.
Your aunt Wren kept the city's five lanterns. One night she climbed above the clouds and did not come back.
She left you her glove, her clockwork bird and a letter: *the lanterns are yours now.*

Run, slide, wallrun and swing across nine places that look nothing like each other, relight the lanterns one by one, and climb the Spire to where the rain stops.
Or just stand on a roof for a while and listen.

| | |
|---|---|
| ![The first roof in the rain, with the Spire behind it and a billboard mirrored in the wet tar](docs/images/roofs.jpg) | ![Over the roofs of Lanternway, past a weather forecast that only knows rain](docs/images/neon.jpg) |
| ![The Old Bridge in the rain](docs/images/bridge.jpg) | ![The High Meadow: round islands of grass, and an oak full of lights](docs/images/meadow.jpg) |
| ![Carried up a skyscraper by rising steam, past the balconies](docs/images/climb.jpg) | ![The Honeycomb with its crown lit and the spiral of glass around it](docs/images/crown.jpg) |

**Things to do that nobody asks you to do**

* **Climb the skyscrapers.** All twelve, by ladder, by hand or on the warm air that rises beside them, past the balconies of the people who live there. On every roof is a
  switch: throw it, and the top of the tower turns gold for the whole city to see.
* **Surf back down.** Six long gutters of steep glass carry the rain from the towers to the cisterns: once round the Honeycomb five times, once through the neon of
  Broadwater, once straight into the largest mirror in town. Lean into the glass and go where you look. Hold the slide key when you shoot out over the water, and you
  skim across it, once round the lantern if you like.
* **Hop.** Hold the jump key, strafe, and turn into it. If your hands remember Counter-Strike, they are right.
* **Find Wren's notes**, the market that cannot be seen from above, and the end of the bridge.

## Controls

| | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Run, look | W A S D, mouse | sticks | left thumb, right thumb |
| Jump | Space | A | button |
| Sprint | hold Shift | press the left stick | push the stick all the way |
| Slide, roll | hold Ctrl or C | B | button |
| Hop | keep Space held, or use the mouse wheel | hold A | |
| Tether | hold the left mouse button (or E) | hold a trigger | button |
| Where to? | hold Q | Y | |
| Photo mode, back to the last roof, mute | P, R, M | | |

Low walls vault themselves. Run at a wall and keep going to climb it, run along it to run along it. Hold the tether to be pulled, let go early to fly.
Falling is allowed: you only ever get wet.

## How it is made

Everything you see and hear is computed when the page opens. There are no textures, models, samples or fonts to download apart from one typeface inside the file.

* **A city of 250,000 pieces**, 780 by 700 metres, in about 400 draw calls a frame, reflections included: instanced shapes, one shader, nine places planned by hand and written as code
  ([`src/world/districts`](src/world/districts)), and a small program that puts houses into the gaps between them. Windows are traced rooms behind recessed glass,
  not pictures of windows.
* **Wet light.** Planar reflections at the height of your feet, puddles that fill the low places, a walk through the height map so that the flooded
  streets mirror the houses above them, 2,200 lamps in a clustered grid, and rain that is lit by every one of them.
* **24 materials and 67 signs**, painted on the graphics card and on canvas while the loading line fills.
* **Sound without samples**: rain on tar, tin, glass and water, hail, thunder, footsteps, and music in layers that wake up with the lanterns, all synthesised with
  Web Audio ([`src/audio`](src/audio)).
* **Movement at 120 steps per second**, deterministic and free of any browser code, so that bots can play it in Node. They run every route of the city, climb every tower,
  surf every gutter, and one of them plays the whole story, from the first jump to the kettle ([`tools/journey.mjs`](tools/journey.mjs)).
* **A camera, not a viewport**: motion blur from a shutter, autofocus, light that smears in old glass, eyes that adapt, and time that slows down when a lantern catches.
  All of it can be switched off.

Plain JavaScript modules and [three.js](https://threejs.org). No framework, no engine, no build magic beyond esbuild.

```bash
npm install
npm run dev
```

```bash
npm run build
```

`npm run build` writes the whole game into `docs/index.html`, ready for GitHub Pages. `npm test` runs the movement, collision, story and route tests; `npm run routes`, `npm run towers` and `npm run surf` send
the bots out into the finished city.

![Sunrise above the clouds](docs/images/sunrise.jpg)

## Made with

Designed, written, painted, composed and play-tested in a series of conversations with [Claude Code](https://claude.com/claude-code). The typeface is
[Archivo](https://github.com/Omnibus-Type/Archivo) (SIL Open Font License). three.js is MIT licensed.
