import { api } from '../api.js';
import { escapeHtml, getQuery } from '../ui.js';

const wall = document.querySelector('[data-easter-photos]');
const shuffleButton = document.querySelector('[data-easter-shuffle]');
const dialog = document.querySelector('[data-easter-dialog]');
const dialogImage = dialog?.querySelector('[data-easter-dialog-image]');
const dialogCaption = dialog?.querySelector('[data-easter-dialog-caption]');
const dialogCount = dialog?.querySelector('[data-easter-dialog-count]');
const closeButton = dialog?.querySelector('[data-easter-close]');
const previousButton = dialog?.querySelector('[data-easter-prev]');
const nextButton = dialog?.querySelector('[data-easter-next]');
const previewToken = getQuery('preview');

let photos = [];
let order = [];
let activePosition = 0;

function updateText(selector, value) {
  if (typeof value !== 'string') {
    return;
  }
  document.querySelectorAll(selector).forEach((node) => {
    node.textContent = value;
  });
}

function normalizePhotos(items) {
  return (Array.isArray(items) ? items : [])
    .map((item, index) => {
      const url = String(item?.url || item?.src || '').trim();
      if (!url.startsWith('/media/') && !url.startsWith('/uploads/')) {
        return null;
      }
      return {
        url,
        srcset: String(item?.srcset || '').trim(),
        width: Number(item?.width) || 0,
        height: Number(item?.height) || 0,
        alt: String(item?.alt || item?.caption || `彩蛋照片 ${index + 1}`).trim(),
        caption: String(item?.caption || `第 ${index + 1} 号记忆`).trim(),
        note: String(item?.note || '').trim(),
      };
    })
    .filter(Boolean);
}

function applyPageData(data) {
  updateText('[data-easter-eyebrow]', data.eyebrow);
  updateText('[data-easter-title]', data.title);
  updateText('[data-easter-highlight]', data.title_highlight);
  updateText('[data-easter-lead]', data.lead);
  updateText('[data-easter-primary-label]', data.hero_primary_label);
  updateText('[data-easter-shuffle-label]', data.shuffle_label);
  updateText('[data-easter-stamp-top]', data.stamp_top);
  updateText('[data-easter-stamp-number]', data.stamp_number);
  updateText('[data-easter-stamp-bottom]', data.stamp_bottom);
  updateText('[data-easter-wall-eyebrow]', data.wall_eyebrow);
  updateText('[data-easter-wall-title]', data.wall_title);
  updateText('[data-easter-wall-note]', data.wall_note);
  updateText('[data-easter-outro-eyebrow]', data.outro_eyebrow);
  updateText('[data-easter-outro-title]', data.outro_title);
  updateText('[data-easter-outro-note]', data.outro_note);
  updateText('[data-easter-outro-button]', data.outro_button);
  photos = normalizePhotos(data.photos);
  order = photos.map((_, index) => index);
  renderWall();
}

function renderWall() {
  if (!wall) {
    return;
  }
  if (shuffleButton) {
    shuffleButton.disabled = photos.length < 2;
  }
  if (!photos.length) {
    wall.innerHTML = '<p class="easter-photo-empty">照片还在冲洗中，稍后再来看看吧。</p>';
    return;
  }
  wall.innerHTML = order
    .map((photoIndex, cardIndex) => {
      const photo = photos[photoIndex];
      const dimensions =
        photo.width > 0 && photo.height > 0
          ? ` width="${photo.width}" height="${photo.height}"`
          : '';
      const srcset = photo.srcset
        ? ` srcset="${escapeHtml(photo.srcset)}" sizes="(max-width: 640px) 100vw, (max-width: 1200px) 50vw, 33vw"`
        : '';
      return `
        <figure class="easter-photo-card">
          <button
            class="easter-photo-open"
            type="button"
            data-easter-open="${photoIndex}"
            aria-label="查看大图：${escapeHtml(photo.caption)}"
          >
            <img
              src="${escapeHtml(photo.url)}"
              ${srcset}
              alt="${escapeHtml(photo.alt)}"
              ${dimensions}
              loading="lazy"
              decoding="async"
            />
            <span class="easter-photo-zoom" aria-hidden="true">点击放大</span>
          </button>
          <figcaption>
            <span class="easter-photo-number">NO. ${String(cardIndex + 1).padStart(2, '0')}</span>
            <h3>${escapeHtml(photo.caption)}</h3>
            ${photo.note ? `<p>${escapeHtml(photo.note)}</p>` : ''}
          </figcaption>
        </figure>
      `;
    })
    .join('');
}

function updateDialog() {
  if (!dialog || !photos.length) {
    return;
  }
  const photo = photos[order[activePosition]];
  if (dialogImage) {
    dialogImage.src = photo.url;
    dialogImage.alt = photo.alt;
    if (photo.srcset) {
      dialogImage.srcset = photo.srcset;
      dialogImage.sizes = '(max-width: 1180px) 94vw, 1120px';
    } else {
      dialogImage.removeAttribute('srcset');
      dialogImage.removeAttribute('sizes');
    }
  }
  if (dialogCaption) {
    dialogCaption.textContent = photo.caption;
  }
  if (dialogCount) {
    dialogCount.textContent = `${activePosition + 1} / ${photos.length}`;
  }
  const multiple = photos.length > 1;
  if (previousButton) {
    previousButton.hidden = !multiple;
  }
  if (nextButton) {
    nextButton.hidden = !multiple;
  }
}

function openPhoto(photoIndex) {
  if (!dialog || !photos.length) {
    return;
  }
  const position = order.indexOf(photoIndex);
  activePosition = position >= 0 ? position : 0;
  updateDialog();
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) {
      dialog.showModal();
    }
  } else {
    dialog.setAttribute('open', '');
  }
}

function stepPhoto(direction) {
  if (!photos.length) {
    return;
  }
  activePosition = (activePosition + direction + photos.length) % photos.length;
  updateDialog();
}

function shufflePhotos() {
  if (order.length < 2) {
    return;
  }
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  renderWall();
}

wall?.addEventListener('click', (event) => {
  if (event.target.closest('[data-easter-retry]')) {
    loadPage();
    return;
  }
  const trigger = event.target.closest('[data-easter-open]');
  if (!trigger) {
    return;
  }
  openPhoto(Number(trigger.dataset.easterOpen));
});

shuffleButton?.addEventListener('click', shufflePhotos);

closeButton?.addEventListener('click', () => {
  if (dialog?.open) {
    dialog.close();
  } else {
    dialog?.removeAttribute('open');
  }
});

previousButton?.addEventListener('click', () => stepPhoto(-1));
nextButton?.addEventListener('click', () => stepPhoto(1));

dialog?.addEventListener('click', (event) => {
  if (event.target !== dialog) {
    return;
  }
  if (dialog.open) {
    dialog.close();
  }
});

dialog?.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    stepPhoto(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    stepPhoto(1);
  }
});

async function loadPage() {
  if (wall) {
    wall.innerHTML = '<p class="easter-photo-empty">正在打开秘密照片室…</p>';
  }
  try {
    let data;
    if (previewToken) {
      const result = await api.preview(previewToken);
      data =
        result.kind === 'pages' && result.key === 'easter_egg'
          ? result.data
          : await api.easterEgg();
    } else {
      data = await api.easterEgg();
    }
    applyPageData(data);
  } catch (error) {
    if (wall) {
      wall.innerHTML = `
        <div class="easter-photo-empty">
          <p>${escapeHtml(error.message || '秘密照片室暂时打不开，请稍后再试。')}</p>
          <button class="btn btn-secondary btn-sm" type="button" data-easter-retry>
            重新打开
          </button>
        </div>
      `;
    }
    if (shuffleButton) {
      shuffleButton.disabled = true;
    }
  }
}

loadPage();
