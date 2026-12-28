/**
 * Shared client-side helpers for ExamPulse Auth Portal (Vanilla JS).
 */
(function () {
  'use strict';

  const body = document.body;
  const config = {
    appName: body.dataset.appName || 'ExamPulse',
    otpLength: Number.parseInt(body.dataset.otpLength || '6', 10),
    otpCooldown: Number.parseInt(body.dataset.otpCooldown || '60', 10),
    otpExpiryMin: Number.parseInt(body.dataset.otpExpiryMin || '10', 10),
    devGoogleMock: body.dataset.devGoogleMock === 'true',
    googleConfigured: body.dataset.googleConfigured === 'true',
    demoEnabled: body.dataset.demoEnabled === 'true',
  };

  // =========================================================================
  // GLOBAL TOP PROGRESS BAR (delayed 120ms so instant calls never flicker!)
  // =========================================================================
  const progress = (function () {
    const bar = document.getElementById('global-progress-bar');
    let inflight = 0;
    let showTimer = null;
    let trickleTimer = null;
    let pct = 0;

    function setWidth(value) {
      pct = Math.max(0, Math.min(1, value));
      if (bar) bar.style.transform = `scaleX(${pct})`;
    }

    function start() {
      inflight += 1;
      if (!bar || inflight > 1) return;
      clearTimeout(showTimer);
      showTimer = setTimeout(() => {
        if (inflight <= 0) return;
        bar.classList.add('is-active');
        setWidth(0.22);
        clearInterval(trickleTimer);
        trickleTimer = setInterval(() => {
          setWidth(pct + (0.88 - pct) * 0.14);
        }, 220);
      }, 120);
    }

    function done() {
      inflight = Math.max(0, inflight - 1);
      if (inflight > 0 || !bar) return;
      clearTimeout(showTimer);
      clearInterval(trickleTimer);
      if (!bar.classList.contains('is-active')) {
        setWidth(0);
        return;
      }
      setWidth(1);
      setTimeout(() => {
        if (inflight > 0) return;
        bar.classList.remove('is-active');
        setTimeout(() => {
          if (inflight === 0) setWidth(0);
        }, 200);
      }, 140);
    }

    function reset() {
      inflight = 0;
      clearTimeout(showTimer);
      clearInterval(trickleTimer);
      if (bar) {
        bar.classList.remove('is-active');
        setWidth(0);
      }
    }

    return { start, done, reset };
  })();

  function initNavigationProgress() {
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const link = e.target.closest('a[href]');
      if (!link) return;
      if (link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
      const rawHref = link.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:')) {
        return;
      }
      let targetUrl;
      try {
        targetUrl = new URL(link.href, window.location.href);
      } catch {
        return;
      }
      if (targetUrl.origin !== window.location.origin) return;
      if (targetUrl.pathname === window.location.pathname && targetUrl.search === window.location.search) return;
      progress.start();
    });

    window.addEventListener('pageshow', () => progress.reset());
  }

  /**
   * Inline spinner helper for buttons that don't have pre-baked [data-btn-spinner] markup.
   */
  async function withButtonBusy(button, busyText, fn) {
    if (!button || button.dataset.busy === 'true') return;
    button.dataset.busy = 'true';
    const originalHtml = button.innerHTML;
    const prevDisabled = button.disabled;
    button.disabled = true;
    const spinner = '<span class="inline-block animate-spin size-3.5 border-2 border-current border-t-transparent rounded-full shrink-0" aria-hidden="true"></span>';
    if (busyText) {
      button.innerHTML = `<span class="inline-flex items-center justify-center gap-1.5">${spinner}<span>${busyText}</span></span>`;
    } else {
      button.innerHTML = spinner;
    }
    try {
      return await fn();
    } finally {
      button.innerHTML = originalHtml;
      button.disabled = prevDisabled;
      delete button.dataset.busy;
      refreshIcons();
    }
  }

  /**
   * Soft-refreshes the current page's <main> and sidebar badges via fetch + DOM swap.
   * Zero full-page reload, zero white flash, preserves scroll position, keeps EJS
   * server truth (counts, badges, audit logs, Blue Tick) perfectly in sync.
   */
  async function softRefresh(onAfterSwap) {
    progress.start();
    try {
      const response = await fetch(window.location.href, {
        headers: { Accept: 'text/html', 'X-Soft-Refresh': '1' },
        credentials: 'same-origin',
      });
      if (!response.ok) return false;
      const html = await response.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const nextMain = doc.querySelector('main');
      const curMain = document.querySelector('main');
      if (nextMain && curMain) {
        const scrollY = window.scrollY;
        curMain.innerHTML = nextMain.innerHTML;
        window.scrollTo({ top: scrollY });
      }
      // Keep sidebar nav badges (e.g. pending org / exam request counters) in sync
      const nextAsideNav = doc.querySelector('aside nav');
      const curAsideNav = document.querySelector('aside nav');
      if (nextAsideNav && curAsideNav) {
        curAsideNav.innerHTML = nextAsideNav.innerHTML;
      }
      refreshIcons();
      if (window.HSStaticMethods && typeof window.HSStaticMethods.autoInit === 'function') {
        window.HSStaticMethods.autoInit();
      }
      if (typeof onAfterSwap === 'function') onAfterSwap();
      return true;
    } catch {
      return false;
    } finally {
      progress.done();
    }
  }

  function treeSkeletonHtml(rows = 5) {
    const widths = ['w-44', 'w-56', 'w-40', 'w-52', 'w-36'];
    return `<div class="space-y-2 py-1" aria-busy="true" aria-label="Loading syllabus">
      ${Array.from({ length: rows })
        .map(
          (_, i) => `
          <div class="flex items-center gap-2.5 rounded-lg border border-slate-100 bg-white px-3 py-2.5 ${i === 1 || i === 2 ? 'ml-6' : i === 3 ? 'ml-12' : ''}">
            <div class="skeleton size-4 rounded shrink-0"></div>
            <div class="skeleton h-3.5 ${widths[i % widths.length]} rounded-md"></div>
          </div>`
        )
        .join('')}
    </div>`;
  }

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta && meta.content) return meta.content;
    const match = document.cookie.match(/(?:^|;\s*)ep_csrf=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function toast(icon, title, text) {
    if (!window.Swal) {
      window.alert(text ? `${title}: ${text}` : title);
      return;
    }
    window.Swal.fire({
      toast: true,
      position: 'top-end',
      icon,
      title,
      text: text || undefined,
      showConfirmButton: false,
      timer: icon === 'error' ? 4500 : 3200,
      timerProgressBar: true,
      customClass: {
        popup: 'shadow-lg border border-slate-200 text-sm',
      },
    });
  }

  function alertModal({ icon = 'info', title, text, confirmButtonText = 'OK' }) {
    if (!window.Swal) {
      window.alert(`${title}\n${text || ''}`);
      return Promise.resolve({ isConfirmed: true });
    }
    return window.Swal.fire({
      icon,
      title,
      text,
      confirmButtonText,
      confirmButtonColor: '#0f172a',
      customClass: {
        popup: 'border border-slate-200 shadow-2xl',
        confirmButton: 'rounded-lg px-5 py-2.5 text-sm font-medium',
      },
    });
  }

  function confirmModal({ title, text, confirmButtonText = 'Confirm', danger = false }) {
    if (!window.Swal) {
      return Promise.resolve(window.confirm(`${title}\n${text || ''}`));
    }
    return window.Swal.fire({
      icon: danger ? 'warning' : 'question',
      title,
      text,
      showCancelButton: true,
      confirmButtonText,
      cancelButtonText: 'Cancel',
      confirmButtonColor: danger ? '#e11d48' : '#0f172a',
      cancelButtonColor: '#64748b',
      reverseButtons: true,
      customClass: {
        popup: 'border border-slate-200 shadow-2xl',
        confirmButton: 'rounded-lg px-4 py-2 text-sm font-medium',
        cancelButton: 'rounded-lg px-4 py-2 text-sm font-medium',
      },
    }).then((result) => Boolean(result.isConfirmed));
  }

  async function apiRequest(url, { method = 'POST', body: payload } = {}) {
    const headers = {
      Accept: 'application/json',
      'X-CSRF-Token': getCsrfToken(),
    };

    const options = {
      method,
      headers,
      credentials: 'same-origin',
    };

    if (payload !== undefined && method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }

    let response;
    let json = null;

    progress.start();
    try {
      response = await fetch(url, options);
      const text = await response.text();
      json = text ? JSON.parse(text) : {};
    } catch {
      return {
        ok: false,
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Network error. Please check your connection and try again.',
        fieldErrors: {},
        data: null,
      };
    } finally {
      progress.done();
    }

    return {
      ok: response.ok && json.success !== false,
      status: response.status,
      code: json.code || null,
      message: json.message || (response.ok ? 'Success' : 'Request failed.'),
      fieldErrors: json.details?.fields || {},
      details: json.details || null,
      data: json.data || json,
      raw: json,
    };
  }

  function setButtonLoading(button, isLoading, loadingText) {
    if (!button) return;
    const label = button.querySelector('[data-btn-label]');
    const icon = button.querySelector('[data-btn-icon]');
    const spinner = button.querySelector('[data-btn-spinner]');

    if (isLoading) {
      if (label && !button.dataset.originalLabel) {
        button.dataset.originalLabel = label.textContent;
      }
      if (label && loadingText) label.textContent = loadingText;
      if (icon) icon.classList.add('hidden');
      if (spinner) spinner.classList.remove('hidden');
      button.disabled = true;
    } else {
      if (label && button.dataset.originalLabel) {
        label.textContent = button.dataset.originalLabel;
        delete button.dataset.originalLabel;
      }
      if (icon) icon.classList.remove('hidden');
      if (spinner) spinner.classList.add('hidden');
      button.disabled = false;
    }
  }

  function clearFieldErrors(form) {
    if (!form) return;
    form.querySelectorAll('[data-error-for]').forEach((el) => {
      el.textContent = '';
      el.classList.add('hidden');
    });
    form.querySelectorAll('input, select, textarea').forEach((input) => {
      input.classList.remove('border-rose-400', 'focus:border-rose-500', 'focus:ring-rose-500/10');
      input.removeAttribute('aria-invalid');
    });
  }

  function showFieldError(form, fieldName, message) {
    if (!form || !fieldName) return;
    const errEl = form.querySelector(`[data-error-for="${fieldName}"]`);
    if (errEl) {
      errEl.textContent = message;
      errEl.classList.remove('hidden');
    }
    const input = form.querySelector(`[name="${fieldName}"]`);
    if (input) {
      input.classList.add('border-rose-400', 'focus:border-rose-500', 'focus:ring-rose-500/10');
      input.setAttribute('aria-invalid', 'true');
    }
  }

  function showFieldErrors(form, fieldErrors) {
    if (!form || !fieldErrors) return false;
    const entries = Object.entries(fieldErrors);
    if (entries.length === 0) return false;
    entries.forEach(([name, msg]) => showFieldError(form, name, msg));
    const firstInput = form.querySelector(`[name="${entries[0][0]}"]`);
    if (firstInput && typeof firstInput.focus === 'function') firstInput.focus();
    return true;
  }

  function evaluatePassword(pw) {
    const value = String(pw || '');
    const rules = {
      length: value.length >= 8,
      upper: /[A-Z]/.test(value),
      lower: /[a-z]/.test(value),
      number: /\d/.test(value),
      special: /[^A-Za-z0-9]/.test(value),
    };
    const score = Object.values(rules).filter(Boolean).length;
    return { rules, score, isValid: score === 5 && value.length <= 128 };
  }

  function initPasswordToggles() {
    document.querySelectorAll('[data-password-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.passwordToggle);
        if (!input) return;
        const isPassword = input.type === 'password';
        input.type = isPassword ? 'text' : 'password';
        btn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
        const showIcon = btn.querySelector('[data-icon-show]');
        const hideIcon = btn.querySelector('[data-icon-hide]');
        if (showIcon && hideIcon) {
          showIcon.classList.toggle('hidden', isPassword);
          hideIcon.classList.toggle('hidden', !isPassword);
        }
      });
    });
  }

  function initPasswordStrengthMeters() {
    document.querySelectorAll('input[data-strength-source="true"]').forEach((input) => {
      const container = document.getElementById(`${input.id}-strength`);
      if (!container) return;

      const labelEl = container.querySelector('[data-strength-label]');
      const bars = [1, 2, 3, 4].map((n) => container.querySelector(`[data-strength-bar="${n}"]`));

      const update = () => {
        const val = input.value;
        if (!val) {
          container.classList.add('hidden');
          return;
        }
        container.classList.remove('hidden');

        const { rules, score } = evaluatePassword(val);
        let filledBars = 1;
        let colorClass = 'bg-rose-500';
        let text = 'Weak';
        let textClass = 'text-rose-600';

        if (score >= 5) {
          filledBars = 4;
          colorClass = 'bg-emerald-500';
          text = 'Strong';
          textClass = 'text-emerald-600';
        } else if (score === 4) {
          filledBars = 3;
          colorClass = 'bg-sky-500';
          text = 'Good';
          textClass = 'text-sky-600';
        } else if (score === 3) {
          filledBars = 2;
          colorClass = 'bg-amber-500';
          text = 'Fair';
          textClass = 'text-amber-600';
        }

        bars.forEach((bar, idx) => {
          if (!bar) return;
          bar.className = `h-1 flex-1 rounded-full transition-colors duration-200 ${
            idx < filledBars ? colorClass : 'bg-slate-200'
          }`;
        });

        if (labelEl) {
          labelEl.textContent = text;
          labelEl.className = `ml-1.5 text-[11px] font-medium w-12 text-right ${textClass}`;
        }

        Object.entries(rules).forEach(([ruleKey, passed]) => {
          const li = container.querySelector(`[data-rule="${ruleKey}"]`);
          if (!li) return;
          li.classList.toggle('text-emerald-700', passed);
          li.classList.toggle('text-slate-500', !passed);
          const svg = li.querySelector('svg');
          if (svg) {
            svg.classList.toggle('text-emerald-500', passed);
            svg.classList.toggle('text-slate-300', !passed);
          }
        });
      };

      input.addEventListener('input', update);
    });
  }

  function setStepper(stepperId, activeStep) {
    const stepper = document.querySelector(`[data-stepper="${stepperId}"]`);
    if (!stepper) return;

    stepper.querySelectorAll('[data-step-indicator]').forEach((item) => {
      const stepNum = Number.parseInt(item.dataset.stepIndicator, 10);
      const badge = item.querySelector('[data-step-badge]');
      const numEl = item.querySelector('[data-step-num]');
      const checkEl = item.querySelector('[data-step-check]');
      const textEl = item.querySelector('[data-step-text]');
      const lineEl = item.querySelector('[data-step-line]');

      const isCompleted = stepNum < activeStep;
      const isCurrent = stepNum === activeStep;

      if (badge) {
        badge.className =
          'flex size-7 items-center justify-center rounded-full text-xs font-semibold transition-all duration-200 ' +
          (isCompleted
            ? 'bg-emerald-600 text-white'
            : isCurrent
              ? 'bg-slate-900 text-white ring-4 ring-slate-900/10'
              : 'bg-slate-100 text-slate-500');
      }
      if (numEl) numEl.classList.toggle('hidden', isCompleted);
      if (checkEl) checkEl.classList.toggle('hidden', !isCompleted);
      if (textEl) {
        textEl.className =
          'text-xs font-medium transition-colors ' +
          (isCurrent ? 'text-slate-900' : isCompleted ? 'text-emerald-700' : 'text-slate-400');
      }
      if (lineEl) {
        lineEl.className =
          'mx-3 h-px flex-1 transition-colors duration-300 ' +
          (isCompleted ? 'bg-emerald-400' : 'bg-slate-200');
      }
    });
  }

  function initGoogleTriggers() {
    const triggers = document.querySelectorAll('[data-google-trigger]');
    if (!triggers.length) return;

    const modal = document.getElementById('dev-google-modal');
    const mockForm = document.getElementById('dev-google-form');
    const mockTypeInput = document.getElementById('dev-google-account-type');
    const mockTypeBadge = document.getElementById('dev-google-type-badge');
    const mockHint = document.getElementById('dev-google-hint');

    const closeModal = () => {
      if (modal) modal.classList.add('hidden');
    };

    if (modal) {
      modal.querySelectorAll('[data-dev-google-close]').forEach((btn) => {
        btn.addEventListener('click', closeModal);
      });
      modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.hasAttribute('data-dev-google-backdrop')) closeModal();
      });
    }

    if (mockForm) {
      mockForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = mockForm.querySelector('button[type="submit"]');
        setButtonLoading(submitBtn, true, 'Verifying...');

        const result = await apiRequest('/api/auth/google/dev-mock', {
          body: {
            fullName: mockForm.fullName.value.trim(),
            email: mockForm.email.value.trim(),
            accountType: mockTypeInput?.value || 'user',
          },
        });

        setButtonLoading(submitBtn, false);

        if (!result.ok) {
          toast('error', 'Google sign-in failed', result.message);
          return;
        }

        closeModal();
        toast('success', result.message);
        window.location.href = result.raw?.redirectTo || '/dashboard';
      });
    }

    triggers.forEach((btn) => {
      btn.addEventListener('click', () => {
        const accountType = btn.dataset.googleAccountType || 'user';
        const isOrg = accountType === 'organization';

        if (config.devGoogleMock && modal) {
          if (mockTypeInput) mockTypeInput.value = accountType;
          if (mockTypeBadge) {
            mockTypeBadge.textContent = isOrg ? 'Organization' : 'Individual';
            mockTypeBadge.className = isOrg
              ? 'rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-800'
              : 'rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-800';
          }
          if (mockHint) {
            mockHint.innerHTML = isOrg
              ? 'New emails continue to <strong>Organization Setup &amp; Set Password</strong>. Existing org accounts sign in &amp; link automatically.'
              : 'New emails continue to <strong>Complete Account &amp; Set Password</strong>. Existing user accounts sign in &amp; link automatically.';
          }
          modal.classList.remove('hidden');
          const nameInput = document.getElementById('dev-google-name');
          if (nameInput) nameInput.focus();
          return;
        }

        if (!config.googleConfigured) {
          alertModal({
            icon: 'info',
            title: 'Google Sign-In not configured',
            text: 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your .env file to enable real Google OAuth 2.0.',
          });
          return;
        }

        btn.disabled = true;
        window.location.href =
          btn.dataset.googleHref || `/auth/google?intent=login&type=${encodeURIComponent(accountType)}`;
      });
    });
  }

  function showServerFlash() {
    const el = document.getElementById('server-flash');
    if (!el) return;
    let flash = {};
    try {
      flash = JSON.parse(el.textContent || '{}');
    } catch {
      return;
    }
    if (flash.error) toast('error', 'Action required', flash.error);
    else if (flash.success) toast('success', 'Success', flash.success);
    else if (flash.info) toast('info', flash.info);
  }

  function initSwitcher(containerSelector, onChange) {
    const switcher = document.querySelector(containerSelector);
    if (!switcher) return;

    const tabs = Array.from(switcher.querySelectorAll('[data-switch-type]'));
    const apply = (type) => {
      tabs.forEach((tab) => {
        const active = tab.dataset.switchType === type;
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.className =
          'inline-flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-[13px] font-medium transition-all duration-200 focus:outline-none ' +
          (active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900');
      });
      if (typeof onChange === 'function') onChange(type);
    };

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => apply(tab.dataset.switchType));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const currentIdx = tabs.indexOf(tab);
          const nextTab = tabs[(currentIdx + 1) % tabs.length];
          nextTab.focus();
          apply(nextTab.dataset.switchType);
        }
      });
    });

    return apply;
  }

  // Expose minimal namespace for page modules
  window.AuthPortal = {
    config,
    progress,
    apiRequest,
    toast,
    alertModal,
    confirmModal,
    setButtonLoading,
    withButtonBusy,
    softRefresh,
    treeSkeletonHtml,
    clearFieldErrors,
    showFieldError,
    showFieldErrors,
    evaluatePassword,
    setStepper,
    initSwitcher,
    refreshIcons,
  };

  document.addEventListener('DOMContentLoaded', () => {
    refreshIcons();
    if (window.HSStaticMethods && typeof window.HSStaticMethods.autoInit === 'function') {
      window.HSStaticMethods.autoInit();
    }
    initNavigationProgress();
    initPasswordToggles();
    initPasswordStrengthMeters();
    initGoogleTriggers();
    showServerFlash();
  });
})();
