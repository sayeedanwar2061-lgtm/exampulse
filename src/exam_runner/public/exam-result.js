/**
 * Result & Solution Review — Filter Detailed Review by Correct / Incorrect / Skipped
 */
(function () {
  'use strict';

  const filterBar = document.getElementById('res-review-filters');
  if (!filterBar) return;
  const countEl = document.getElementById('res-review-count');

  filterBar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rf]');
    if (!btn) return;
    const mode = btn.getAttribute('data-rf');

    filterBar.querySelectorAll('.rf-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('bg-slate-900', active);
      b.classList.toggle('text-white', active);
      b.classList.toggle('font-semibold', active);
      b.classList.toggle('text-slate-600', !active);
      b.classList.toggle('font-medium', !active);
    });

    let visible = 0;
    document.querySelectorAll('[data-review-card]').forEach((card) => {
      const state = card.getAttribute('data-review-card');
      const show = mode === 'all' || state === mode;
      card.classList.toggle('hidden', !show);
      if (show) visible += 1;
    });

    if (countEl) {
      countEl.textContent = `Showing ${visible} ${visible === 1 ? 'item' : 'items'}`;
    }
  });
})();
