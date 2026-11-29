// Plays bot-vs-bot frames without graphics and checks invariants.
// Usage: node tests/headless.js [frames]
require('../js/config.js');
require('../js/physics.js');
require('../js/rules.js');
const S = require('../js/bot.js');

const { Physics: P, Rules, Bot, C } = S;
const frames = Number(process.argv[2] || 2);
const profiles = [
  { sigma: 0.0008, powerSigma: 0.03, spinSigma: 0.06, safetyAbove: 0.45 },
  { sigma: 0.0009, powerSigma: 0.035, spinSigma: 0.08, safetyAbove: 0.5 },
];

function assert(cond, msg) {
  if (!cond) { console.error('ASSERT FAILED:', msg); process.exit(1); }
}

let totalShots = 0;
let totalPlanMs = 0;
for (let f = 0; f < frames; f++) {
  const balls = P.createBalls();
  const st = Rules.newFrame(f % 2);
  let shots = 0;
  let pots = 0;
  let fouls = 0;
  let bestBreak = 0;
  while (!st.frameOver && shots < 400) {
    const t0 = Date.now();
    const gen = Bot.plan(st, balls, profiles[st.current]);
    let r = gen.next();
    while (!r.done) r = gen.next();
    totalPlanMs += Date.now() - t0;
    const { place, shot } = r.value;
    if (place) Object.assign(balls[0], { x: place.x, z: place.z, on: true });
    assert(balls[0].on, 'cue ball must be on table before a shot');
    const ev = P.simulate(balls, shot, 20);
    const j = Rules.judge(st, balls, ev);
    const before = st.scores[0] + st.scores[1];
    Rules.apply(st, balls, j);
    if (j.foul) fouls++;
    pots += j.legalPots.length;
    bestBreak = Math.max(bestBreak, ...st.highBreak);
    assert(st.scores[0] + st.scores[1] >= before, 'scores never decrease');
    // no overlaps after the shot
    const on = balls.filter((b) => b.on);
    for (let i = 0; i < on.length; i++) {
      for (let k = i + 1; k < on.length; k++) {
        const d = Math.hypot(on[i].x - on[k].x, on[i].z - on[k].z);
        assert(d > 2 * C.R - 0.002, `balls ${on[i].id}/${on[k].id} overlap (${d.toFixed(4)})`);
      }
      assert(Math.abs(on[i].x) < C.HX && Math.abs(on[i].z) < C.HZ, `ball ${on[i].id} outside table`);
    }
    shots++;
  }
  totalShots += shots;
  console.log(
    `frame ${f + 1}: ${st.frameOver ? 'over' : 'UNFINISHED'} score ${st.scores.join('-')} ` +
      `shots ${shots} pots ${pots} fouls ${fouls} high break ${bestBreak} reds left ${Rules.redsLeft(balls)}`,
  );
}
console.log(`avg planning time ${(totalPlanMs / totalShots).toFixed(0)} ms/shot`);
