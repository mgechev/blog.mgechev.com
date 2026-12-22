/**
 * Natural Earth I forward projection matching d3.geoNaturalEarth1() and
 * camera presets for regional focus on the speaking world map.
 */

const DEG_TO_RAD = Math.PI / 180;

const NE1_A0 = 0.8707;
const NE1_A1 = -0.131979;
const NE1_A2 = -0.013791;
const NE1_A3 = 0.003971;
const NE1_A4 = -0.001529;

const NE1_B0 = 1.007226;
const NE1_B1 = 0.015085;
const NE1_B2 = -0.044475;
const NE1_B3 = 0.028874;
const NE1_B4 = -0.005916;

/**
 * Projects geographic longitude and latitude (degrees) onto SVG canvas space.
 * @param {number} lonDeg Longitude in degrees (-180 to 180).
 * @param {number} latDeg Latitude in degrees (-90 to 90).
 * @param {{ scale: number, translate: [number, number] }} meta Projection metadata.
 * @returns {[number, number]} Projected [x, y] coordinates.
 */
export function projectLonLat(lonDeg, latDeg, meta) {
  const lambda = lonDeg * DEG_TO_RAD;
  const phi = latDeg * DEG_TO_RAD;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;

  const xUnit =
    lambda * (NE1_A0 + NE1_A1 * phi2 + phi4 * (NE1_A2 + phi2 * (NE1_A3 * phi2 + NE1_A4 * phi4)));
  const yUnit =
    phi * (NE1_B0 + phi2 * (NE1_B1 + phi4 * (NE1_B2 + NE1_B3 * phi2 + NE1_B4 * phi4)));

  return [meta.translate[0] + meta.scale * xUnit, meta.translate[1] - meta.scale * yUnit];
}

/**
 * Named camera view presets expressed as target viewBox bounds in the 960x480 map space.
 */
export const MAP_REGIONS = Object.freeze([
  Object.freeze({ id: 'world', label: 'World', viewBox: Object.freeze([0, 0, 960, 480]) }),
  Object.freeze({ id: 'americas', label: 'Americas', viewBox: Object.freeze([115, 70, 320, 290]) }),
  Object.freeze({ id: 'europe', label: 'Europe', viewBox: Object.freeze([420, 62, 210, 140]) }),
  Object.freeze({ id: 'asia-pacific', label: 'Asia-Pacific', viewBox: Object.freeze([570, 105, 350, 325]) }),
]);
