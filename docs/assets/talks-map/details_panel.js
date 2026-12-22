/**
 * DOM builders for the map stats strip, floating hover tooltip,
 * legend footer, and selected-location talk details drawer.
 */

const TOOLTIP_MARGIN_PX = 10;
const TOOLTIP_OFFSET_Y_PX = 14;

/**
 * Helper to create an HTML element with class name and optional text content.
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function pluralize(count, singular, plural) {
  return count === 1 ? singular : plural;
}

const MODE_TALK_LABEL = Object.freeze({
  all: 'talks',
  'in-person': 'in-person talks',
  online: 'online talks',
});

/**
 * Updates the header statistics summary based on the active filter mode.
 * @param {HTMLElement} container Target stats container.
 * @param {{ cityCount: number, countryCount: number, talkCount: number, globalOnlineCount: number }} stats
 * @param {'all' | 'in-person' | 'online'} mode Active filter mode.
 */
export function renderStats(container, stats, mode) {
  container.replaceChildren();
  const talkLabel = MODE_TALK_LABEL[mode] || MODE_TALK_LABEL.all;
  const totalTalks = mode === 'in-person' ? stats.talkCount : stats.talkCount + stats.globalOnlineCount;
  const items = [
    [stats.cityCount, pluralize(stats.cityCount, 'city', 'cities')],
    [stats.countryCount, pluralize(stats.countryCount, 'country', 'countries')],
    [totalTalks, talkLabel],
  ];

  items.forEach(([value, label], index) => {
    if (index > 0) container.appendChild(el('span', 'talks-map-stat-sep', '·'));
    const stat = el('span', 'talks-map-stat');
    stat.appendChild(el('strong', null, value));
    stat.appendChild(document.createTextNode(` ${label}`));
    container.appendChild(stat);
  });
}

/**
 * Shows and clamps the floating tooltip relative to a marker inside the stage container.
 * @param {HTMLElement} tooltip Tooltip container element.
 * @param {HTMLElement} stage Map stage wrapper element.
 * @param {object} location Aggregated location record.
 * @param {{ x: number, y: number }} anchorPx Pin center relative to stage.
 */
export function showTooltip(tooltip, stage, location, anchorPx) {
  tooltip.replaceChildren();

  const header = el('div', 'talks-map-tooltip-head');
  header.appendChild(el('span', 'talks-map-tooltip-flag', location.flag));
  header.appendChild(el('strong', 'talks-map-tooltip-city', `${location.city}, ${location.country}`));
  tooltip.appendChild(header);

  const count = location.talks.length;
  const metaText = location.isOnlineOnly
    ? `${count} online ${pluralize(count, 'talk', 'talks')}`
    : `${count} ${pluralize(count, 'talk', 'talks')}`;
  const latest = location.talks[0];
  const sub = el('div', 'talks-map-tooltip-sub', `${metaText} · ${latest.event}`);
  tooltip.appendChild(sub);

  tooltip.appendChild(el('div', 'talks-map-tooltip-hint', 'Click to view talks'));
  tooltip.hidden = false;

  const stageRect = stage.getBoundingClientRect();
  const tipRect = tooltip.getBoundingClientRect();
  const halfW = tipRect.width / 2;

  let left = anchorPx.x - halfW;
  left = Math.max(TOOLTIP_MARGIN_PX, Math.min(stageRect.width - tipRect.width - TOOLTIP_MARGIN_PX, left));

  let top = anchorPx.y - tipRect.height - TOOLTIP_OFFSET_Y_PX;
  if (top < TOOLTIP_MARGIN_PX) top = anchorPx.y + TOOLTIP_OFFSET_Y_PX;

  tooltip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
}

/**
 * Hides the floating tooltip.
 * @param {HTMLElement} tooltip Tooltip element.
 */
export function hideTooltip(tooltip) {
  tooltip.hidden = true;
}

/**
 * Creates external resource links (video, slides, website) for a talk item.
 */
function buildTalkLinks(talk) {
  const entries = [
    [talk.video, 'Video'],
    [talk.slides, 'Slides'],
    [talk.eventLink, 'Website'],
  ].filter(([href]) => Boolean(href));

  if (entries.length === 0) return null;

  const row = el('div', 'talks-map-drawer-links');
  for (const [href, label] of entries) {
    const link = el('a', 'talks-map-drawer-link', label);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    row.appendChild(link);
  }
  return row;
}

/**
 * Renders the details panel listing every talk at the selected city, or hides it when null.
 * @param {HTMLElement} panel Details panel container.
 * @param {object | null} location Selected location or null to close.
 * @param {() => void} onClose Handler invoked when user closes the panel.
 */
export function renderDetailsPanel(panel, location, onClose) {
  if (!location) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }

  panel.replaceChildren();

  const header = el('div', 'talks-map-drawer-head');
  const titleGroup = el('div', 'talks-map-drawer-title');
  titleGroup.appendChild(el('span', 'talks-map-drawer-flag', location.flag));
  titleGroup.appendChild(el('h3', null, `${location.city}, ${location.country}`));
  const count = location.talks.length;
  titleGroup.appendChild(
    el('span', 'talks-map-drawer-count', `${count} ${pluralize(count, 'talk', 'talks')}`),
  );
  header.appendChild(titleGroup);

  const closeBtn = el('button', 'talks-map-drawer-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close location talks');
  closeBtn.addEventListener('click', onClose);
  header.appendChild(closeBtn);
  panel.appendChild(header);

  const list = el('ul', 'talks-map-drawer-list');
  list.setAttribute('role', 'list');

  for (const talk of location.talks) {
    const item = el('li', 'talks-map-drawer-item');
    const info = el('div', 'talks-map-drawer-info');
    const heading = el('div', 'talks-map-drawer-talk-title', talk.title);
    if (talk.isOnline) heading.appendChild(el('span', 'talks-map-badge-online', 'online'));
    info.appendChild(heading);

    const meta = el('div', 'talks-map-drawer-meta', `${talk.event} · ${talk.date}`);
    info.appendChild(meta);
    item.appendChild(info);

    const links = buildTalkLinks(talk);
    if (links) item.appendChild(links);
    list.appendChild(item);
  }

  panel.appendChild(list);
  panel.hidden = false;
}
