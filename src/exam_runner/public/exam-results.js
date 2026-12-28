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
  const outcomeSelect = document.getElementById('res-outcome');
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
          let outcomeBadge = '';
          if (r.outcome === 'pending') {
            outcomeBadge = '<span class="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">Pending Release</span>';
          } else if (r.outcome === 'passed') {
            outcomeBadge = '<span class="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">Passed</span>';
          } else {
            outcomeBadge = '<span class="rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">Not Passed</span>';
          }

          const scoreHtml = r.showScore && r.score
            ? `
              <div class="text-right min-w-[110px]">
                <p class="text-sm font-bold text-slate-900 tabular-nums">${r.score.obtained} / ${r.score.total}</p>
                <div class="mt-1 flex items-center justify-end gap-2">
                  <div class="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div class="h-full rounded-full ${r.outcome === 'passed' ? 'bg-emerald-500' : 'bg-rose-500'}" style="width: ${Math.max(0, Math.min(100, r.score.percentage || 0))}%"></div>
                  </div>
                  <span class="text-[11px] font-semibold text-slate-600 tabular-nums">${r.score.percentage}%</span>
                </div>
              </div>
            `
            : '<span class="text-xs font-medium text-slate-400">Score hidden</span>';

          return `
            <div class="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60 transition">
              <div class="min-w-0 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  ${outcomeBadge}
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 uppercase">${escapeHtml(r.examType)}</span>
                  <span class="text-[11px] text-slate-400">Attempt #${r.attemptNumber}</span>
                </div>
                <p class="text-sm font-bold text-slate-900 truncate">${escapeHtml(r.examTitle)}</p>
                <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span class="inline-flex items-center gap-1">
                    by ${escapeHtml(r.organization?.name || 'Organization')}
                    ${
                      r.organization?.isVerified
                        ? '<i data-lucide="badge-check" class="size-3.5 text-sky-500 inline-block"></i>'
                        : ''
                    }
                  </span>
                  <span>Submitted: ${r.submittedAt ? escapeHtml(new Date(r.submittedAt).toLocaleString()) : '—'}</span>
                  <span>Time: ${escapeHtml(formatDuration(r.timeSpentSeconds))}</span>
                </div>
              </div>

              <div class="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                ${scoreHtml}
                <a
                  href="/exams/attempts/${escapeHtml(r.id)}/result"
                  class="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition"
                >
                  View Report
                </a>
              </div>
            </div>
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

  [
    [outcomeSelect, 'outcome'],
    [typeSelect, 'examType'],
    [sortSelect, 'sort'],
  ].forEach(([el, key]) => {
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
    outcomeSelect.value = 'all';
    typeSelect.value = 'all';
    sortSelect.value = 'recent';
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
