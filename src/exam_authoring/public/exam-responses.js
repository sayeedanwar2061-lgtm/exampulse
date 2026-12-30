(() => {
  'use strict';

  const root = document.getElementById('exam-responses-root');
  if (!root) return;

  const examId = root.dataset.examId || '';
  const initialEl = document.getElementById('er-initial-data');
  let state = {
    exam: {},
    stats: {},
    attempts: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
    filters: { q: '', status: 'all', passed: 'all', sort: 'recent', page: 1 },
  };

  if (initialEl) {
    try {
      const parsed = JSON.parse(initialEl.textContent || '{}');
      state.exam = parsed.exam || {};
      state.stats = parsed.stats || {};
      state.attempts = parsed.attempts || [];
      state.pagination = parsed.pagination || state.pagination;
    } catch (_) {}
  }

  const els = {
    title: document.getElementById('er-exam-title'),
    meta: document.getElementById('er-exam-meta'),
    kpiTotal: document.getElementById('er-kpi-total'),
    kpiSub: document.getElementById('er-kpi-sub'),
    kpiPassRate: document.getElementById('er-kpi-passrate'),
    kpiPassed: document.getElementById('er-kpi-passed'),
    kpiAvg: document.getElementById('er-kpi-avg'),
    kpiAvgPct: document.getElementById('er-kpi-avgpct'),
    kpiHigh: document.getElementById('er-kpi-high'),
    kpiTotalMarks: document.getElementById('er-kpi-totalmarks'),
    search: document.getElementById('er-search'),
    status: document.getElementById('er-status'),
    passed: document.getElementById('er-passed'),
    sort: document.getElementById('er-sort'),
    refreshBtn: document.getElementById('er-refresh-btn'),
    list: document.getElementById('er-list'),
    pagination: document.getElementById('er-pagination'),
    modal: document.getElementById('er-sheet-modal'),
    modalClose: document.getElementById('er-modal-close'),
    modalTitle: document.getElementById('er-modal-title'),
    modalSub: document.getElementById('er-modal-sub'),
    modalSummary: document.getElementById('er-modal-summary'),
    modalBody: document.getElementById('er-modal-body'),
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDuration(sec) {
    const s = Math.max(0, Number(sec || 0));
    const m = Math.floor(s / 60);
    const rem = Math.round(s % 60);
    if (m === 0) return `${rem}s`;
    return `${m}m ${rem}s`;
  }

  function formatDate(d) {
    if (!d) return '—';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return '—';
    return dt.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function statusBadge(status) {
    const map = {
      submitted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      auto_submitted: 'bg-amber-50 text-amber-700 border-amber-200',
      in_progress: 'bg-sky-50 text-sky-700 border-sky-200',
      abandoned: 'bg-slate-100 text-slate-600 border-slate-200',
    };
    const cls = map[status] || 'bg-slate-100 text-slate-600 border-slate-200';
    return `<span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}">${esc(String(status || '').replace('_', ' '))}</span>`;
  }

  function renderHeaderAndKpis() {
    const ex = state.exam || {};
    const st = state.stats || {};
    if (els.title) els.title.textContent = ex.title || 'Exam Responses';
    if (els.meta) {
      els.meta.textContent = `${ex.questionCount || 0} Questions · ${ex.totalMarks || 0} Total Marks · Passing ${ex.passingPercentage ?? 40}%`;
    }
    if (els.kpiTotal) els.kpiTotal.textContent = st.totalAttempts ?? 0;
    if (els.kpiSub) els.kpiSub.textContent = `${st.submittedCount ?? 0} submitted · ${st.inProgressCount ?? 0} in progress`;
    if (els.kpiPassRate) els.kpiPassRate.textContent = `${st.passRate ?? 0}%`;
    if (els.kpiPassed) els.kpiPassed.textContent = `${st.passedCount ?? 0} passed`;
    if (els.kpiAvg) els.kpiAvg.textContent = st.avgScore ?? 0;
    if (els.kpiAvgPct) els.kpiAvgPct.textContent = `${st.avgPercentage ?? 0}% average`;
    if (els.kpiHigh) els.kpiHigh.textContent = st.highestScore ?? 0;
    if (els.kpiTotalMarks) els.kpiTotalMarks.textContent = `out of ${ex.totalMarks ?? 0}`;
  }

  function renderList() {
    if (!els.list) return;
    if (!state.attempts.length) {
      els.list.innerHTML = `
        <div class="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p class="text-sm font-semibold text-slate-700">No responses match your filters</p>
          <p class="mt-1 text-xs text-slate-500">Try clearing the search or changing status/result filters.</p>
        </div>
      `;
      return;
    }

    els.list.innerHTML = state.attempts
      .map((a) => {
        const sc = a.score || {};
        const isInProg = a.status === 'in_progress';
        const passedBadge = !isInProg
          ? sc.passed
            ? '<span class="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Passed</span>'
            : '<span class="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">Failed</span>'
          : '';

        const timeLabel = isInProg
          ? `Started: ${esc(formatDate(a.startedAt))}`
          : `Submitted: ${esc(formatDate(a.submittedAt || a.startedAt))}`;
        const scoreBlock = isInProg
          ? `<div class="text-sm font-bold text-sky-700">${esc(a.answeredCount ?? 0)} / ${esc(a.questionCount || state.exam?.questionCount || 0)} <span class="text-xs font-medium text-slate-400">ans</span></div>
             <div class="text-[11px] font-medium text-slate-400">Live attempt</div>`
          : `<div class="text-base font-bold text-slate-900">${esc(sc.obtained ?? 0)} <span class="text-xs font-medium text-slate-400">/ ${esc(sc.total ?? state.exam?.totalMarks ?? 0)}</span></div>
             <div class="text-xs font-semibold ${sc.passed ? 'text-emerald-600' : 'text-slate-500'}">${esc(sc.percentage ?? 0)}%</div>`;

        return `
          <div class="rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-300">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="truncate text-sm font-bold text-slate-900">${esc(a.candidateName || 'Candidate')}</span>
                  <span class="text-xs text-slate-400">#${esc(a.attemptNumber || 1)}</span>
                  ${statusBadge(a.status)}
                  ${passedBadge}
                </div>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span class="truncate">${esc(a.candidateEmail || '')}</span>
                  <span>${timeLabel}</span>
                  <span>Time: ${esc(formatDuration(a.timeSpentSeconds))}</span>
                  ${(a.tabSwitches || 0) > 0 ? `<span class="text-amber-600">Tab switches: ${a.tabSwitches}</span>` : ''}
                </div>
              </div>

              <div class="flex items-center justify-between gap-4 sm:justify-end shrink-0">
                <div class="text-left sm:text-right">
                  ${scoreBlock}
                </div>
                ${
                  !isInProg
                    ? `<button type="button" data-open-cert-modal="${esc(a.id)}" class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100">Certificate</button>`
                    : ''
                }
                <button
                  type="button"
                  data-er-view="${esc(a.id)}"
                  class="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  View Sheet
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderPagination() {
    if (!els.pagination) return;
    const p = state.pagination || { page: 1, total: 0, totalPages: 1 };
    els.pagination.innerHTML = `
      <div class="text-xs text-slate-500">
        Showing page <span class="font-semibold text-slate-700">${p.page}</span> of <span class="font-semibold text-slate-700">${p.totalPages}</span> (${p.total} total)
      </div>
      <div class="flex items-center gap-2">
        <button type="button" data-er-page="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''} class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40">Prev</button>
        <button type="button" data-er-page="${p.page + 1}" ${p.page >= p.totalPages ? 'disabled' : ''} class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40">Next</button>
      </div>
    `;
  }

  async function fetchResponses() {
    const params = new URLSearchParams({
      search: state.filters.q,
      status: state.filters.status,
      outcome: state.filters.passed,
      sort: state.filters.sort,
      page: String(state.filters.page),
      limit: '20',
    });
    const res = await fetch(`/api/org/exams/${encodeURIComponent(examId)}/responses?${params.toString()}`);
    if (!res.ok) return;
    const json = await res.json();
    const data = json.data || json;
    state.exam = data.exam || state.exam;
    state.stats = data.stats || state.stats;
    state.attempts = data.attempts || [];
    state.pagination = data.pagination || state.pagination;
    renderHeaderAndKpis();
    renderList();
    renderPagination();
  }

  async function openAnswerSheet(attemptId) {
    if (!els.modal) return;
    els.modal.classList.remove('hidden');
    els.modal.classList.add('flex');
    document.body.classList.add('overflow-hidden');
    els.modalBody.innerHTML = '<div class="py-10 text-center text-xs text-slate-500">Loading answer sheet...</div>';
    els.modalSummary.innerHTML = '';

    try {
      const res = await fetch(`/api/org/exams/${encodeURIComponent(examId)}/responses/${encodeURIComponent(attemptId)}`);
      if (!res.ok) throw new Error('Failed to load');
      const json = await res.json();
      const data = json.data || json;

      els.modalTitle.textContent = `${data.candidateName || 'Candidate'} — Answer Sheet`;
      els.modalSub.textContent = `${data.candidateEmail || ''} · ${data.status === 'in_progress' ? 'In Progress' : formatDate(data.submittedAt)} · Time: ${formatDuration(data.timeSpentSeconds)}`;

      const sc = data.score || {};
      const resultHtml =
        data.status === 'in_progress'
          ? '<strong class="text-sky-600">In Progress</strong>'
          : `<strong class="${sc.passed ? 'text-emerald-600' : 'text-rose-600'}">${sc.passed ? 'Passed' : 'Failed'}</strong>`;
      els.modalSummary.innerHTML = `
        <div class="flex flex-wrap items-center gap-4 text-xs">
          <span>Score: <strong class="text-slate-900">${esc(sc.obtained ?? 0)} / ${esc(sc.total ?? 0)}</strong> (${esc(sc.percentage ?? 0)}%)</span>
          <span>Result: ${resultHtml}</span>
          <span>Questions: <strong class="text-slate-900">${(data.questions || []).length}</strong></span>
          ${
            data.status !== 'in_progress'
              ? `<span class="tabular-nums"><strong class="text-emerald-600">${sc.correctCount ?? 0}✓</strong> · <strong class="text-rose-600">${sc.incorrectCount ?? 0}✗</strong> · <strong class="text-slate-500">${sc.unattemptedCount ?? 0}–</strong></span>`
              : ''
          }
        </div>
      `;

      els.modalBody.innerHTML = (data.questions || [])
        .map((q) => {
          const hasAttempt =
            (Array.isArray(q.selectedOptionKeys) && q.selectedOptionKeys.length > 0) ||
            (q.numericAnswer !== null && q.numericAnswer !== undefined) ||
            Boolean(String(q.textAnswer || '').trim());

          const badge =
            q.isCorrect === true
              ? '<span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Correct</span>'
              : q.isCorrect === false
                ? '<span class="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">Incorrect</span>'
                : hasAttempt
                  ? '<span class="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">Answered</span>'
                  : '<span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Skipped</span>';

          const candAnsDisplay =
            q.numericAnswer !== null && q.numericAnswer !== undefined
              ? String(q.numericAnswer)
              : String(q.textAnswer || '').trim() || '—';
          const correctAnsDisplay =
            q.type === 'numerical'
              ? q.correctAnswer?.numericValue ?? '—'
              : Array.isArray(q.correctAnswer?.textAnswers) && q.correctAnswer.textAnswers.length
                ? q.correctAnswer.textAnswers.join(' | ')
                : '—';

          const optsHtml = (q.options || []).length
            ? `<div class="mt-2 space-y-1.5">${q.options
                .map((opt) => {
                  const isSel = (q.selectedOptionKeys || []).includes(opt.key);
                  const isCorr = Boolean(opt.isCorrect);
                  let cls = 'border-slate-200 bg-white text-slate-700';
                  if (isCorr) cls = 'border-emerald-300 bg-emerald-50 text-emerald-900';
                  else if (isSel && !isCorr) cls = 'border-rose-300 bg-rose-50 text-rose-900';
                  return `
                    <div class="flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${cls}">
                      <div><strong class="mr-1.5">${esc(opt.key)}.</strong>${opt.textHtml || ''}</div>
                      <div class="shrink-0 text-[11px] font-semibold whitespace-nowrap">
                        ${isSel ? '<span class="mr-1.5 text-indigo-700">[Selected]</span>' : ''}
                        ${isCorr ? '<span class="text-emerald-700">[Correct]</span>' : ''}
                      </div>
                    </div>
                  `;
                })
                .join('')}</div>`
            : `<div class="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-1">
                <div>Candidate Answer: <strong>${esc(candAnsDisplay)}</strong></div>
                <div class="text-emerald-700">Correct Answer: <strong>${esc(correctAnsDisplay)}</strong></div>
              </div>`;

          const explHtml = q.explanationHtml
            ? `<div class="mt-2.5 rounded-lg border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-xs text-slate-700"><strong class="text-indigo-900 block mb-0.5">Explanation</strong>${q.explanationHtml}</div>`
            : '';

          return `
            <div class="rounded-xl border border-slate-200 p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span>Q${q.index}</span>
                  <span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-600">${esc(q.difficulty || 'medium')}</span>
                  ${badge}
                </div>
                <div class="text-xs font-semibold text-slate-600">Marks: ${esc(q.marksAwarded ?? 0)} / ${esc(q.marks ?? 0)} · Time: ${esc(formatDuration(q.timeSpentSeconds))}</div>
              </div>
              <div class="prose prose-sm mt-2 max-w-none text-slate-800">${q.stemHtml || ''}</div>
              ${optsHtml}
              ${explHtml}
            </div>
          `;
        })
        .join('');
      if (window.lucide) window.lucide.createIcons();
    } catch (_) {
      els.modalBody.innerHTML = '<div class="py-10 text-center text-xs text-rose-600">Could not load candidate answer sheet.</div>';
    }
  }

  function closeModal() {
    if (!els.modal) return;
    els.modal.classList.add('hidden');
    els.modal.classList.remove('flex');
    document.body.classList.remove('overflow-hidden');
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.modal && !els.modal.classList.contains('hidden')) {
      closeModal();
    }
  });

  let searchTimer = null;
  els.search?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.q = els.search.value.trim();
      state.filters.page = 1;
      fetchResponses();
    }, 250);
  });

  els.status?.addEventListener('change', () => {
    state.filters.status = els.status.value;
    state.filters.page = 1;
    fetchResponses();
  });

  els.passed?.addEventListener('change', () => {
    state.filters.passed = els.passed.value;
    state.filters.page = 1;
    fetchResponses();
  });

  els.sort?.addEventListener('change', () => {
    state.filters.sort = els.sort.value;
    state.filters.page = 1;
    fetchResponses();
  });

  els.refreshBtn?.addEventListener('click', fetchResponses);
  els.modalClose?.addEventListener('click', closeModal);
  els.modal?.addEventListener('click', (e) => {
    if (e.target === els.modal) closeModal();
  });

  root.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('[data-er-view]');
    if (viewBtn) {
      openAnswerSheet(viewBtn.getAttribute('data-er-view'));
      return;
    }
    const pageBtn = e.target.closest('[data-er-page]');
    if (pageBtn && !pageBtn.disabled) {
      const nextPage = Number(pageBtn.getAttribute('data-er-page'));
      if (nextPage >= 1) {
        state.filters.page = nextPage;
        fetchResponses();
      }
    }
  });

  renderHeaderAndKpis();
  renderList();
  renderPagination();
})();
