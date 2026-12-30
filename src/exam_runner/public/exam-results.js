/**
 * Candidate Results Tab — Filtered & Paginated Submissions
 */
(function () {
  'use strict';

  const root = document.getElementById('ex-results-root');
  if (!root) return;

  const listEl = document.getElementById('res-list');
  const pageInfoEl = document.getElementById('res-page-info');
  const prevBtn = document.getElementById('res-prev');
  const nextBtn = document.getElementById('res-next');

  const searchInput = document.getElementById('res-search');
  const outcomePills = Array.from(document.querySelectorAll('[data-outcome-pill]'));
  const typeSelect = document.getElementById('res-type');
  const sortSelect = document.getElementById('res-sort');
  const resetBtn = document.getElementById('res-reset');

  const kpiTotal = document.getElementById('res-kpi-total');
  const kpiPassed = document.getElementById('res-kpi-passed');
  const kpiAvg = document.getElementById('res-kpi-avg');
  const kpiBest = document.getElementById('res-kpi-best');

  const state = {
    page: 1,
    limit: 10,
    search: '',
    outcome: 'all',
    examType: 'all',
    sort: 'recent',
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDuration(sec) {
    const s = Math.max(0, Number(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
  }

  function formatShortMonthDay(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function shortExamType(t) {
    const map = { scheduled: 'SCHED', mock: 'MOCK', practice: 'PRAC' };
    return map[String(t || '').toLowerCase()] || String(t || '').toUpperCase();
  }

  function renderData(data) {
    const results = data.results || [];
    const stats = data.stats || {};
    const pag = data.pagination || { page: 1, limit: 10, total: results.length, totalPages: 1 };

    if (kpiTotal) kpiTotal.textContent = String(stats.totalSubmitted ?? 0);
    if (kpiPassed) kpiPassed.textContent = String(stats.passedCount ?? 0);
    if (kpiAvg) kpiAvg.textContent = `${stats.avgPercentage ?? 0}%`;
    if (kpiBest) kpiBest.textContent = `${stats.bestPercentage ?? 0}%`;

    if (results.length === 0) {
      listEl.innerHTML = `
        <div class="p-12 text-center space-y-2">
          <div class="mx-auto flex size-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <i data-lucide="award" class="size-6"></i>
          </div>
          <p class="text-sm font-semibold text-slate-800">No exam results found</p>
          <p class="text-xs text-slate-500">Complete an exam or adjust your filters to see your results here.</p>
          <div class="pt-2">
            <a href="/exams" class="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
              Explore Exams
            </a>
          </div>
        </div>
      `;
    } else {
      listEl.innerHTML = results
        .map((r) => {
          const isPassed = r.outcome === 'passed';
          const leftAccent = isPassed ? 'border-l-4 border-l-emerald-500' : 'border-l-4 border-l-transparent';

          let outcomeBadge = '';
          if (r.outcome === 'pending') {
            outcomeBadge = '<span class="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-700 ring-1 ring-amber-200/80">Pending</span>';
          } else if (isPassed) {
            outcomeBadge = '<span class="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 ring-1 ring-emerald-200/80">Passed</span>';
          } else {
            outcomeBadge = '<span class="rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700 ring-1 ring-rose-200/80">Not Passed</span>';
          }

          const pctTextColor = isPassed ? 'text-emerald-600' : 'text-rose-600';
          const scoreHtml = r.showScore && r.score
            ? `
              <div class="w-16 sm:w-20 text-right tabular-nums">
                <p class="text-xs sm:text-sm font-bold ${pctTextColor}">${r.score.percentage}%</p>
                <p class="text-[11px] font-medium text-slate-500">${r.score.obtained}/${r.score.total}</p>
              </div>
            `
            : '<div class="w-16 sm:w-20 text-right text-[11px] text-slate-400">Hidden</div>';

          const totalSec = Math.max(0, Number(r.timeSpentSeconds || 0));
          const mins = Math.floor(totalSec / 60);
          const secs = totalSec % 60;

          return `
            <a
              href="/exams/attempts/${escapeHtml(r.id)}/result"
              class="${leftAccent} px-3.5 sm:px-5 py-3.5 grid grid-cols-[1fr_auto_auto_32px] items-center gap-3 hover:bg-slate-50/80 transition"
            >
              <div class="min-w-0 space-y-1.5">
                <p class="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">${escapeHtml(r.examTitle)}</p>
                <div class="flex flex-wrap items-center gap-1.5">
                  ${outcomeBadge}
                  <span class="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700 ring-1 ring-indigo-200/70">${escapeHtml(shortExamType(r.examType))}</span>
                  ${r.certificateEligible ? `<button type="button" data-open-cert-modal="${escapeHtml(r.id)}" class="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800 ring-1 ring-amber-200/80 hover:bg-amber-100 transition">Certificate</button>` : ''}
                  <span class="text-[11px] font-medium text-slate-400 tabular-nums">${escapeHtml(formatShortMonthDay(r.submittedAt))}</span>
                </div>
              </div>

              ${scoreHtml}

              <div class="w-12 sm:w-16 text-right tabular-nums">
                <p class="text-xs sm:text-sm font-bold text-slate-800">${mins}m</p>
                <p class="text-[11px] font-medium text-slate-400">${secs}s</p>
              </div>

              <span class="flex size-8 items-center justify-center rounded-full bg-slate-900 text-white shadow-xs shrink-0">
                <i data-lucide="arrow-right" class="size-4"></i>
              </span>
            </a>
          `;
        })
        .join('');
    }

    const from = pag.total === 0 ? 0 : (pag.page - 1) * pag.limit + 1;
    const to = Math.min(pag.total, pag.page * pag.limit);
    pageInfoEl.textContent = `Showing ${from}–${to} of ${pag.total} results · Page ${pag.page} of ${pag.totalPages}`;
    prevBtn.disabled = pag.page <= 1;
    nextBtn.disabled = pag.page >= pag.totalPages;

    if (window.lucide) window.lucide.createIcons();
  }

  async function fetchResults() {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      outcome: state.outcome,
      examType: state.examType,
      sort: state.sort,
    });
    if (state.search) params.set('search', state.search);

    listEl.classList.add('opacity-60');
    try {
      const res = await fetch(`/api/exams/results?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json.data) {
        renderData(json.data);
      }
    } finally {
      listEl.classList.remove('opacity-60');
    }
  }

  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = searchInput.value.trim();
      state.page = 1;
      fetchResults();
    }, 250);
  });

  function syncOutcomePills() {
    outcomePills.forEach((btn) => {
      const active = btn.getAttribute('data-outcome-pill') === state.outcome;
      btn.classList.toggle('bg-slate-900', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('shadow-2xs', active);
      btn.classList.toggle('text-slate-600', !active);
      btn.classList.toggle('font-medium', !active);
    });
  }

  outcomePills.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.outcome = btn.getAttribute('data-outcome-pill') || 'all';
      state.page = 1;
      syncOutcomePills();
      fetchResults();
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
      fetchResults();
    });
  });

  resetBtn.addEventListener('click', () => {
    state.page = 1;
    state.search = '';
    state.outcome = 'all';
    state.examType = 'all';
    state.sort = 'recent';
    searchInput.value = '';
    syncOutcomePills();
    if (typeSelect) typeSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'recent';
    fetchResults();
  });

  prevBtn.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      fetchResults();
    }
  });
  nextBtn.addEventListener('click', () => {
    state.page += 1;
    fetchResults();
  });

  try {
    const initial = JSON.parse(root.getAttribute('data-initial') || '{}');
    renderData(initial);
  } catch {
    fetchResults();
  }
})();
