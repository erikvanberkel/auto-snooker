# Auto Snooker

A 3D snooker match between two bots, rendered in the browser with three.js. You only
see the players' hands: a bridge hand on the cloth and a cue hand gripping the butt.

## Run

Serve the folder and open `index.html`:

```sh
python -m http.server 8765
# then open http://127.0.0.1:8765/
```

The scripts are plain (non-module) files, so double-clicking `index.html` should also work,
but only the local-server route has been tested. three.js loads from the jsDelivr CDN, so you
need an internet connection.

Controls: `C` cycles the camera (TV / Hands / Top / Free), `Space` pauses, `1`–`4`
set the speed (½×, 1×, 2×, 4×). Sound is off until you click **Sound**.

## How it works

| File | What it does |
| --- | --- |
| `js/config.js` | Table, ball and spot dimensions (12 ft table, 52.5 mm balls). |
| `js/physics.js` | Fixed-step 2D physics: sliding/rolling friction, top/back spin (screw, stun, follow), ball and cushion collisions rewound to the exact contact point, jawed pockets. |
| `js/rules.js` | Ball on, fouls and penalties, re-spotting, the last-black rule and the tie re-spot. Free ball, the miss rule and touching ball are not modelled. |
| `js/bot.js` | Finds pots geometrically (ghost ball, clear paths, pocket angle), estimates pot chance from aim error, then simulates power/spin variants and keeps the one that leaves the best next shot. Falls back to simulated safeties and snooker escapes. |
| `js/hands-model.js` | Builds the hand as a signed-distance sculpture (phalanges, metacarpals, thenar/hypothenar pads, finger pads, webbing). It is meshed with surface nets, skinned to a 16-bone skeleton, and given vertex colours for palms, knuckles and creases. |
| `js/hands.js` | Skinned hands, conforming fingernails, poses (bridge, high bridge, grip), and solvers that seat the cue in the thumb/knuckle groove and wrap the fingers round the butt. |
| `js/director.js` | Choreographs each shot: approach, feathering, backswing, pause, strike, follow-through, staying down. Picks a bridge spot (cloth, rail, or high bridge over a ball) that keeps the hand and cue clear of other balls. Also runs the camera. |
| `js/scene.js` | Table with real pocket cut-outs, cloth markings, cushions, rails, lights, balls and cues. |
| `js/main.js` | Game loop, UI, synthesized sound. |

Debug views: `index.html?debug=vega` or `?debug=orion` freezes a shot at address with a free
camera (`&focus=grip` frames the cue hand).

Headless check of physics, rules and bots (plays full frames without graphics):

```sh
node tests/headless.js 3
```
