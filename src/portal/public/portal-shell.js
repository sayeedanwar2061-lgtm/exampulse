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

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function initKpiCounters() {
    if (prefersReducedMotion()) return;
    const targets = document.querySelectorAll(
      '#ex-kpi-total, #ex-kpi-live, #ex-kpi-upcoming, #ex-kpi-progress, #res-kpi-total, #res-kpi-passed, #res-kpi-avg, #res-kpi-best, #ma-kpi-acc, #ma-kpi-wrong, #ma-kpi-skip, #ma-kpi-weak, [data-count-up]'
    );
    targets.forEach((el) => {
      const raw = (el.textContent || '').trim();
      const match = raw.match(/^(-?\d+(?:\.\d+)?)(%?)$/);
      if (!match) return;
      const end = Number(match[1]);
      const suffix = match[2] || '';
      if (!Number.isFinite(end) || end === 0) return;

      const decimals = (match[1].split('.')[1] || '').length;
      const duration = 380;
      const startTs = performance.now();

      function tick(now) {
        const t = Math.min(1, (now - startTs) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const current = end * eased;
        el.textContent = (decimals > 0 ? current.toFixed(decimals) : Math.round(current)) + suffix;
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          el.textContent = raw;
        }
      }
      requestAnimationFrame(tick);
    });
  }

  function initStaggerObserver() {
    if (prefersReducedMotion() || typeof MutationObserver === 'undefined') return;
    const containers = ['ex-lobby-grid', 'res-list', 'ma-nodes-list', 'ma-mistakes-list', 'er-list'];
    containers.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.add('ep-stagger');
      const obs = new MutationObserver(() => {
        el.classList.remove('ep-stagger');
        void el.offsetWidth;
        el.classList.add('ep-stagger');
      });
      obs.observe(el, { childList: true });
    });
  }

  function initLinkPrefetch() {
    const conn = navigator.connection;
    if (conn && (conn.saveData || conn.effectiveType === '2g')) return;
    const prefetched = new Set();

    function prefetch(link) {
      if (!link || !link.href) return;
      try {
        const url = new URL(link.href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname === window.location.pathname && url.search === window.location.search) return;
        if (url.pathname.includes('/attempt/') || url.pathname === '/logout') return;
        if (prefetched.has(url.href)) return;
        prefetched.add(url.href);
        const hint = document.createElement('link');
        hint.rel = 'prefetch';
        hint.as = 'document';
        hint.href = url.href;
        document.head.appendChild(hint);
      } catch {
        // ignore invalid URLs
      }
    }

    document.addEventListener(
      'pointerenter',
      (e) => {
        const link = e.target.closest('a[href]');
        if (link) prefetch(link);
      },
      true
    );
    document.addEventListener(
      'touchstart',
      (e) => {
        const link = e.target.closest('a[href]');
        if (link) prefetch(link);
      },
      { passive: true }
    );
  }

  document.addEventListener('DOMContentLoaded', () => {
    initMobileSheet();
    initHashNavHighlight();
    initKpiCounters();
    initStaggerObserver();
    initLinkPrefetch();
  });
})();
