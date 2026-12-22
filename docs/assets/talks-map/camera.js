/**
 * Smooth SVG viewBox camera controller supporting regional presets,
 * incremental zoom, clamped pointer-drag panning, and reduced-motion snapping.
 */

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const ZOOM_STEP = 1.6;
const ANIMATION_MS = 380;

/**
 * Clamps a viewBox [x, y, w, h] so the camera stays within the world canvas.
 * @param {number[]} box Raw viewBox tuple.
 * @param {{ width: number, height: number }} bounds World canvas dimensions.
 * @returns {[number, number, number, number]} Clamped viewBox.
 */
function clampViewBox([x, y, w, h], bounds) {
  const clampedW = Math.min(bounds.width, Math.max(bounds.width / MAX_ZOOM, w));
  const clampedH = (clampedW * bounds.height) / bounds.width;
  const maxX = Math.max(0, bounds.width - clampedW);
  const maxY = Math.max(0, bounds.height - clampedH);
  return [
    Math.min(maxX, Math.max(0, x)),
    Math.min(maxY, Math.max(0, y)),
    clampedW,
    clampedH,
  ];
}

/**
 * Fits an arbitrary target rectangle into the SVG's native aspect ratio.
 * @param {readonly number[]} target Target [x, y, w, h].
 * @param {{ width: number, height: number }} bounds World canvas dimensions.
 * @returns {[number, number, number, number]} Aspect-matched clamped viewBox.
 */
function fitAspect(target, bounds) {
  const [tx, ty, tw, th] = target;
  const ratio = bounds.width / bounds.height;
  let w = tw;
  let h = th;

  if (w / h > ratio) h = w / ratio;
  else w = h * ratio;

  const cx = tx + tw / 2;
  const cy = ty + th / 2;
  return clampViewBox([cx - w / 2, cy - h / 2, w, h], bounds);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Creates a camera controller bound to an SVG element.
 * @param {SVGSVGElement} svg Target map SVG element.
 * @param {{ width: number, height: number }} bounds World viewBox bounds.
 * @param {(zoom: number) => void} onCameraChange Callback invoked when viewBox changes.
 */
export function createMapCamera(svg, bounds, onCameraChange) {
  let current = [0, 0, bounds.width, bounds.height];
  let animFrame = 0;

  function applyBox(box) {
    current = clampViewBox(box, bounds);
    svg.setAttribute('viewBox', current.map((n) => n.toFixed(2)).join(' '));
    const zoom = bounds.width / current[2];
    svg.classList.toggle('is-zoomed', zoom > 1.05);
    onCameraChange(zoom);
  }

  function animateTo(targetBox) {
    if (animFrame) cancelAnimationFrame(animFrame);
    const dest = fitAspect(targetBox, bounds);

    if (prefersReducedMotion()) {
      applyBox(dest);
      return;
    }

    const start = current.slice();
    const startTime = performance.now();

    function step(now) {
      const progress = Math.min(1, (now - startTime) / ANIMATION_MS);
      const eased = easeOutCubic(progress);
      applyBox(start.map((from, i) => from + (dest[i] - from) * eased));
      if (progress < 1) animFrame = requestAnimationFrame(step);
      else animFrame = 0;
    }
    animFrame = requestAnimationFrame(step);
  }

  function zoomBy(factor, anchorSvg) {
    const currentZoom = bounds.width / current[2];
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, currentZoom * factor));
    const nextW = bounds.width / nextZoom;
    const nextH = bounds.height / nextZoom;
    const ax = anchorSvg ? anchorSvg[0] : current[0] + current[2] / 2;
    const ay = anchorSvg ? anchorSvg[1] : current[1] + current[3] / 2;
    const relX = (ax - current[0]) / current[2];
    const relY = (ay - current[1]) / current[3];
    animateTo([ax - relX * nextW, ay - relY * nextH, nextW, nextH]);
  }

  attachDragPan(svg, () => current, (next) => {
    if (animFrame) cancelAnimationFrame(animFrame);
    applyBox(next);
  });

  applyBox(current);

  return {
    focusRect: (rect) => animateTo(rect),
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    reset: () => animateTo([0, 0, bounds.width, bounds.height]),
    getZoom: () => bounds.width / current[2],
  };
}

/**
 * Enables click-and-drag panning on the SVG when zoomed in.
 */
function attachDragPan(svg, getBox, setBox) {
  let drag = null;

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('.talks-map-pin')) return;
    const box = getBox();
    if (box[2] >= 955) return;

    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startBox: box.slice(),
    };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-panning');
  });

  svg.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dx = ((event.clientX - drag.startX) / rect.width) * drag.startBox[2];
    const dy = ((event.clientY - drag.startY) / rect.height) * drag.startBox[3];
    setBox([drag.startBox[0] - dx, drag.startBox[1] - dy, drag.startBox[2], drag.startBox[3]]);
  });

  function stopDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = null;
    svg.classList.remove('is-panning');
  }

  svg.addEventListener('pointerup', stopDrag);
  svg.addEventListener('pointercancel', stopDrag);
}
