/**
 * Candidate Mistakes Analyser — Weak Syllabus Nodes + Simple Attempt Analytics
 */
(function () {
  'use strict';

  const root = document.getElementById('ma-root');
  if (!root) return;

  const nodesListEl = document.getElementById('ma-nodes-list');
  const diffListEl = document.getElementById('ma-diff-list');
  const mistakesListEl = document.getElementById('ma-mistakes-list');
  const explorerSection = document.getElementById('ma-explorer-section');
  const pageInfoEl = document.getElementById('ma-page-info');
  const prevBtn = document.getElementById('ma-prev');
  const nextBtn = document.getElementById('ma-next');

  const globalExamTypeSelect = document.getElementById('ma-global-exam-type');
  const rangeSelect = document.getElementById('ma-range-select');
  const searchInput = document.getElementById('ma-search');
  const nodeFilter = document.getElementById('ma-node-filter');
  const examFilter = document.getElementById('ma-exam-filter');
  const typeFilter = document.getElementById('ma-type-filter');
  const diffFilter = document.getElementById('ma-diff-filter');
  const qTypeFilter = document.getElementById('ma-qtype-filter');
  const speedFilter = document.getElementById('ma-speed-filter');
  const pyqFilter = document.getElementById('ma-pyq-filter');
  const sortSelect = document.getElementById('ma-sort');
  const resetBtn = document.getElementById('ma-reset');
  const activeChipsEl = document.getElementById('ma-active-chips');

  const state = {
    examType: 'all',
    range: 'all',
    page: 1,
    limit: 10,
    search: '',
    node: 'all',
    examId: 'all',
    mistakeType: 'all',
    difficulty: 'all',
    questionType: 'all',
    timeBehavior: 'all',
    pyqOnly: 'all',
    sort: 'recent',
  };

  let filtersPopulated = false;
  let nodeViewMode = 'topics';
  let latestNodeStats = [];
  let latestNodeGroups = [];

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

  function populateFilterSelects(filterOptions, force = false) {
    if ((filtersPopulated && !force) || !filterOptions) return;
    filtersPopulated = true;

    const curNode = nodeFilter.value;
    const curExam = examFilter.value;
    nodeFilter.innerHTML = '<option value="all">All Syllabus Nodes</option>';
    examFilter.innerHTML = '<option value="all">All Exams</option>';

    (filterOptions.nodes || []).forEach((node) => {
      const opt = document.createElement('option');
      opt.value = node;
      opt.textContent = node;
      nodeFilter.appendChild(opt);
    });

    (filterOptions.exams || []).forEach((ex) => {
      const opt = document.createElement('option');
      opt.value = ex.id;
      opt.textContent = ex.title;
      examFilter.appendChild(opt);
    });

    if (force) {
      nodeFilter.value = Array.from(nodeFilter.options).some((o) => o.value === curNode) ? curNode : 'all';
      examFilter.value = Array.from(examFilter.options).some((o) => o.value === curExam) ? curExam : 'all';
      state.node = nodeFilter.value;
      state.examId = examFilter.value;
    }
  }

  function nodeRowHtml(n, showBreadcrumb) {
    const badgeClass =
      n.status === 'weak'
        ? 'bg-rose-50 text-rose-700 ring-rose-200'
        : n.status === 'average'
        ? 'bg-amber-50 text-amber-700 ring-amber-200'
        : 'bg-emerald-50 text-emerald-700 ring-emerald-200';
    const badgeLabel = n.status === 'weak' ? 'Weak' : n.status === 'average' ? 'Needs Work' : 'Strong';
    const barColor =
      n.status === 'weak'
        ? 'bg-gradient-to-r from-indigo-500 via-violet-500 to-rose-500'
        : n.status === 'average'
        ? 'bg-gradient-to-r from-amber-400 to-orange-500'
        : 'bg-gradient-to-r from-emerald-500 to-teal-500';
    const isSelected = state.node === n.node;

    return `
      <button
        type="button"
        data-pick-node="${escapeHtml(n.node)}"
        class="w-full text-left px-5 py-4 hover:bg-slate-50 transition space-y-2.5 ${isSelected ? 'bg-indigo-50/60' : ''}"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs sm:text-sm font-bold text-slate-900 truncate">${escapeHtml(n.node)}</span>
            </div>
            ${
              showBreadcrumb && n.parentPath
                ? `<p class="text-[11px] text-slate-400 truncate">${escapeHtml(n.parentPath)}</p>`
                : ''
            }
            <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 tabular-nums">
              <span>Faced: <strong class="text-slate-800">${n.faced}</strong></span>
              <span class="text-emerald-600 font-medium">✓ ${n.correct}</span>
              <span class="text-rose-600 font-medium">✗ ${n.wrong}</span>
              <span class="text-slate-400">– ${n.unattempted}</span>
              <span>Lost: <strong class="text-rose-600">${n.marksLost}m</strong></span>
            </div>
          </div>
          <span class="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ring-1 ${badgeClass}">${badgeLabel}</span>
        </div>

        <div class="flex items-center gap-3">
          <div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full rounded-full ${barColor}" style="width: ${n.accuracy}%"></div>
          </div>
          <div class="text-right shrink-0">
            <span class="text-xs font-bold text-slate-900 tabular-nums block leading-tight">${n.accuracy}%</span>
            <span class="text-[10px] text-slate-400 block leading-tight">Accuracy</span>
          </div>
        </div>
      </button>
    `;
  }

  function renderNodes(nodeStats, nodeGroups) {
    latestNodeStats = nodeStats || [];
    latestNodeGroups = nodeGroups || [];

    if (latestNodeStats.length === 0) {
      nodesListEl.innerHTML =
        '<div class="p-8 text-center text-xs text-slate-500">No released exam attempts to analyze yet.</div>';
      return;
    }

    if (nodeViewMode === 'grouped' && latestNodeGroups.length > 0) {
      nodesListEl.innerHTML = latestNodeGroups
        .map((g) => {
          const gColor =
            g.status === 'weak' ? 'text-rose-600' : g.status === 'average' ? 'text-amber-600' : 'text-emerald-600';
          return `
            <div class="bg-white">
              <div class="px-5 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                <span class="font-bold text-slate-700 truncate">${escapeHtml(g.group)}</span>
                <span class="font-semibold tabular-nums ${gColor}">${g.accuracy}% (${g.correct}/${g.faced} · -${g.marksLost}m)</span>
              </div>
              <div class="divide-y divide-slate-100">
                ${(g.children || []).map((child) => nodeRowHtml(child, false)).join('')}
              </div>
            </div>
          `;
        })
        .join('');
      return;
    }

    nodesListEl.innerHTML = latestNodeStats.map((n) => nodeRowHtml(n, true)).join('');
  }

  function renderDifficulty(diffStats) {
    if (!diffStats || diffStats.length === 0) return;
    diffListEl.innerHTML = diffStats
      .map((d) => {
        const label = d.difficulty.charAt(0).toUpperCase() + d.difficulty.slice(1);
        const barColor =
          d.difficulty === 'easy' ? 'bg-emerald-500' : d.difficulty === 'medium' ? 'bg-amber-500' : 'bg-rose-500';
        return `
          <div class="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-1.5">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold text-slate-800">${label}</span>
              <span class="font-bold text-slate-900 tabular-nums">${d.accuracy}%</span>
            </div>
            <div class="h-1.5 rounded-full bg-slate-200 overflow-hidden">
              <div class="h-full rounded-full ${barColor}" style="width: ${d.accuracy}%"></div>
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
              <span>${d.correct}/${d.faced} correct (${d.wrong} wrong, ${d.unattempted} skip)</span>
              <span class="font-semibold text-rose-600">-${d.marksLost}m</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function formatCandidateAndCorrect(m) {
    let yourAns = 'Skipped';
    let correctAns = '';

    if (m.type === 'numerical') {
      yourAns = m.numericAnswer !== null && m.numericAnswer !== undefined ? String(m.numericAnswer) : 'Skipped';
      correctAns =
        m.correctAnswer?.numericValue !== undefined && m.correctAnswer?.numericValue !== null
          ? `${m.correctAnswer.numericValue}${m.correctAnswer.numericTolerance ? ` (±${m.correctAnswer.numericTolerance})` : ''}`
          : '—';
    } else if (m.type === 'short_answer') {
      yourAns = m.textAnswer ? escapeHtml(m.textAnswer) : 'Skipped';
      correctAns = escapeHtml((m.correctAnswer?.textAnswers || []).join(' / ') || '—');
    } else {
      yourAns = m.selectedOptionKeys && m.selectedOptionKeys.length > 0 ? m.selectedOptionKeys.join(', ') : 'Skipped';
      const corrKeys = (m.options || []).filter((o) => o.isCorrect).map((o) => o.key);
      correctAns = corrKeys.join(', ') || (m.correctAnswer?.optionKeys || []).join(', ') || '—';
    }

    return { yourAns, correctAns };
  }

  function renderMistakes(mistakes, pagination) {
    if (!mistakes || mistakes.length === 0) {
      mistakesListEl.innerHTML = `
        <div class="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
          <p class="text-sm font-semibold text-slate-800">No mistakes matching these filters</p>
          <p class="text-xs text-slate-500">Great job—or try clearing your filters to view other questions.</p>
        </div>
      `;
    } else {
      mistakesListEl.innerHTML = mistakes
        .map((m, idx) => {
          const isWrong = m.mistakeType === 'wrong';
          const statusBadge = isWrong
            ? '<span class="rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">Wrong</span>'
            : '<span class="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">Skipped</span>';

          const { yourAns, correctAns } = formatCandidateAndCorrect(m);
          const tagsHtml = (m.syllabusTags || [])
            .map((t) => `<span class="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">${escapeHtml(t)}</span>`)
            .join('');

          const optionsHtml =
            m.options && m.options.length > 0
              ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2">${m.options
                  .map((o) => {
                    const picked = (m.selectedOptionKeys || []).includes(o.key);
                    const cls = o.isCorrect
                      ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900'
                      : picked
                      ? 'border-rose-300 bg-rose-50/70 text-rose-900'
                      : 'border-slate-200 bg-white text-slate-700';
                    return `<div class="rounded-lg border px-2.5 py-1.5 text-xs flex items-start gap-2 ${cls}"><span class="font-bold shrink-0">${escapeHtml(o.key)}.</span><div class="min-w-0">${o.textHtml}</div></div>`;
                  })
                  .join('')}</div>`
              : '';

          return `
            <div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${statusBadge}
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 capitalize">${escapeHtml(m.difficulty)}</span>
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">${escapeHtml(m.examTitle)}</span>
                  ${tagsHtml}
                </div>
                <div class="flex items-center gap-3 text-[11px] text-slate-500 tabular-nums">
                  <span>Time: <strong>${escapeHtml(formatDuration(m.timeSpentSeconds))}</strong></span>
                  <span class="font-semibold text-rose-600">Lost: ${m.marksLost}m</span>
                </div>
              </div>

              <div class="text-sm text-slate-900 leading-relaxed">${m.stemHtml}</div>

              ${optionsHtml}

              <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                <div class="flex flex-wrap items-center gap-4">
                  <span>Your Answer: <strong class="${isWrong ? 'text-rose-700' : 'text-amber-700'}">${yourAns}</strong></span>
                  <span>Correct Answer: <strong class="text-emerald-700">${correctAns}</strong></span>
                </div>

                <div class="flex items-center gap-2">
                  ${
                    m.explanationHtml
                      ? `<button type="button" data-toggle-expl="${idx}" class="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Explanation</button>`
                      : ''
                  }
                  <a href="/exams/attempts/${escapeHtml(m.attemptId)}/result" class="text-[11px] font-semibold text-indigo-600 hover:underline">Full Report →</a>
                </div>
              </div>

              ${
                m.explanationHtml
                  ? `<div id="ma-expl-${idx}" class="hidden rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">${m.explanationHtml}</div>`
                  : ''
              }
            </div>
          `;
        })
        .join('');
    }

    const pag = pagination || { page: 1, limit: 10, total: 0, totalPages: 1 };
    const from = pag.total === 0 ? 0 : (pag.page - 1) * pag.limit + 1;
    const to = Math.min(pag.total, pag.page * pag.limit);
    pageInfoEl.textContent = `Showing ${from}–${to} of ${pag.total} mistakes · Page ${pag.page} of ${pag.totalPages}`;
    prevBtn.disabled = pag.page <= 1;
    nextBtn.disabled = pag.page >= pag.totalPages;
  }

  function updateKpis(summary) {
    if (!summary) return;
    const accEl = document.getElementById('ma-kpi-acc');
    const facedEl = document.getElementById('ma-kpi-faced');
    const wrongEl = document.getElementById('ma-kpi-wrong');
    const negEl = document.getElementById('ma-kpi-neg');
    const skipEl = document.getElementById('ma-kpi-skip');
    const lostEl = document.getElementById('ma-kpi-lost');
    const weakEl = document.getElementById('ma-kpi-weak');
    if (accEl) accEl.textContent = `${summary.overallAccuracy || 0}%`;
    if (facedEl) facedEl.textContent = `${summary.correctCount || 0} / ${summary.totalQuestionsFaced || 0} correct`;
    if (wrongEl) wrongEl.textContent = String(summary.wrongCount || 0);
    if (negEl) negEl.textContent = `-${summary.negativeMarksLost || 0} negative marks`;
    if (skipEl) skipEl.textContent = String(summary.unattemptedCount || 0);
    if (lostEl) lostEl.textContent = `${summary.totalMarksLost || 0} marks missed`;
    if (weakEl) weakEl.textContent = String(summary.weakNodesCount || 0);
  }

  function renderActiveChips() {
    if (!activeChipsEl) return;
    const chips = [];
    if (state.node !== 'all') chips.push({ key: 'node', label: `Topic: ${state.node}` });
    if (state.examId !== 'all') {
      const exTitle = examFilter.options[examFilter.selectedIndex]?.textContent || 'Exam';
      chips.push({ key: 'examId', label: `Exam: ${exTitle}` });
    }
    if (state.mistakeType !== 'all') chips.push({ key: 'mistakeType', label: state.mistakeType === 'wrong' ? 'Wrong Only' : 'Skipped Only' });
    if (state.difficulty !== 'all') chips.push({ key: 'difficulty', label: `Difficulty: ${state.difficulty}` });
    if (state.questionType !== 'all') chips.push({ key: 'questionType', label: `Type: ${state.questionType}` });
    if (state.timeBehavior !== 'all') chips.push({ key: 'timeBehavior', label: `Speed: ${state.timeBehavior}` });
    if (state.pyqOnly !== 'all') chips.push({ key: 'pyqOnly', label: state.pyqOnly === 'pyq' ? 'PYQ Only' : 'Non-PYQ' });
    if (state.search) chips.push({ key: 'search', label: `"${state.search}"` });

    if (chips.length === 0) {
      activeChipsEl.classList.add('hidden');
      activeChipsEl.classList.remove('flex');
      activeChipsEl.innerHTML = '';
      return;
    }

    activeChipsEl.classList.remove('hidden');
    activeChipsEl.classList.add('flex');
    activeChipsEl.innerHTML = chips
      .map(
        (c) => `<button type="button" data-clear-chip="${escapeHtml(c.key)}" class="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100">${escapeHtml(c.label)} <span aria-hidden="true">×</span></button>`
      )
      .join('');
  }

  function renderAll(data, refreshFilters = false) {
    updateKpis(data.summary);
    populateFilterSelects(data.filterOptions, refreshFilters);
    renderActiveChips();
    renderNodes(data.nodeStats, data.nodeGroups);
    renderDifficulty(data.difficultyStats);
    renderMistakes(data.mistakes, data.pagination);
    if (window.lucide) window.lucide.createIcons();
  }

  async function fetchAnalytics(refreshFilters = false) {
    const params = new URLSearchParams({
      examType: state.examType,
      range: state.range,
      page: String(state.page),
      limit: String(state.limit),
      node: state.node,
      examId: state.examId,
      mistakeType: state.mistakeType,
      difficulty: state.difficulty,
      questionType: state.questionType,
      timeBehavior: state.timeBehavior,
      pyqOnly: state.pyqOnly,
      sort: state.sort,
    });
    if (state.search) params.set('search', state.search);

    mistakesListEl.classList.add('opacity-60');
    try {
      const res = await fetch(`/api/mistakes?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json.data) {
        renderAll(json.data, refreshFilters);
      }
    } finally {
      mistakesListEl.classList.remove('opacity-60');
    }
  }

  if (globalExamTypeSelect) {
    globalExamTypeSelect.addEventListener('change', () => {
      state.examType = globalExamTypeSelect.value;
      state.page = 1;
      fetchAnalytics(true);
    });
  }

  if (rangeSelect) {
    rangeSelect.addEventListener('change', () => {
      state.range = rangeSelect.value;
      state.page = 1;
      fetchAnalytics(true);
    });
  }

  // Events
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = searchInput.value.trim();
      state.page = 1;
      fetchAnalytics();
    }, 250);
  });

  [
    [nodeFilter, 'node'],
    [examFilter, 'examId'],
    [typeFilter, 'mistakeType'],
    [diffFilter, 'difficulty'],
    [qTypeFilter, 'questionType'],
    [speedFilter, 'timeBehavior'],
    [pyqFilter, 'pyqOnly'],
    [sortSelect, 'sort'],
  ].filter(([el]) => Boolean(el)).forEach(([el, key]) => {
    el.addEventListener('change', () => {
      state[key] = el.value;
      state.page = 1;
      fetchAnalytics();
    });
  });

  if (activeChipsEl) {
    activeChipsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clear-chip]');
      if (!btn) return;
      const key = btn.getAttribute('data-clear-chip');
      if (key === 'search') {
        state.search = '';
        searchInput.value = '';
      } else {
        state[key] = 'all';
        const elMap = {
          node: nodeFilter,
          examId: examFilter,
          mistakeType: typeFilter,
          difficulty: diffFilter,
          questionType: qTypeFilter,
          timeBehavior: speedFilter,
          pyqOnly: pyqFilter,
        };
        if (elMap[key]) elMap[key].value = 'all';
      }
      state.page = 1;
      fetchAnalytics();
    });
  }

  resetBtn.addEventListener('click', () => {
    state.page = 1;
    state.search = '';
    state.node = 'all';
    state.examId = 'all';
    state.mistakeType = 'all';
    state.difficulty = 'all';
    state.questionType = 'all';
    state.timeBehavior = 'all';
    state.pyqOnly = 'all';
    state.sort = 'recent';
    searchInput.value = '';
    nodeFilter.value = 'all';
    examFilter.value = 'all';
    typeFilter.value = 'all';
    diffFilter.value = 'all';
    if (qTypeFilter) qTypeFilter.value = 'all';
    if (speedFilter) speedFilter.value = 'all';
    if (pyqFilter) pyqFilter.value = 'all';
    sortSelect.value = 'recent';
    fetchAnalytics();
  });

  root.querySelectorAll('.ma-node-view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      nodeViewMode = btn.getAttribute('data-node-view') || 'topics';
      root.querySelectorAll('.ma-node-view-btn').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('bg-white', active);
        b.classList.toggle('font-semibold', active);
        b.classList.toggle('text-slate-900', active);
        b.classList.toggle('shadow-2xs', active);
        b.classList.toggle('font-medium', !active);
        b.classList.toggle('text-slate-600', !active);
      });
      renderNodes(latestNodeStats, latestNodeGroups);
    });
  });

  function switchMaTab(tabName) {
    root.querySelectorAll('.ma-tab-btn').forEach((btn) => {
      const active = btn.getAttribute('data-ma-tab') === tabName;
      btn.classList.toggle('border-indigo-600', active);
      btn.classList.toggle('text-indigo-600', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('border-transparent', !active);
      btn.classList.toggle('text-slate-500', !active);
      btn.classList.toggle('font-medium', !active);
    });
    root.querySelectorAll('[data-ma-panel]').forEach((panel) => {
      panel.classList.toggle('hidden', panel.getAttribute('data-ma-panel') !== tabName);
    });
  }

  root.querySelectorAll('.ma-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchMaTab(btn.getAttribute('data-ma-tab')));
  });

  nodesListEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-node]');
    if (!btn) return;
    const node = btn.getAttribute('data-pick-node');
    state.node = state.node === node ? 'all' : node;
    nodeFilter.value = state.node;
    state.page = 1;
    fetchAnalytics();
    if (state.node !== 'all') {
      switchMaTab('mistakes');
    }
  });

  mistakesListEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-expl]');
    if (!btn) return;
    const el = document.getElementById(`ma-expl-${btn.getAttribute('data-toggle-expl')}`);
    if (el) el.classList.toggle('hidden');
  });

  prevBtn.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      fetchAnalytics();
    }
  });
  nextBtn.addEventListener('click', () => {
    state.page += 1;
    fetchAnalytics();
  });

  try {
    const initial = JSON.parse(root.getAttribute('data-initial') || '{}');
    renderAll(initial);
  } catch {
    fetchAnalytics();
  }
})();
