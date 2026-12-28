/**
 * Result & Solution Review — Filter Detailed Review by Correct / Incorrect / Skipped
 */
(function () {
  'use strict';

  const filterBar = document.getElementById('res-review-filters');
  if (!filterBar) return;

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

    document.querySelectorAll('[data-review-card]').forEach((card) => {
      const state = card.getAttribute('data-review-card');
      card.classList.toggle('hidden', mode !== 'all' && state !== mode);
    });
  });
})();
