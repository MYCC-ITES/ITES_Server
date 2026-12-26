const HERO_PAGE_KEYS = new Set(['home', 'news', 'works', 'about', 'team']);
const STORAGE_KEY = 'ites.hero.settings.v1';
const DEFAULT_SIZES = '100vw';
export const DEFAULT_HERO_MASK_WIDTH = 68;
export const DEFAULT_HERO_ZOOM = 116;

export function localImageUrl(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  return url.startsWith('/uploads/') || url.startsWith('/media/') ? url : '';
}

function normalizePosition(value, fallback) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(100, Math.max(0, Math.round(number)));
}

export function normalizeMaskWidth(value, fallback = DEFAULT_HERO_MASK_WIDTH) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(95, Math.max(25, Math.round(number)));
}

export function heroMaskStops(value) {
  const width = normalizeMaskWidth(value);
  return {
    solid: width * 0.24,
    strong: width * 0.45,
    soft: width * 0.65,
    faint: width * 0.85,
    end: width,
  };
}

export function normalizeZoom(value, fallback = DEFAULT_HERO_ZOOM) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(220, Math.max(105, Math.round(number)));
}

export function heroImageLayout({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  positionX = 50,
  positionY = 45,
  zoom = DEFAULT_HERO_ZOOM,
}) {
  if (!containerWidth || !containerHeight || !imageWidth || !imageHeight) {
    return null;
  }
  const containerAspect = containerWidth / containerHeight;
  const imageAspect = imageWidth / imageHeight;
  let baseWidthPct = 100;
  let baseHeightPct = 100;
  if (imageAspect >= containerAspect) {
    baseWidthPct = (imageAspect / containerAspect) * 100;
  } else {
    baseHeightPct = (containerAspect / imageAspect) * 100;
  }
  const scale = normalizeZoom(zoom) / 100;
  const widthPct = baseWidthPct * scale;
  const heightPct = baseHeightPct * scale;
  return {
    widthPct,
    heightPct,
    leftPct: (normalizePosition(positionX, 50) / 100) * (100 - widthPct),
    topPct: (normalizePosition(positionY, 45) / 100) * (100 - heightPct),
  };
}

function setImageLayoutState(image, media) {
  image.dataset.positionX = String(media.positionX);
  image.dataset.positionY = String(media.positionY);
  image.dataset.zoom = String(media.zoom);
  if (media.width > 0) {
    image.dataset.imageWidth = String(media.width);
  } else {
    delete image.dataset.imageWidth;
  }
  if (media.height > 0) {
    image.dataset.imageHeight = String(media.height);
  } else {
    delete image.dataset.imageHeight;
  }
}

function applyImageLayout(image) {
  if (!image?.isConnected) {
    return false;
  }
  const backdrop = image.parentElement;
  const layout = heroImageLayout({
    containerWidth: backdrop?.clientWidth || 0,
    containerHeight: backdrop?.clientHeight || 0,
    imageWidth: image.naturalWidth || Number(image.dataset.imageWidth) || 0,
    imageHeight: image.naturalHeight || Number(image.dataset.imageHeight) || 0,
    positionX: image.dataset.positionX,
    positionY: image.dataset.positionY,
    zoom: image.dataset.zoom,
  });
  if (!layout) {
    return false;
  }
  image.style.setProperty('--hero-image-width', `${layout.widthPct.toFixed(2)}%`);
  image.style.setProperty('--hero-image-height', `${layout.heightPct.toFixed(2)}%`);
  image.style.setProperty('--hero-image-left', `${layout.leftPct.toFixed(2)}%`);
  image.style.setProperty('--hero-image-top', `${layout.topPct.toFixed(2)}%`);
  return true;
}

function bindImageLayout(image) {
  if (image.dataset.heroLayoutBound === '1') {
    return;
  }
  image.dataset.heroLayoutBound = '1';
  image.addEventListener('load', () => {
    if (image.isConnected) {
      applyImageLayout(image);
    }
  });
}

function applyMaskWidth(section, maskWidth) {
  const stops = heroMaskStops(maskWidth);
  section.style.setProperty('--hero-mask-solid', `${stops.solid.toFixed(2)}%`);
  section.style.setProperty('--hero-mask-strong', `${stops.strong.toFixed(2)}%`);
  section.style.setProperty('--hero-mask-soft', `${stops.soft.toFixed(2)}%`);
  section.style.setProperty('--hero-mask-faint', `${stops.faint.toFixed(2)}%`);
  section.style.setProperty('--hero-mask-end', `${stops.end.toFixed(2)}%`);
}

function normalizeMedia(media) {
  if (typeof media === 'string') {
    const url = localImageUrl(media);
    return url
      ? {
          url,
          srcset: '',
          sizes: DEFAULT_SIZES,
          alt: '',
          positionX: 50,
          positionY: 45,
          maskWidth: DEFAULT_HERO_MASK_WIDTH,
          zoom: DEFAULT_HERO_ZOOM,
          width: 0,
          height: 0,
        }
      : null;
  }
  if (!media || typeof media !== 'object') {
    return null;
  }
  const url = localImageUrl(media.url || media.src);
  if (!url) {
    return null;
  }
  return {
    url,
    srcset: typeof media.srcset === 'string' ? media.srcset.trim() : '',
    sizes:
      typeof media.sizes === 'string' && media.sizes.trim() ? media.sizes.trim() : DEFAULT_SIZES,
    alt: typeof media.alt === 'string' ? media.alt : '',
    positionX: normalizePosition(media.position_x ?? media.positionX, 50),
    positionY: normalizePosition(media.position_y ?? media.positionY, 45),
    maskWidth: normalizeMaskWidth(media.mask_width ?? media.maskWidth),
    zoom: normalizeZoom(media.zoom ?? media.scale),
    width: Number(media.width) || 0,
    height: Number(media.height) || 0,
  };
}

function normalizeHeroConfig(media, fallback = {}) {
  const source = media && typeof media === 'object' ? media : {};
  return {
    positionX: normalizePosition(source.position_x ?? source.positionX, fallback.positionX ?? 50),
    positionY: normalizePosition(source.position_y ?? source.positionY, fallback.positionY ?? 45),
    maskWidth: normalizeMaskWidth(
      source.mask_width ?? source.maskWidth,
      fallback.maskWidth ?? DEFAULT_HERO_MASK_WIDTH,
    ),
    zoom: normalizeZoom(source.zoom ?? source.scale, fallback.zoom ?? DEFAULT_HERO_ZOOM),
  };
}

function readCache() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function cacheHeroSettings(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // 隐私模式或存储已满时忽略，当前页面仍会正常显示。
  }
}

function readInitialMedia(section) {
  const image = section.querySelector(':scope > .hero-media-backdrop .hero-media-image');
  if (!image) {
    return null;
  }
  return normalizeMedia({
    url: image.getAttribute('src') || '',
    srcset: image.getAttribute('srcset') || '',
    sizes: image.getAttribute('sizes') || '',
    alt: image.getAttribute('alt') || '',
    width: image.naturalWidth || 0,
    height: image.naturalHeight || 0,
  });
}

function bindImageError(backdrop, image, section, fallbackMedia) {
  if (image.dataset.heroErrorBound === '1') {
    return;
  }
  image.dataset.heroErrorBound = '1';
  image.addEventListener(
    'error',
    () => {
      if (!backdrop.isConnected) {
        return;
      }
      const fallback = normalizeMedia(fallbackMedia);
      if (fallback && fallback.url !== image.getAttribute('src')) {
        applyHeroMedia(section, fallback);
        return;
      }
      backdrop.remove();
      section.classList.remove('is-media-hero');
    },
    { once: true },
  );
}

export function applyHeroMedia(section, media, { fallback = null } = {}) {
  const next = normalizeMedia(media);
  if (!section || !next) {
    return false;
  }
  applyMaskWidth(section, next.maskWidth);

  const existingBackdrop = section.querySelector(':scope > .hero-media-backdrop');
  const existingImage = existingBackdrop?.querySelector('.hero-media-image');
  if (existingImage && existingImage.getAttribute('src') === next.url) {
    setImageLayoutState(existingImage, next);
    bindImageLayout(existingImage);
    applyImageLayout(existingImage);
    section.classList.add('is-media-hero');
    bindImageError(existingBackdrop, existingImage, section, fallback);
    return true;
  }

  existingBackdrop?.remove();
  const backdrop = document.createElement('div');
  backdrop.className = 'hero-media-backdrop';
  if (!next.alt) {
    backdrop.setAttribute('aria-hidden', 'true');
  }

  const image = document.createElement('img');
  image.className = 'hero-media-image';
  image.alt = next.alt;
  image.decoding = 'async';
  setImageLayoutState(image, next);
  bindImageLayout(image);
  image.setAttribute('fetchpriority', 'high');
  if (next.srcset) {
    image.srcset = next.srcset;
    image.sizes = next.sizes;
  }
  image.src = next.url;
  bindImageError(backdrop, image, section, fallback);

  backdrop.append(image);
  section.append(backdrop);
  applyImageLayout(image);
  section.classList.add('is-media-hero');
  return true;
}

function applySelectedHero(section, defaults, selected) {
  const media = normalizeMedia(selected);
  if (media) {
    applyHeroMedia(section, media, { fallback: defaults });
  } else if (defaults) {
    const config = normalizeHeroConfig(selected, defaults);
    applyHeroMedia(section, { ...defaults, ...config });
  }
}

export async function initPageHeroSettings() {
  const pageKey = document.body?.dataset.page || '';
  if (!HERO_PAGE_KEYS.has(pageKey)) {
    return;
  }
  const section = document.querySelector('.hero, .page-hero');
  if (!section) {
    return;
  }
  const defaults = readInitialMedia(section);
  const cached = readCache();
  if (cached && Object.hasOwn(cached, pageKey)) {
    applySelectedHero(section, defaults, cached[pageKey]);
  }
  const refreshHeroLayout = () => {
    const image = section.querySelector(':scope > .hero-media-backdrop .hero-media-image');
    if (image) {
      applyImageLayout(image);
    }
  };
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(refreshHeroLayout);
    observer.observe(section);
  } else {
    window.addEventListener('resize', refreshHeroLayout, { passive: true });
  }

  try {
    const response = await fetch('/api/heroes', {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const payload = await response.json();
    if (!response.ok || !payload?.ok || !payload.data) {
      return;
    }
    cacheHeroSettings(payload.data);
    applySelectedHero(section, defaults, payload.data[pageKey]);
  } catch {
    // 保留首屏默认图或本地缓存，不因设置接口失败而闪烁。
  }
}
