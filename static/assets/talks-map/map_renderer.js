/**
 * SVG world map renderer: draws graticule, country polygons with visited-state
 * tinting, and interactive scaled location pins with full keyboard accessibility.
 */

import { projectLonLat } from './projection.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BASE_PIN_RADIUS = 3.5;
const LOG_RADIUS_FACTOR = 1.15;
const HALO_SCALE = 2.05;
const HIT_TARGET_MIN_RADIUS = 6.5;

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

/**
 * Computes logarithmic base pin radius in world SVG units before zoom scaling.
 */
function basePinRadius(talkCount) {
  return BASE_PIN_RADIUS + Math.log2(Math.max(1, talkCount)) * LOG_RADIUS_FACTOR;
}

/**
 * Converts a point in world SVG coordinates into pixels relative to the stage container.
 */
function svgPointToStagePx(svg, stage, svgX, svgY) {
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const point = svg.createSVGPoint();
  point.x = svgX;
  point.y = svgY;
  const screenPt = point.matrixTransform(ctm);
  const stageRect = stage.getBoundingClientRect();
  return { x: screenPt.x - stageRect.left, y: screenPt.y - stageRect.top };
}

/**
 * Builds shared SVG <defs> gradients for ocean wash and luminous markers.
 */
function buildSvgDefs() {
  const defs = svgEl('defs');

  const pinGrad = svgEl('radialGradient', { id: 'talks-pin-grad', cx: '35%', cy: '30%', r: '70%' });
  pinGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#60a5fa' }));
  pinGrad.appendChild(svgEl('stop', { offset: '55%', 'stop-color': '#2563eb' }));
  pinGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#1d4ed8' }));
  defs.appendChild(pinGrad);

  const activeGrad = svgEl('radialGradient', { id: 'talks-pin-active', cx: '35%', cy: '30%', r: '70%' });
  activeGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#fb923c' }));
  activeGrad.appendChild(svgEl('stop', { offset: '65%', 'stop-color': '#ea580c' }));
  activeGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#c2410c' }));
  defs.appendChild(activeGrad);

  return defs;
}

/**
 * Creates the static world map layers (graticule, equator, countries) and dynamic pin layer.
 * @param {SVGSVGElement} svg Target SVG element.
 * @param {HTMLElement} stage Wrapping stage container for tooltip anchoring.
 * @param {object} worldData Parsed world-110m.json payload.
 * @param {{ onHover: Function, onLeave: Function, onSelect: Function }} handlers Interaction callbacks.
 */
export function createMapRenderer(svg, stage, worldData, handlers) {
  const countryNodes = new Map();
  let pinRecords = [];
  let selectedId = null;
  let currentZoom = 1;

  svg.replaceChildren();
  svg.appendChild(buildSvgDefs());

  const graticuleLayer = svgEl('g', { class: 'talks-map-graticule', 'aria-hidden': 'true' });
  graticuleLayer.appendChild(svgEl('path', { d: worldData.graticule, class: 'talks-map-grid' }));
  graticuleLayer.appendChild(svgEl('path', { d: worldData.equator, class: 'talks-map-equator' }));
  svg.appendChild(graticuleLayer);

  const countriesLayer = svgEl('g', { class: 'talks-map-countries', 'aria-hidden': 'true' });
  for (const country of worldData.countries) {
    const path = svgEl('path', { d: country.d, class: 'talks-map-country', 'data-iso': country.id });
    countriesLayer.appendChild(path);
    countryNodes.set(country.id, path);
  }
  svg.appendChild(countriesLayer);

  const pinsLayer = svgEl('g', { class: 'talks-map-pins' });
  svg.appendChild(pinsLayer);

  function buildPinNode(location) {
    const [x, y] = projectLonLat(location.lon, location.lat, worldData.meta);
    const r = basePinRadius(location.talks.length);
    const count = location.talks.length;
    const talkWord = count === 1 ? 'talk' : 'talks';

    const group = svgEl('g', {
      class: `talks-map-pin ${location.isOnlineOnly ? 'is-online' : 'is-in-person'}`,
      transform: `translate(${x.toFixed(2)}, ${y.toFixed(2)})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${location.city}, ${location.country} — ${count} ${talkWord}`,
      'aria-pressed': String(location.id === selectedId),
    });

    const hit = svgEl('circle', { class: 'talks-map-pin-hit', r: Math.max(HIT_TARGET_MIN_RADIUS, r * 1.8) });
    const halo = svgEl('circle', { class: 'talks-map-pin-halo', r: (r * HALO_SCALE).toFixed(2) });
    const core = svgEl('circle', { class: 'talks-map-pin-core', r: r.toFixed(2) });

    group.append(hit, halo, core);
    wirePinEvents(group, location, x, y);
    return { id: location.id, group, hit, halo, core, baseR: r, x, y };
  }

  function wirePinEvents(group, location, x, y) {
    const emitHover = () => handlers.onHover(location, svgPointToStagePx(svg, stage, x, y));

    group.addEventListener('pointerenter', emitHover);
    group.addEventListener('focus', emitHover);
    group.addEventListener('pointerleave', () => handlers.onLeave(location));
    group.addEventListener('blur', () => handlers.onLeave(location));
    group.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onSelect(location);
    });
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handlers.onSelect(location);
      } else if (event.key === 'Escape') {
        handlers.onLeave(location);
      }
    });
  }

  function rescalePins(zoom) {
    currentZoom = zoom;
    const inv = 1 / Math.pow(Math.max(1, zoom), 0.62);
    for (const rec of pinRecords) {
      const r = rec.baseR * inv;
      rec.core.setAttribute('r', r.toFixed(2));
      rec.halo.setAttribute('r', (r * HALO_SCALE).toFixed(2));
      rec.hit.setAttribute('r', Math.max(HIT_TARGET_MIN_RADIUS * inv, r * 1.85).toFixed(2));
      rec.core.style.strokeWidth = `${(1.45 * inv).toFixed(2)}px`;
    }
  }

  function updateData(aggregated) {
    for (const [iso, path] of countryNodes) {
      path.classList.toggle('is-visited', aggregated.visitedInPersonIso.has(iso));
      path.classList.toggle('is-visited-online', aggregated.visitedOnlineOnlyIso.has(iso));
    }

    pinsLayer.replaceChildren();
    pinRecords = aggregated.locations.map((loc) => {
      const record = buildPinNode(loc);
      if (loc.id === selectedId) record.group.classList.add('is-selected');
      pinsLayer.appendChild(record.group);
      return record;
    });
    rescalePins(currentZoom);
  }

  function setSelected(locationId) {
    selectedId = locationId;
    for (const rec of pinRecords) {
      const isMatch = rec.id === selectedId;
      rec.group.classList.toggle('is-selected', isMatch);
      rec.group.setAttribute('aria-pressed', String(isMatch));
      if (isMatch) pinsLayer.appendChild(rec.group);
    }
  }

  return { updateData, setSelected, rescalePins };
}
