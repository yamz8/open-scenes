// Light motion for the gateway clip. Both lights are at 1 at t = 0 so the first frame is the still.
// Door glow breathes slowly (one breath per 5 s, down to 86%); the cyan rings pulse twice as fast, down to 60%.
const ease = (t, p) => (1 - Math.cos((2 * Math.PI * t) / p)) / 2;   // 0 at t = 0, 1 at half period
export function lights(t) {
  return { wall: 1 - 0.14 * ease(t, 5), far: 1 - 0.4 * ease(t, 2.5) };
}
