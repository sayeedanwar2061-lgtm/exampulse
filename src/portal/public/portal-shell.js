/**
 * Portal Shell interactions: Mobile account slide-up sheet & hash-aware nav highlight.
 */
(function () {
  'use strict';

  function initMobileSheet() {
    const sheet = document.getElementById('mobile-account-sheet');
    if (!sheet) return;

    const openers = document.querySelectorAll('[data-mobile-sheet-open]');
    const closers = sheet.querySelectorAll('[data-mobile-sheet-close]');

    const open = () => {
      sheet.classList.remove('hidden');
      document.body.classList.add('overflow-hidden');
      openers.forEach((btn) => btn.setAttribute('aria-expanded', 'true'));
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
      }
    };

    const close = () => {
      sheet.classList.add('hidden');
      document.body.classList.remove('overflow-hidden');
      openers.forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
    };

    openers.forEach((btn) => btn.addEventListener('click', open));
    closers.forEach((el) => el.addEventListener('click', close));
    sheet.querySelectorAll('a').forEach((link) => link.addEventListener('click', close));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !sheet.classList.contains('hidden')) {
        close();
      }
    });
  }

  function initHashNavHighlight() {
    const path = window.location.pathname;
    if (path !== '/dashboard') return;

    const sideLinks = Array.from(document.querySelectorAll('[data-side-nav]'));
    const bottomLinks = Array.from(document.querySelectorAll('[data-bottom-nav]'));

    const applyActive = () => {
      const hash = window.location.hash;
      const activeKey = hash === '#profile' ? 'profile' : hash === '#modules' ? 'modules' : 'dashboard';

      sideLinks.forEach((link) => {
        const key = link.dataset.sideNav;
        if (key === 'security') return;
        const isActive = key === activeKey;
        link.className = isActive
          ? 'group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all bg-slate-900 text-white shadow-xs'
          : 'group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all text-slate-600 hover:bg-slate-100 hover:text-slate-900';
        const icon = link.querySelector('svg, i');
        if (icon) {
          icon.classList.toggle('text-indigo-300', isActive);
          icon.classList.toggle('text-slate-400', !isActive);
          icon.classList.toggle('group-hover:text-slate-700', !isActive);
        }
      });

      bottomLinks.forEach((link) => {
        const key = link.dataset.bottomNav;
        if (key === 'security') return;
        const isActive = key === activeKey;
        link.classList.toggle('text-slate-900', isActive);
        link.classList.toggle('font-semibold', isActive);
        link.classList.toggle('text-slate-500', !isActive);
        const indicator = link.querySelector('[data-bottom-indicator]');
        if (indicator) {
          indicator.classList.toggle('bg-indigo-600', isActive);
          indicator.classList.toggle('bg-transparent', !isActive);
        }
        const wrap = link.querySelector('[data-bottom-icon-wrap]');
        if (wrap) {
          wrap.classList.toggle('bg-indigo-50', isActive);
          wrap.classList.toggle('text-indigo-600', isActive);
          wrap.classList.toggle('text-slate-400', !isActive);
        }
      });
    };

    window.addEventListener('hashchange', applyActive);
    applyActive();
  }

  document.addEventListener('DOMContentLoaded', () => {
    initMobileSheet();
    initHashNavHighlight();
  });
})();
