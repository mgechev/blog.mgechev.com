/**
 * Progressive enhancements for the My Story timeline:
 * alternating side assignment and native <dialog> lightbox preview for milestone photos.
 */

function assignAlternatingSides(events) {
  events.forEach((eventEl, index) => {
    eventEl.classList.remove('left', 'right');
    eventEl.classList.add(index % 2 === 0 ? 'right' : 'left');
  });
}

function wirePhotoLightbox(events) {
  const dialog = document.getElementById('story-lightbox');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const imgEl = dialog.querySelector('.story-lightbox-img');
  const captionEl = dialog.querySelector('.story-lightbox-caption');
  const closeBtn = dialog.querySelector('.story-lightbox-close');

  const openPhoto = (sourceImg, title) => {
    imgEl.src = sourceImg.src;
    imgEl.alt = title;
    captionEl.textContent = title;
    dialog.showModal();
  };

  for (const eventEl of events) {
    const title = eventEl.querySelector('h1')?.textContent.trim() || 'Milestone photo';
    for (const img of eventEl.querySelectorAll('img')) {
      img.alt = img.alt || title;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', `Enlarge photo: ${title}`);
      img.addEventListener('click', () => openPhoto(img, title));
      img.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openPhoto(img, title);
        }
      });
    }
  }

  closeBtn?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function initStoryTimeline() {
  const timeline = document.getElementById('timeline');
  if (!timeline) return;

  const events = Array.from(timeline.querySelectorAll('.timeline-event'));
  assignAlternatingSides(events);
  wirePhotoLightbox(events);
}

initStoryTimeline();
