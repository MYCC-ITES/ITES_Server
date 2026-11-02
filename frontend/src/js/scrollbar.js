/**
 * 页面级自绘滚动条。
 *
 * 原生滚动条始终绘制在页面内容之上，无法被 sticky 页头遮挡；这里隐藏
 * 原生滚动条，用固定定位的 DOM 层复刻孟菲斯外观，并让页头保持更高
 * 的层叠顺序。滚动、键盘与触控行为仍由浏览器原生滚动完成。
 */

const root = document.documentElement;
const header = document.querySelector('[data-site-header]');

const bar = document.createElement('div');
bar.className = 'memphis-scrollbar';
bar.setAttribute('aria-hidden', 'true');
bar.innerHTML = '<div class="memphis-scrollbar-thumb"></div>';
root.appendChild(bar);

const thumb = bar.firstElementChild;

const MIN_THUMB = 48;
let dragging = false;
let dragStartY = 0;
let dragStartScroll = 0;
let thumbHeight = 0;
let thumbTop = 0;
let frame = 0;

function headerHeight() {
  return header ? Math.round(header.getBoundingClientRect().height) : 0;
}

function trackHeight() {
  return Math.max(0, root.clientHeight - headerHeight());
}

function update() {
  frame = 0;
  const viewport = root.clientHeight;
  const total = root.scrollHeight;
  const track = trackHeight();

  if (total <= viewport + 1 || track <= 0) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  bar.style.top = `${headerHeight()}px`;

  thumbHeight = Math.min(track, Math.max(MIN_THUMB, Math.round(track * (viewport / total))));
  const maxScroll = total - viewport;
  const maxThumbTop = track - thumbHeight;
  thumbTop = maxScroll > 0 ? (root.scrollTop / maxScroll) * maxThumbTop : 0;

  thumb.style.height = `${thumbHeight}px`;
  thumb.style.transform = `translateY(${thumbTop}px)`;
}

function schedule() {
  if (!frame) {
    frame = requestAnimationFrame(update);
  }
}

function endDrag(event) {
  if (!dragging) {
    return;
  }
  dragging = false;
  bar.classList.remove('is-dragging');
  if (event && thumb.hasPointerCapture?.(event.pointerId)) {
    thumb.releasePointerCapture(event.pointerId);
  }
}

thumb.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) {
    return;
  }
  dragging = true;
  bar.classList.add('is-dragging');
  dragStartY = event.clientY;
  dragStartScroll = root.scrollTop;
  try {
    thumb.setPointerCapture(event.pointerId);
  } catch {
    // 合成事件或已失效的 pointerId 无法捕获，不影响正常拖拽路径。
  }
  event.preventDefault();
});

thumb.addEventListener('pointermove', (event) => {
  if (!dragging) {
    return;
  }
  const maxThumbTop = Math.max(1, trackHeight() - thumbHeight);
  const maxScroll = Math.max(0, root.scrollHeight - root.clientHeight);
  const delta = ((event.clientY - dragStartY) / maxThumbTop) * maxScroll;
  root.scrollTop = dragStartScroll + delta;
});

thumb.addEventListener('pointerup', endDrag);
thumb.addEventListener('pointercancel', endDrag);

bar.addEventListener('pointerdown', (event) => {
  if (event.target !== bar || event.button !== 0) {
    return;
  }
  const rect = bar.getBoundingClientRect();
  const clickY = event.clientY - rect.top;
  const forward = clickY > thumbTop + thumbHeight / 2;
  root.scrollBy({ top: (forward ? 1 : -1) * root.clientHeight * 0.9 });
});

window.addEventListener('scroll', schedule, { passive: true });
window.addEventListener('resize', schedule);

if ('ResizeObserver' in window) {
  new ResizeObserver(schedule).observe(document.body);
}

update();
