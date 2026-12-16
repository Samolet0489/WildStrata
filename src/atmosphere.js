/** @typedef {[number,number,number]} Color */
/** @typedef {{zenith:Color,horizon:Color,sun:Color,ambient:number,direct:number,tint:Color}} Atmosphere */

const nightTop = /** @type {Color} */ ([0.061, 0.086, 0.16]);
const nightHorizon = /** @type {Color} */ ([0.19, 0.26, 0.36]);
const dayTop = /** @type {Color} */ ([0.36, 0.59, 0.68]);
const dayHorizon = /** @type {Color} */ ([0.76, 0.84, 0.79]);
const duskTop = /** @type {Color} */ ([0.26, 0.23, 0.40]);
const duskHorizon = /** @type {Color} */ ([0.96, 0.57, 0.34]);

/** @param {Color} a @param {Color} b @param {number} weight @returns {Color} */
function mix(a, b, weight) {
  return [a[0] + (b[0] - a[0]) * weight, a[1] + (b[1] - a[1]) * weight, a[2] + (b[2] - a[2]) * weight];
}

/** @param {number} edge0 @param {number} edge1 @param {number} value */
function smooth(edge0, edge1, value) {
  const x = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return x * x * (3 - 2 * x);
}

/** How much of the day's sky light reaches the ground: 0 at night to 1 by mid-morning. @param {number} time */
export function daylight(time) {
  return smooth(-0.17, 0.31, Math.sin((time - 0.25) * 2 * Math.PI));
}

/** @param {number} time @returns {Atmosphere} */
export function atmosphere(time) {
  const orbit = (time - 0.25) * 2 * Math.PI;
  const height = Math.sin(orbit);
  const daylight = smooth(-0.17, 0.31, height);
  const twilight = (1 - smooth(0.02, 0.37, Math.abs(height))) * 0.9;
  const [x, y, z] = [Math.cos(orbit), height, 0.32];
  const length = Math.hypot(x, y, z);
  return {
    zenith: mix(mix(nightTop, dayTop, daylight), duskTop, twilight),
    horizon: mix(mix(nightHorizon, dayHorizon, daylight), duskHorizon, twilight),
    sun: [x / length, y / length, z / length],
    ambient: 0.43 + 0.44 * daylight,
    direct: 0.33 * smooth(-0.09, 0.35, height),
    tint: mix(mix([0.68, 0.80, 1], [1, 1, 0.95], daylight), [1, 0.77, 0.63], twilight),
  };
}

/** @param {Color} color */
function rgb(color) { return 'rgb(' + color.map(channel => Math.round(channel * 255)).join(',') + ')'; }

/** @param {Atmosphere} light */
export function skyGradient(light) {
  return 'linear-gradient(' + rgb(light.zenith) + ', ' + rgb(light.horizon) + ')';
}

/** @param {number} time @param {number} seconds @param {number} minutes */
export function advanceClock(time, seconds, minutes) {
  return (time + seconds / (minutes * 60)) % 1;
}
