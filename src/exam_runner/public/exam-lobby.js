/**
 * Candidate Explore Exams — Filtered, Paginated Grid + Preview & Launch
 */
(function () {
  'use strict';

  const root = document.getElementById('ex-lobby-root');
  if (!root) return;

  const gridEl = document.getElementById('ex-lobby-grid');
  const pageInfoEl = document.getElementById('ex-lobby-page-info');
  const prevBtn = document.getElementById('ex-lobby-prev');
  const nextBtn = document.getElementById('ex-lobby-next');

  const searchInput = document.getElementById('ex-lobby-search');
  const typeSelect = document.getElementById('ex-lobby-type');
  const sortSelect = document.getElementById('ex-lobby-sort');
  const resetBtn = document.getElementById('ex-lobby-reset');
  const availPills = Array.from(document.querySelectorAll('[data-avail-pill]'));

  const kpiTotal = document.getElementById('ex-kpi-total');
  const kpiLive = document.getElementById('ex-kpi-live');
  const kpiUpcoming = document.getElementById('ex-kpi-upcoming');
  const kpiProgress = document.getElementById('ex-kpi-progress');

  const modal = document.getElementById('ex-preview-modal');
  const titleEl = document.getElementById('epv-title');
  const orgEl = document.getElementById('epv-org');
  const statsEl = document.getElementById('epv-stats');
  const rulesEl = document.getElementById('epv-rules');
  const instrWrap = document.getElementById('epv-instructions-wrap');
  const instrEl = document.getElementById('epv-instructions');
  const codeWrap = document.getElementById('epv-code-wrap');
  const codeInput = document.getElementById('epv-access-code');
  const startBtn = document.getElementById('epv-start-btn');

  const state = {
    page: 1,
    limit: 9,
    search: '',
    availability: 'all',
    examType: 'all',
    accessMode: 'all',
    sort: 'live_first',
  };

  let activeExamId = null;
  let countdownInterval = null;

  function clearCountdown() {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(icon, title, text) {
    if (window.AuthPortal && typeof window.AuthPortal.toast === 'function') {
      window.AuthPortal.toast(icon, title, text);
    } else {
      window.alert(text ? `${title}: ${text}` : title);
    }
  }

  function formatDateTime(val) {
    if (!val) return 'Anytime';
    const d = new Date(val);
    return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  }

  function formatDateShort(val) {
    if (!val) return '—';
    return new Date(val).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function renderData(data) {
    const exams = data.exams || [];
    const stats = data.stats || {};
    const pag = data.pagination || { page: 1, limit: 9, total: exams.length, totalPages: 1 };

    if (kpiTotal) kpiTotal.textContent = String(stats.totalAvailable ?? 0);
    if (kpiLive) kpiLive.textContent = String(stats.liveCount ?? 0);
    if (kpiUpcoming) kpiUpcoming.textContent = String(stats.upcomingCount ?? 0);
    if (kpiProgress) kpiProgress.textContent = String(stats.inProgressCount ?? 0);

    if (exams.length === 0) {
      gridEl.innerHTML = `
        <div class="col-span-full rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-2">
          <div class="mx-auto flex size-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <i data-lucide="search-x" class="size-6"></i>
          </div>
          <p class="text-sm font-semibold text-slate-800">No matching exams found</p>
          <p class="text-xs text-slate-500">Try adjusting your search or filter criteria.</p>
        </div>
      `;
    } else {
      gridEl.innerHTML = exams
        .map((ex) => {
          const isLive = !ex.windowClosed && ex.status === 'active';
          const cardBorder = isLive
            ? 'border-emerald-400 ring-1 ring-emerald-400/50'
            : 'border-slate-200/90 hover:border-indigo-300';
          const badgeClass = ex.windowClosed
            ? 'bg-rose-50 text-rose-700'
            : isLive
            ? 'bg-emerald-50 text-emerald-700'
            : 'bg-sky-50 text-sky-700';
          const badgeLabel = ex.windowClosed ? 'Closed' : isLive ? 'Live Now' : 'Scheduled';
          const liveDot = isLive
            ? '<span class="size-1.5 rounded-full bg-emerald-500 animate-pulse"></span>'
            : '';

          let actionHtml = '';
          if (ex.inProgressAttemptId) {
            actionHtml = `<a href="/exams/${escapeHtml(ex.id)}/attempt/${escapeHtml(ex.inProgressAttemptId)}" class="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition shadow-xs">Resume Exam</a>`;
          } else if (ex.canStart) {
            actionHtml = `<button type="button" data-open-exam-preview="${escapeHtml(ex.id)}" class="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition shadow-xs">Start Exam</button>`;
          } else if (ex.notStartedYet && ex.timing?.startsAt) {
            actionHtml = `<span class="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600"><i data-lucide="calendar-clock" class="size-3.5"></i> Opens ${escapeHtml(new Date(ex.timing.startsAt).toLocaleDateString())}</span>`;
          } else if (ex.attemptsExhausted) {
            actionHtml = `<span class="text-xs font-medium text-slate-400">Limit Reached</span>`;
          } else {
            actionHtml = `<span class="inline-flex items-center gap-1 text-xs font-medium text-slate-500"><i data-lucide="clock" class="size-3.5"></i> Closed</span>`;
          }

          return `
            <div class="rounded-2xl border ${cardBorder} bg-white overflow-hidden shadow-xs flex flex-col justify-between hover:shadow-md transition-all duration-200">
              <div>
                <div class="ep-hero-gradient px-5 py-4 text-white space-y-2.5">
                  <div>
                    <h2 class="text-base font-bold text-white line-clamp-2 leading-snug">${escapeHtml(ex.title)}</h2>
                    <p class="text-xs text-slate-300 mt-1 flex items-center gap-1.5">
                      <span>by ${escapeHtml(ex.organization?.name || 'Organization')}</span>
                      ${
                        ex.organization?.isVerified
                          ? '<i data-lucide="badge-check" class="size-3.5 text-emerald-400 inline-block"></i>'
                          : ''
                      }
                    </p>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}">${liveDot}${badgeLabel}</span>
                    <span class="rounded-full bg-indigo-600 text-white px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">${escapeHtml(ex.examType)}</span>
                  </div>
                </div>

                <div class="p-4 sm:p-5 space-y-3.5">
                  <div class="grid grid-cols-3 divide-x divide-slate-200/80 rounded-2xl border border-slate-200/80 bg-slate-50/70 py-2.5 text-center">
                    <div class="px-2">
                      <span class="text-[11px] text-slate-500 block">Questions</span>
                      <span class="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">${ex.questionCount}</span>
                    </div>
                    <div class="px-2">
                      <span class="text-[11px] text-slate-500 block">Marks</span>
                      <span class="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">${ex.totalMarks}</span>
                    </div>
                    <div class="px-2">
                      <span class="text-[11px] text-slate-500 block">Duration</span>
                      <span class="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">${ex.timing?.durationMinutes || 60}m</span>
                    </div>
                  </div>

                  <div class="space-y-1.5 text-xs text-slate-600">
                    <div class="flex items-center gap-2">
                      <i data-lucide="calendar" class="size-3.5 text-slate-400 shrink-0"></i>
                      <span class="text-slate-400">Starts:</span>
                      <span class="font-semibold text-slate-800 truncate">${escapeHtml(formatDateTime(ex.timing?.startsAt))}</span>
                    </div>
                    <div class="flex items-center gap-2">
                      <i data-lucide="calendar-check" class="size-3.5 text-slate-400 shrink-0"></i>
                      <span class="text-slate-400">Ends:</span>
                      <span class="font-semibold text-slate-800 truncate">${escapeHtml(formatDateTime(ex.timing?.endsAt))}</span>
                    </div>
                    <div class="flex items-center justify-between gap-2 pt-0.5">
                      <div class="flex items-center gap-2">
                        <i data-lucide="target" class="size-3.5 text-slate-400 shrink-0"></i>
                        <span class="text-slate-400">Passing:</span>
                        <span class="font-semibold text-slate-800">${ex.passingPercentage ?? 40}%</span>
                      </div>
                      <div class="flex items-center gap-1.5 text-xs text-slate-500">
                        <i data-lucide="zap" class="size-3.5 text-amber-500"></i>
                        <span>Attempts: <strong class="text-slate-800">${ex.attemptsUsed}</strong>${ex.attemptsAllowed > 0 ? ` / ${ex.attemptsAllowed}` : ' / ∞'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="px-4 sm:px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                <span class="text-[11px] text-slate-400">Posted ${escapeHtml(formatDateShort(ex.postedAt))}</span>
                <div class="flex items-center gap-2">
                  ${
                    ex.latestSubmittedAttemptId
                      ? `<a href="/exams/attempts/${escapeHtml(ex.latestSubmittedAttemptId)}/result" class="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Result</a>`
                      : ''
                  }
                  ${actionHtml}
                </div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    const from = pag.total === 0 ? 0 : (pag.page - 1) * pag.limit + 1;
    const to = Math.min(pag.total, pag.page * pag.limit);
    pageInfoEl.textContent = `Showing ${from}–${to} of ${pag.total} exams · Page ${pag.page} of ${pag.totalPages}`;
    prevBtn.disabled = pag.page <= 1;
    nextBtn.disabled = pag.page >= pag.totalPages;

    if (window.lucide) window.lucide.createIcons();
  }

  async function fetchExams() {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      availability: state.availability,
      examType: state.examType,
      accessMode: state.accessMode,
      sort: state.sort,
    });
    if (state.search) params.set('search', state.search);

    gridEl.classList.add('opacity-60');
    try {
      const res = await fetch(`/api/exams?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json.data) {
        renderData(json.data);
      }
    } catch {
      toast('error', 'Failed to load', 'Could not refresh exams list.');
    } finally {
      gridEl.classList.remove('opacity-60');
    }
  }

  // Filter & Pagination bindings
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = searchInput.value.trim();
      state.page = 1;
      fetchExams();
    }, 250);
  });

  function syncAvailPills() {
    availPills.forEach((btn) => {
      const active = btn.getAttribute('data-avail-pill') === state.availability;
      btn.classList.toggle('bg-slate-900', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('shadow-2xs', active);
      btn.classList.toggle('text-slate-600', !active);
      btn.classList.toggle('font-medium', !active);
    });
  }

  availPills.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.availability = btn.getAttribute('data-avail-pill') || 'all';
      state.page = 1;
      syncAvailPills();
      fetchExams();
    });
  });

  [
    [typeSelect, 'examType'],
    [sortSelect, 'sort'],
  ].forEach(([el, key]) => {
    if (!el) return;
    el.addEventListener('change', () => {
      state[key] = el.value;
      state.page = 1;
      fetchExams();
    });
  });

  resetBtn.addEventListener('click', () => {
    state.page = 1;
    state.search = '';
    state.availability = 'all';
    state.examType = 'all';
    state.accessMode = 'all';
    state.sort = 'live_first';
    searchInput.value = '';
    syncAvailPills();
    if (typeSelect) typeSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'live_first';
    fetchExams();
  });

  prevBtn.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      fetchExams();
    }
  });
  nextBtn.addEventListener('click', () => {
    state.page += 1;
    fetchExams();
  });

  async function openExamPreview(examId) {
    activeExamId = examId;
    const res = await fetch(`/api/exams/${encodeURIComponent(activeExamId)}/preview`);
    const json = await res.json();
    if (!res.ok) {
      toast('error', 'Unable to load exam', json.message);
      return;
    }

    const ex = json.data;
    titleEl.textContent = ex.title;
    orgEl.textContent = `Conducted by ${ex.organization.name}`;
    statsEl.innerHTML = `
      <div class="rounded-xl bg-slate-50 p-2.5 border border-slate-200"><span class="text-[10px] text-slate-400 block">Questions</span><strong class="text-sm text-slate-900">${ex.questionCount}</strong></div>
      <div class="rounded-xl bg-slate-50 p-2.5 border border-slate-200"><span class="text-[10px] text-slate-400 block">Total Marks</span><strong class="text-sm text-slate-900">${ex.totalMarks}</strong></div>
      <div class="rounded-xl bg-slate-50 p-2.5 border border-slate-200"><span class="text-[10px] text-slate-400 block">Duration</span><strong class="text-sm text-slate-900">${ex.timing?.durationMinutes || 60} min</strong></div>
      <div class="rounded-xl bg-slate-50 p-2.5 border border-slate-200"><span class="text-[10px] text-slate-400 block">Passing</span><strong class="text-sm text-slate-900">${ex.scoring?.passingPercentage ?? 40}%</strong></div>
    `;

    const ruleBullets = [
      `Timer Mode: <strong>${escapeHtml((ex.timing?.timerMode || 'overall').replace(/_/g, ' '))}</strong>`,
      ex.navigation?.allowBackNavigation === false ? 'Back navigation is <strong>disabled</strong>.' : 'You can navigate back to previous questions.',
      ex.integrity?.requireFullscreen ? '<strong>Fullscreen mode</strong> is required during the exam.' : '',
      ex.integrity?.tabSwitchLimit > 0 ? `Switching tabs <strong>${ex.integrity.tabSwitchLimit} times</strong> will auto-submit your exam.` : '',
      ex.integrity?.showCalculator ? 'An <strong>on-screen calculator</strong> is available.' : '',
    ].filter(Boolean);

    rulesEl.innerHTML = ruleBullets.map((b) => `<p>&bull; ${b}</p>`).join('');
    instrWrap.classList.toggle('hidden', !ex.instructions);
    instrEl.textContent = ex.instructions || '';

    codeWrap.classList.toggle('hidden', ex.access?.mode !== 'access_code');
    codeInput.value = '';

    clearCountdown();
    const cdWrap = document.getElementById('epv-countdown-wrap');
    const cdLabel = document.getElementById('epv-countdown-label');
    const cdTimer = document.getElementById('epv-countdown-timer');
    const modalCard = modal.querySelector('.rounded-2xl');
    if (modalCard) modalCard.classList.remove('ring-4', 'ring-emerald-400/70');

    const serverOffset = ex.serverNow ? new Date(ex.serverNow).getTime() - Date.now() : 0;
    const startsAtMs = ex.timing?.startsAt ? new Date(ex.timing.startsAt).getTime() : null;
    const endsAtMs = ex.timing?.endsAt ? new Date(ex.timing.endsAt).getTime() : null;
    const nowServerMs = Date.now() + serverOffset;

    if (endsAtMs && nowServerMs >= endsAtMs) {
      if (cdWrap && cdLabel && cdTimer) {
        cdWrap.classList.remove('hidden');
        cdLabel.textContent = 'Exam Window Closed';
        cdTimer.textContent = 'Closed';
      }
      startBtn.classList.add('hidden');
    } else if (startsAtMs && nowServerMs < startsAtMs) {
      startBtn.classList.add('hidden');
      if (cdWrap && cdLabel && cdTimer) {
        cdWrap.classList.remove('hidden');
        cdLabel.textContent = 'Exam Opens In';
        const tick = () => {
          const rem = startsAtMs - (Date.now() + serverOffset);
          if (rem <= 0) {
            clearCountdown();
            cdWrap.classList.add('hidden');
            startBtn.classList.remove('hidden');
            if (modalCard) {
              modalCard.classList.add('ring-4', 'ring-emerald-400/70', 'transition-all');
              setTimeout(() => modalCard.classList.remove('ring-4', 'ring-emerald-400/70'), 3000);
            }
            toast('success', 'Exam is Live!', 'You can now start your exam.');
            return;
          }
          cdTimer.textContent = formatCountdown(rem);
        };
        tick();
        countdownInterval = setInterval(tick, 1000);
      }
    } else {
      if (cdWrap) cdWrap.classList.add('hidden');
      startBtn.classList.remove('hidden');
    }

    modal.classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
  }

  // Preview Modal
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-exam-preview]');
    if (!btn) return;
    openExamPreview(btn.getAttribute('data-open-exam-preview'));
  });

  modal.querySelectorAll('[data-close-preview]').forEach((el) =>
    el.addEventListener('click', () => {
      clearCountdown();
      modal.classList.add('hidden');
    })
  );

  startBtn.addEventListener('click', async () => {
    if (!activeExamId) return;
    startBtn.disabled = true;
    startBtn.textContent = 'Starting...';
    try {
      const res = await fetch(`/api/exams/${encodeURIComponent(activeExamId)}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ accessCode: codeInput.value.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Cannot start exam', json.message || 'Check requirements.');
        return;
      }
      window.location.href = json.data.redirectTo;
    } catch {
      toast('error', 'Network error', 'Could not start exam.');
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = 'Launch Full-Screen Exam';
    }
  });

  // Initial hydration from SSR payload + deep-link ?exam=<id>
  try {
    const initial = JSON.parse(root.getAttribute('data-initial') || '{}');
    renderData(initial);
  } catch {
    fetchExams();
  }
  const deepExamId = new URLSearchParams(window.location.search).get('exam');
  if (deepExamId) {
    openExamPreview(deepExamId);
  }
})();
