// Shared constants for the snooker simulation (SI units: metres, seconds).
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const R = 0.02625; // ball radius (52.5 mm balls)
  const L = 3.569; // playing area length between cushion noses (12 ft table)
  const W = 1.778; // playing area width

  const C = {
    R,
    L,
    W,
    HX: L / 2,
    HZ: W / 2,
    BAULK_X: -L / 2 + 0.737,
    D_R: 0.292,
    CUSHION_W: 0.05,
    CUSHION_H: 0.04,
    RAIL_W: 0.13,
    CORNER_MOUTH: 0.092, // distance between the two jaw points of a corner pocket
    MIDDLE_MOUTH: 0.11,
    G: 9.81,
    MU_SLIDE: 0.2,
    MU_ROLL: 0.0125,
    E_BALL: 0.94,
    DT: 1 / 600,
    MAX_SPEED: 5.8,
  };

  // Spot positions. x runs from the baulk end (-) to the top end (+).
  // Seen from the baulk end looking up the table, +z is on the right.
  C.SPOTS = {
    yellow: { x: C.BAULK_X, z: C.D_R },
    green: { x: C.BAULK_X, z: -C.D_R },
    brown: { x: C.BAULK_X, z: 0 },
    blue: { x: 0, z: 0 },
    pink: { x: L / 4, z: 0 },
    black: { x: L / 2 - 0.324, z: 0 },
  };
  C.VALUES = { cue: 0, red: 1, yellow: 2, green: 3, brown: 4, blue: 5, pink: 6, black: 7 };
  C.COLOR_ORDER = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];
  C.BALL_COLORS = {
    cue: 0xf3efe2,
    red: 0xa00a12,
    yellow: 0xf0bd16,
    green: 0x0b6a33,
    brown: 0x6b3817,
    blue: 0x0d3fae,
    pink: 0xf08bb0,
    black: 0x0b0b0d,
  };

  S.C = C;
  if (typeof module !== 'undefined') module.exports = S;
})();
