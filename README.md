# Mirage Pro Snooker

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
set the speed (½×, 1×, 2×, 4×). `A` (or the **Audience** button) cycles the audience between
realistic 3D people (the default), empty seats, and no seats at all, which also removes the
stands and their lights for better performance. `E` (or **Effects**) switches the broadcast
look on or off. These choices are remembered. `` ` `` (backtick) hides the settings (the
buttons and the help line) and `H` hides the game info (score, commentary and banners); press
either again to bring them back. Both together leave just the picture.

## Humour

A dry commentator chips into the feed after hard pots, misses, fouls, in-offs, flukes, long safety battles, big breaks and frame wins. Now and then a moth flutters down from the
lights and settles on the cue ball, and play waits until it leaves. Sometimes a phone goes off in
the crowd while a player is down on a shot, and the referee asks for phones off. Five old friends,
"the lads", sit together in the front row of the top-end stand, and some of the jokes are about
them. To use real names, fill in `FRIENDS` at the top of `js/humor.js`.

## Look

The picture is finished like a TV broadcast: depth of field keeps the action sharp and lets the
arena fall away, bloom glows on the lamps and highlights, faint beams hang in the haze under
the lighting rig with dust drifting in the table light, and a vignette, slight lens fringing,
a warm/cool grade and film grain finish the frame. The broadcast cameras also drift by a few
millimetres, like a camera operator's breathing.

The 3D audience uses all 40 rigged adult avatars from Microsoft's Rocketbox library (MIT, see
[`models/people/CREDITS.md`](models/people/CREDITS.md)). Each avatar is posed seated, the pose is
baked, and it is drawn across the stands in instanced batches, scattered so that nobody sits near
someone in the same outfit. People rest their hands in different ways: palms on the thighs, hands
on the knees, hands clasped in the lap, arms folded, or one of each. Their heads follow the player
until the cue ball is struck, then the cue ball. They breathe, shift in their seats, glance around
and chat to their neighbours, and they keep still and lean in while a player is down on a shot.
When the crowd applauds, they clap.
Until the models have loaded, or if they can't be loaded (for example when the page is opened
from disk), the simpler procedural spectators fill the seats instead.

## Sound

Sound is on by default. Browsers block audio until you interact with the page, so it starts
at your first click or key press (a hint says so until then). Switching it off with **Sound**
is remembered. It needs the page served over http, since the recordings are fetched from
`sounds/`.

Real recordings (credited in [`sounds/CREDITS.md`](sounds/CREDITS.md)) cover the cue strike,
ball-on-ball clicks, pocket drops, chalking and the crowd. Each impact picks a variant and
sets its loudness, brightness and stereo position from impact speed and camera position.
Three layers can be switched separately, and your choices are remembered:

- **Crowd**: arena murmur that hushes when a player gets down on a shot, plus applause for
  difficult pots, 50 and 100 breaks, good breaks ending, and frame wins.
- **Roll**: the sound of balls rolling on the cloth, following the speed of moving balls.
- **Referee**: spoken calls via the browser's speech synthesis ("Foul. Four.", "Vega to
  break off.", "Snookers required.", "Re-spotted black."). It prefers a British English voice.

Before roughly half the shots, the player steps back from the table and chalks the cue tip
(never over the cloth), with the chalking sound.

## How it works

| File | What it does |
| --- | --- |
| `js/config.js` | Table, ball and spot dimensions (12 ft table, 52.5 mm balls). |
| `js/physics.js` | Fixed-step 2D physics: sliding/rolling friction, top/back spin (screw, stun, follow), ball and cushion collisions rewound to the exact contact point, jawed pockets. |
| `js/rules.js` | Ball on, fouls and penalties, re-spotting, the last-black rule and the tie re-spot. Free ball, the miss rule and touching ball are not modelled. |
| `js/pockets.js` | The pockets: cloth rolled over the slate edge, tan leather collar and tabs, knotted nets, and the notches in the table frame they hang in. |
| `js/bot.js` | Finds pots geometrically (ghost ball, clear paths, pocket angle), estimates pot chance from aim error, then simulates power/spin variants and keeps the one that leaves the best next shot. Falls back to simulated safeties and snooker escapes. |
| `js/hands-model.js` | Builds the hand as a signed-distance sculpture (phalanges, metacarpals, thenar/hypothenar pads, finger pads, webbing). It is meshed with surface nets, skinned to a 16-bone skeleton, and given vertex colours for palms, knuckles and creases. |
| `js/hands.js` | Skinned hands, conforming fingernails, poses (bridge, high bridge, grip), and solvers that seat the cue in the thumb/knuckle groove and wrap the fingers round the butt. |
| `js/director.js` | Choreographs each shot: optional chalking, approach, feathering, backswing, pause, strike, follow-through, staying down. Picks a bridge spot (cloth, rail, or high bridge over a ball) that keeps the hand and cue clear of other balls. Also runs the camera. |
| `js/scene.js` | Table with real pocket cut-outs, cloth markings, cushions, rails, the hanging lamp canopy, balls and cues. |
| `js/people.js` | Loads the Rocketbox avatars and poses them seated, with the arms placed by two-bone IK in several resting poses and two clapping poses (baked separately from the body). Seats them as instanced crowds, with a vertex-shader rig that turns heads and bends upper bodies for the idle motion and the look-at. |
| `js/humor.js` | Commentator quips, the moth on the cue ball, phones going off in the crowd, the lads. |
| `js/crowd.js` | The arena: tiered stands on all four sides, advertising hoardings, a lighting rig, and about 380 instanced spectators. They have faces whose eyes follow the ball and blink, and whose brows and mouths show concentration, an "ooh" on a miss, a wince at a foul, and smiles while applauding. Their jointed arms have hands that rest on the lap or clap. Clothing (eight garments), faces (stubble, rosy cheeks, glasses), hair and fabric are painted textures generated in code. |
| `js/post.js` | Post-processing: depth of field, bloom and the lens/film finish. |
| `js/atmosphere.js` | Haze beams from the rig lamps, dust in the light, distance fog. |
| `js/sound.js` | Sample-based sound engine: sprites, stereo placement, limiter, crowd and roll beds, referee voice. |
| `js/main.js` | Game loop, UI, and the hooks that trigger sounds, applause and referee calls. |

Debug views: `index.html?debug=vega` or `?debug=orion` freezes a shot at address with a free
camera (`&focus=grip` frames the cue hand).

Headless check of physics, rules and bots (plays full frames without graphics):

```sh
node tests/headless.js 3
```
