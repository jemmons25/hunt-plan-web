// Chart tooltips and the grow-in, for any [data-tip] mark drawn by charts.js (also ones added later by the Pro
// panels). The tooltip only repeats text that is already in the page, so it is hidden from screen readers.
const tip = document.createElement('div');
tip.className = 'ch-tip';
tip.setAttribute('aria-hidden', 'true');
tip.hidden = true;
document.body.append(tip);

let on = null;
function show(el, x, y) {
  if (on !== el) {
    if (on) on.classList.remove('is-tip');
    on = el;
    el.classList.add('is-tip');
    tip.textContent = el.dataset.tip;
  }
  tip.hidden = false;
  const w = tip.offsetWidth;
  tip.style.left = `${Math.max(8, Math.min(x - w / 2, document.documentElement.clientWidth - w - 8))}px`;
  tip.style.top = `${y - tip.offsetHeight - 14 < 4 ? y + 20 : y - tip.offsetHeight - 14}px`;
}
function hide() {
  if (on) on.classList.remove('is-tip');
  on = null;
  tip.hidden = true;
}
const mark = (e) => (e.target instanceof Element ? e.target.closest('.chart [data-tip]') : null);
const follow = (e) => {
  const el = mark(e);
  if (el) show(el, e.clientX, e.clientY);
  else hide();
};
document.addEventListener('pointermove', (e) => e.pointerType !== 'touch' && follow(e));
document.addEventListener('pointerdown', follow);
document.addEventListener('scroll', hide, { passive: true, capture: true });
document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
document.addEventListener('focusin', (e) => {
  const el = mark(e);
  if (!el || !e.target.matches(':focus-visible')) return hide();
  const r = el.getBoundingClientRect();
  show(el, r.left + r.width / 2, r.top);
});

// Months already gone by in the deadline columns go grey (the page may be older than today).
const now = new Date();
const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
for (const li of document.querySelectorAll('.ch-cols li[data-month]')) li.classList.toggle('is-past', li.dataset.month < month);

// Bars grow in once when a chart comes into view; charts already on screen and reduced motion are left alone.
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const io = new IntersectionObserver((list) => {
    for (const x of list) {
      if (!x.isIntersecting) continue;
      x.target.classList.remove('is-wait');
      io.unobserve(x.target);
    }
  }, { threshold: 0.15 });
  for (const el of document.querySelectorAll('.chart')) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.classList.add('is-wait');
    io.observe(el);
  }
}
