/**
 * Entry point for the interactive Speaking World Map widget.
 * Coordinates data loading, filter switching, regional camera presets, and pin selection.
 */

import { MAP_REGIONS } from './projection.js';
import { aggregateLocations } from './talk_locations.js';
import { createMapCamera } from './camera.js';
import { createMapRenderer } from './map_renderer.js';
import { renderStats, showTooltip, hideTooltip, renderDetailsPanel } from './details_panel.js';

const WORLD_DATA_URL = '/assets/talks-map/world-110m.json';

function parseEmbeddedTalks() {
  const script = document.getElementById('talks-map-data');
  if (!script) return [];
  try {
    const parsed = JSON.parse(script.textContent || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Failed to parse talks JSON for world map:', error);
    return [];
  }
}

function wireRegionControls(container, camera) {
  const buttons = [];
  for (const region of MAP_REGIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'talks-map-region-btn';
    btn.textContent = region.label;
    btn.dataset.region = region.id;
    btn.setAttribute('aria-pressed', String(region.id === 'world'));

    btn.addEventListener('click', () => {
      camera.focusRect(region.viewBox);
      setActiveRegion(region.id);
    });
    container.appendChild(btn);
    buttons.push(btn);
  }

  function setActiveRegion(activeId) {
    for (const btn of buttons) {
      const isCurrent = btn.dataset.region === activeId;
      btn.setAttribute('aria-pressed', String(isCurrent));
      btn.classList.toggle('is-active', isCurrent);
    }
  }

  setActiveRegion('world');
  return { setActiveRegion };
}

function wireZoomControls(root, camera, onReset) {
  const zoomInBtn = root.querySelector('[data-map-action="zoom-in"]');
  const zoomOutBtn = root.querySelector('[data-map-action="zoom-out"]');
  const resetBtn = root.querySelector('[data-map-action="reset"]');

  if (zoomInBtn) zoomInBtn.addEventListener('click', () => camera.zoomIn());
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => camera.zoomOut());
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      camera.reset();
      onReset();
    });
  }
}

/**
 * Mounts the speaking world map into its container element.
 * @param {HTMLElement} root The `.talks-map-card` root element.
 */
async function initTalksMap(root) {
  const talks = parseEmbeddedTalks();
  if (talks.length === 0) return;

  const response = await fetch(WORLD_DATA_URL);
  if (!response.ok) throw new Error(`Failed to load map geometry (${response.status})`);
  const worldData = await response.json();

  const svg = root.querySelector('.talks-map-svg');
  const stage = root.querySelector('.talks-map-stage');
  const statsEl = root.querySelector('.talks-map-stats');
  const tooltipEl = root.querySelector('.talks-map-tooltip');
  const drawerEl = root.querySelector('.talks-map-drawer');
  const legendInPersonEl = root.querySelector('.talks-map-legend-in-person');
  const legendOnlineEl = root.querySelector('.talks-map-legend-online');
  const regionsEl = root.querySelector('.talks-map-regions');
  const modeButtons = Array.from(root.querySelectorAll('[data-map-mode]'));

  let activeMode = 'all';
  let selectedLocationId = null;
  let currentData = aggregateLocations(talks, activeMode);

  const renderer = createMapRenderer(svg, stage, worldData, {
    onHover: (location, anchorPx) => showTooltip(tooltipEl, stage, location, anchorPx),
    onLeave: () => hideTooltip(tooltipEl),
    onSelect: (location) => toggleSelection(location),
  });

  const camera = createMapCamera(svg, worldData.meta, (zoom) => {
    renderer.rescalePins(zoom);
    hideTooltip(tooltipEl);
  });

  const regionControls = wireRegionControls(regionsEl, camera);
  wireZoomControls(root, camera, () => regionControls.setActiveRegion('world'));

  function toggleSelection(location) {
    const isSame = selectedLocationId === location.id;
    selectedLocationId = isSame ? null : location.id;
    renderer.setSelected(selectedLocationId);
    renderDetailsPanel(drawerEl, isSame ? null : location, clearSelection);
  }

  function clearSelection() {
    selectedLocationId = null;
    renderer.setSelected(null);
    renderDetailsPanel(drawerEl, null, clearSelection);
  }

  function applyMode(nextMode) {
    activeMode = nextMode;
    currentData = aggregateLocations(talks, activeMode);
    renderer.updateData(currentData);
    renderStats(statsEl, currentData.stats, activeMode);

    if (legendInPersonEl) legendInPersonEl.hidden = activeMode === 'online';
    if (legendOnlineEl) legendOnlineEl.hidden = activeMode === 'in-person';

    for (const btn of modeButtons) {
      const isCurrent = btn.dataset.mapMode === activeMode;
      btn.setAttribute('aria-pressed', String(isCurrent));
      btn.classList.toggle('is-active', isCurrent);
    }

    if (selectedLocationId) {
      const refreshed = currentData.locations.find((loc) => loc.id === selectedLocationId);
      if (refreshed) renderDetailsPanel(drawerEl, refreshed, clearSelection);
      else clearSelection();
    }
  }

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => applyMode(btn.dataset.mapMode));
  }

  svg.addEventListener('click', () => clearSelection());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hideTooltip(tooltipEl);
      if (selectedLocationId) clearSelection();
    }
  });

  applyMode('all');
  root.classList.add('is-ready');
}

const mapRoot = document.getElementById('talks-world-map');
if (mapRoot) {
  initTalksMap(mapRoot).catch((error) => {
    console.error('Speaking world map failed to initialize:', error);
  });
}
