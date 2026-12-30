/**
 * Organization Question Bank Manager — List, Filter, Inline Preview, 1-Click Status & Bulk Visibility
 */
(function () {
  'use strict';

  const root = document.getElementById('qb-root');
  if (!root) return;

  let syllabi = [];
  try {
    syllabi = JSON.parse(root.dataset.syllabi || '[]');
  } catch {
    syllabi = [];
  }

  const state = {
    scope: 'mine',
    page: 1,
    limit: 20,
    search: '',
    questionSet: '',
    syllabus: '',
    node: '',
    type: 'all',
    difficulty: 'all',
    status: '',
    pyqOnly: 'all',
    selectedIds: new Set(),
    itemsCache: new Map(),
    expandedIds: new Set(),
  };

  const listEl = document.getElementById('qb-list-container');
  const pageInfoEl = document.getElementById('qb-page-info');
  const prevBtn = document.getElementById('qb-prev-page');
  const nextBtn = document.getElementById('qb-next-page');

  const searchInput = document.getElementById('qb-filter-search');
  const setFilter = document.getElementById('qb-filter-set');
  const sylFilter = document.getElementById('qb-filter-syllabus');
  const nodeFilter = document.getElementById('qb-filter-node');
  const typeFilter = document.getElementById('qb-filter-type');
  const diffFilter = document.getElementById('qb-filter-difficulty');
  const statusFilter = document.getElementById('qb-filter-status');
  const pyqFilter = document.getElementById('qb-filter-pyq');

  const bulkBar = document.getElementById('qb-bulk-bar');
  const bulkCountEl = document.getElementById('qb-bulk-count');
  const bulkClearBtn = document.getElementById('qb-bulk-clear');
  const selectAllVisibleChk = document.getElementById('qb-select-all-visible');
  const bulkVisibilityBtn = document.getElementById('qb-bulk-visibility-btn');
  const setBanner = document.getElementById('qb-set-banner');
  const setBannerName = document.getElementById('qb-set-banner-name');
  const setVisibilityBtn = document.getElementById('qb-set-visibility-btn');

  // Share / Bulk Visibility Modal elements
  const shareModal = document.getElementById('qb-share-modal');
  const shareForm = document.getElementById('qb-share-form');
  const qsTitle = document.getElementById('qs-title');
  const qsSubtitle = document.getElementById('qs-subtitle');
  const qsId = document.getElementById('qs-id');
  const qsMode = document.getElementById('qs-mode');
  const qsVis = document.getElementById('qs-visibility');
  const qsDateWrap = document.getElementById('qs-date-wrap');
  const qsPublicAfter = document.getElementById('qs-public-after');
  const qsClearDateBtn = document.getElementById('qs-clear-date');
  const qsAppearsPreview = document.getElementById('qs-appears-preview');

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

  function toLocalDateTimeValue(date) {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  }

  function formatTypeLabel(t) {
    const map = {
      mcq_single: 'MCQ Single',
      mcq_multi: 'MCQ Multi',
      true_false: 'True / False',
      numerical: 'Numerical',
      short_answer: 'Short Answer',
    };
    return map[t] || t;
  }

  function sharingBadge(q) {
    const eff = q.sharing?.effectiveVisibility || 'private';
    const clickable = q.isOwner ? `data-action="share" data-id="${escapeHtml(q.id)}" title="Click to change visibility"` : '';
    const tag = q.isOwner ? 'button type="button"' : 'span';
    const endTag = q.isOwner ? '</button>' : '</span>';

    if (eff === 'private_until_exam') {
      const dt = q.sharing?.publicAfter ? new Date(q.sharing.publicAfter).toLocaleDateString() : 'Exam Ends';
      return `<${tag} ${clickable} class="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100">Private Until ${escapeHtml(dt)}${endTag}`;
    }
    if (eff === 'public') {
      return `<${tag} ${clickable} class="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100">Public Pool${endTag}`;
    }
    return `<${tag} ${clickable} class="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200">Private${endTag}`;
  }

  function statusBadge(q) {
    const st = q.status;
    if (!q.isOwner || st === 'archived') {
      const cls = st === 'active' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-500 ring-slate-200';
      return `<span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 capitalize ${cls}">${escapeHtml(st)}</span>`;
    }
    if (st === 'active') {
      return `<button type="button" data-action="toggle-status" data-id="${escapeHtml(q.id)}" title="Click to switch to Draft" class="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100">Active</button>`;
    }
    return `<button type="button" data-action="toggle-status" data-id="${escapeHtml(q.id)}" title="Click to activate" class="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100">Draft</button>`;
  }

  function renderInlineAnswerPreview(q) {
    let answerHtml = '';
    if (q.type === 'mcq_single' || q.type === 'mcq_multi' || q.type === 'true_false') {
      answerHtml = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">${(q.options || [])
        .map(
          (o) => `
          <div class="rounded-lg border px-2.5 py-1.5 text-xs flex items-center gap-2 ${
            o.isCorrect ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900 font-semibold' : 'border-slate-200 bg-white text-slate-600'
          }">
            <span class="font-bold">${escapeHtml(o.key)}.</span>
            <span class="truncate">${escapeHtml(o.textPlain)}</span>
          </div>
        `
        )
        .join('')}</div>`;
    } else if (q.type === 'numerical') {
      answerHtml = `<p class="text-xs text-emerald-800 font-semibold">Answer: ${q.correctAnswer?.numericValue} (±${q.correctAnswer?.numericTolerance || 0})</p>`;
    } else if (q.type === 'short_answer') {
      answerHtml = `<p class="text-xs text-emerald-800 font-semibold">Accepted: ${(q.correctAnswer?.textAnswers || []).map(escapeHtml).join(' | ')}</p>`;
    }

    const expl = q.explanationText
      ? `<p class="mt-2 text-[11px] text-slate-600"><span class="font-semibold text-slate-700">Explanation:</span> ${escapeHtml(q.explanationText)}</p>`
      : '';

    return `<div class="mt-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3">${answerHtml}${expl}</div>`;
  }

  function syncBulkBar() {
    const count = state.selectedIds.size;
    bulkCountEl.textContent = String(count);
    bulkBar.classList.toggle('hidden', count === 0);
  }

  function syncQuestionSetOptions(sets = []) {
    const current = setFilter.value;
    setFilter.innerHTML =
      '<option value="">All Exam Sets</option>' +
      sets.map((s) => `<option value="${escapeHtml(s)}" ${s === current ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
    const datalist = document.getElementById('qb-sets-datalist');
    if (datalist) {
      datalist.innerHTML = sets.map((s) => `<option value="${escapeHtml(s)}"></option>`).join('');
    }
  }

  async function refreshStats() {
    try {
      const res = await fetch('/api/org/questions/stats');
      const json = await res.json();
      if (!json.success) return;
      Object.entries(json.data).forEach(([k, v]) => {
        if (k === 'questionSets' && Array.isArray(v)) {
          syncQuestionSetOptions(v);
          return;
        }
        const el = document.getElementById(`stat-${k}`);
        if (el) el.textContent = String(v);
      });
    } catch {
      // non-fatal
    }
  }

  async function loadQuestions() {
    const params = new URLSearchParams({
      scope: state.scope,
      page: String(state.page),
      limit: String(state.limit),
      type: state.type,
      difficulty: state.difficulty,
    });
    if (state.search) params.set('search', state.search);
    if (state.questionSet) params.set('questionSet', state.questionSet);
    if (state.syllabus) params.set('syllabus', state.syllabus);
    if (state.node) params.set('node', state.node);
    if (state.status) params.set('status', state.status);
    if (state.pyqOnly && state.pyqOnly !== 'all') params.set('pyqOnly', state.pyqOnly);

    try {
      const res = await fetch(`/api/org/questions?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        listEl.innerHTML = `<div class="p-8 text-center text-sm text-rose-600">${escapeHtml(json.message || 'Failed to load')}</div>`;
        return;
      }

      const items = json.data.items || [];
      const pag = json.data.pagination;
      state.itemsCache.clear();
      items.forEach((q) => state.itemsCache.set(q.id, q));

      if (!items.length) {
        listEl.innerHTML = `
          <div class="p-12 text-center space-y-2">
            <p class="text-sm font-semibold text-slate-800">No questions match your filters</p>
            <p class="text-xs text-slate-500">Click "Add Question" or import a CSV/JSON file to build your bank.</p>
          </div>
        `;
      } else {
        listEl.innerHTML = items
          .map((q) => {
            const checked = state.selectedIds.has(q.id) ? 'checked' : '';
            const isExpanded = state.expandedIds.has(q.id);
            const syllabusTagsHtml = (q.syllabusTags || [])
              .slice(0, 4)
              .map((tag) => `<span class="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">${escapeHtml(tag)}</span>`)
              .join('');

            return `
              <div class="p-4 sm:px-5 hover:bg-slate-50/70 transition flex items-start gap-3">
                ${
                  q.isOwner
                    ? `<input type="checkbox" data-select-q="${escapeHtml(q.id)}" class="mt-1 rounded border-slate-300 text-slate-900" ${checked} />`
                    : `<span class="mt-1 w-4"></span>`
                }
                <div class="flex-1 min-w-0 space-y-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="rounded-md bg-slate-900/5 px-2 py-0.5 text-[10px] font-semibold text-slate-700">${escapeHtml(formatTypeLabel(q.type))}</span>
                    <span class="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 capitalize">${escapeHtml(q.difficulty)}</span>
                    ${statusBadge(q)}
                    ${sharingBadge(q)}
                    ${
                      q.pyq?.isPyq
                        ? `<span class="rounded-md bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 ring-1 ring-orange-200">PYQ${
                            q.pyq.examName || q.pyq.year || q.pyq.session
                              ? ` · ${escapeHtml([q.pyq.examName, q.pyq.year, q.pyq.session].filter(Boolean).join(' '))}`
                              : ''
                          }</span>`
                        : ''
                    }
                    ${q.questionSet ? `<span class="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">${escapeHtml(q.questionSet)}</span>` : ''}
                    ${!q.isOwner ? `<span class="text-[10px] font-medium text-slate-500">by ${escapeHtml(q.organization?.name || 'Org')}</span>` : ''}
                    ${q.sourceQuestionId ? '<span class="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-700">Cloned</span>' : ''}
                  </div>

                  <button type="button" data-action="preview" data-id="${escapeHtml(q.id)}" class="text-left block w-full text-sm font-medium text-slate-900 hover:text-indigo-700 transition line-clamp-2">
                    ${escapeHtml(q.stemText)}
                  </button>

                  <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    ${syllabusTagsHtml}
                    <span>${q.marks}m / -${q.negativeMarks}m</span>
                    ${(q.tags || []).slice(0, 4).map((t) => `<span class="text-indigo-600">#${escapeHtml(t)}</span>`).join('')}
                  </div>

                  ${isExpanded ? renderInlineAnswerPreview(q) : ''}
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" data-action="preview" data-id="${escapeHtml(q.id)}" class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900" title="Toggle answer preview">
                    <i data-lucide="${isExpanded ? 'chevron-up' : 'eye'}" class="size-4"></i>
                  </button>
                  ${
                    q.isOwner
                      ? `
                        <button type="button" data-action="edit" data-id="${escapeHtml(q.id)}" class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Edit">
                          <i data-lucide="pencil" class="size-4"></i>
                        </button>
                        <button type="button" data-action="share" data-id="${escapeHtml(q.id)}" class="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700" title="Visibility & Embargo">
                          <i data-lucide="share-2" class="size-4"></i>
                        </button>
                        <button type="button" data-action="archive" data-id="${escapeHtml(q.id)}" class="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600" title="Archive">
                          <i data-lucide="archive" class="size-4"></i>
                        </button>
                      `
                      : `
                        <button type="button" data-action="clone" data-id="${escapeHtml(q.id)}" class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50" title="Clone to my private bank">
                          <i data-lucide="copy" class="size-3.5"></i> Clone
                        </button>
                      `
                  }
                </div>
              </div>
            `;
          })
          .join('');
      }

      pageInfoEl.textContent = `Page ${pag.page} of ${pag.totalPages} (${pag.total} total)`;
      prevBtn.disabled = pag.page <= 1;
      nextBtn.disabled = pag.page >= pag.totalPages;
      if (window.lucide) window.lucide.createIcons();
    } catch {
      listEl.innerHTML = '<div class="p-8 text-center text-sm text-rose-600">Network error loading questions.</div>';
    }
  }

  // Scope Tabs
  document.querySelectorAll('.qb-scope-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.qb-scope-tab').forEach((b) => {
        b.classList.remove('border-slate-900', 'text-slate-900', 'font-semibold');
        b.classList.add('border-transparent', 'text-slate-500', 'font-medium');
      });
      btn.classList.add('border-slate-900', 'text-slate-900', 'font-semibold');
      btn.classList.remove('border-transparent', 'text-slate-500', 'font-medium');
      state.scope = btn.getAttribute('data-scope-tab');
      state.page = 1;
      state.selectedIds.clear();
      syncBulkBar();
      loadQuestions();
    });
  });

  // Filters
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = searchInput.value.trim();
      state.page = 1;
      loadQuestions();
    }, 250);
  });

  setFilter.addEventListener('change', () => {
    state.questionSet = setFilter.value;
    state.page = 1;
    if (setBanner && setBannerName) {
      setBanner.classList.toggle('hidden', !state.questionSet);
      setBannerName.textContent = state.questionSet;
    }
    loadQuestions();
  });

  if (setVisibilityBtn) {
    setVisibilityBtn.addEventListener('click', () => {
      if (!state.questionSet) return;
      qsMode.value = 'set';
      qsId.value = '';
      qsTitle.textContent = `Set Visibility for "${state.questionSet}"`;
      qsSubtitle.textContent = 'Apply Private, Private Until Exam Ends, or Public to all questions in this Exam Set.';
      qsPublicAfter.value = '';
      applySharePreset('private');
      shareModal.classList.remove('hidden');
    });
  }

  function syncNodeDropdown(syllabusId, selectedNodeId = '') {
    const syl = syllabi.find((s) => s.id === syllabusId);
    if (syl && syl.nodes && syl.nodes.length) {
      nodeFilter.disabled = false;
      nodeFilter.innerHTML =
        '<option value="">All Topics</option>' +
        syl.nodes.map((n) => `<option value="${escapeHtml(n.id)}">${escapeHtml(n.title)}</option>`).join('');
      nodeFilter.value = selectedNodeId || '';
    } else {
      nodeFilter.disabled = true;
      nodeFilter.innerHTML = '<option value="">All Topics</option>';
      nodeFilter.value = '';
    }
  }

  const treeBodyEl = document.getElementById('qb-tree-body');
  const treeSearchInput = document.getElementById('qb-tree-search');
  const treeResetBtn = document.getElementById('qb-tree-reset');
  const expandedSyllabi = new Set(syllabi.slice(0, 1).map((s) => s.id));

  function renderSyllabusTree() {
    if (!treeBodyEl) return;
    const q = (treeSearchInput?.value || '').trim().toLowerCase();

    if (!syllabi.length) {
      treeBodyEl.innerHTML = '<p class="p-3 text-[11px] text-slate-400">No syllabi found.</p>';
      return;
    }

    const allActive = !state.syllabus && !state.node;
    let html = `
      <button type="button" data-tree-all class="w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition flex items-center justify-between ${
        allActive ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700 hover:bg-slate-50 font-medium'
      }">
        <span>All Questions</span>
      </button>
    `;

    for (const s of syllabi) {
      const nodes = s.nodes || [];
      const matchingNodes = q
        ? nodes.filter((n) => n.title.toLowerCase().includes(q))
        : nodes;
      const sylMatches = !q || s.title.toLowerCase().includes(q) || matchingNodes.length > 0;
      if (!sylMatches) continue;

      const isExpanded = Boolean(q) || expandedSyllabi.has(s.id) || state.syllabus === s.id;
      const isSylActive = state.syllabus === s.id && !state.node;

      html += `
        <div class="pt-1">
          <div class="flex items-center gap-1">
            <button type="button" data-tree-toggle="${escapeHtml(s.id)}" class="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0" title="Expand/Collapse">
              <i data-lucide="${isExpanded ? 'chevron-down' : 'chevron-right'}" class="size-3.5"></i>
            </button>
            <button type="button" data-tree-syl="${escapeHtml(s.id)}" class="flex-1 min-w-0 text-left px-2 py-1.5 rounded-lg text-xs truncate transition ${
              isSylActive ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-800 hover:bg-slate-50 font-semibold'
            }">
              ${escapeHtml(s.title)}
            </button>
          </div>
          ${
            isExpanded && matchingNodes.length > 0
              ? `<div class="ml-4 pl-2 border-l border-slate-200/80 mt-0.5 space-y-0.5">${matchingNodes
                  .map((n) => {
                    const isNodeActive = state.syllabus === s.id && state.node === n.id;
                    const padLeft = Math.min(3, Number(n.depth || 0)) * 10;
                    return `
                      <button
                        type="button"
                        data-tree-node="${escapeHtml(s.id)}:${escapeHtml(n.id)}"
                        style="padding-left: ${8 + padLeft}px"
                        class="w-full text-left pr-2 py-1 rounded-lg text-[11px] truncate transition ${
                          isNodeActive
                            ? 'bg-indigo-50 text-indigo-700 font-semibold'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }"
                        title="${escapeHtml(n.title)}"
                      >
                        ${escapeHtml(n.title)}
                      </button>
                    `;
                  })
                  .join('')}</div>`
              : ''
          }
        </div>
      `;
    }

    treeBodyEl.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
  }

  if (treeBodyEl) {
    treeBodyEl.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-tree-toggle]');
      if (toggleBtn) {
        const sid = toggleBtn.getAttribute('data-tree-toggle');
        if (expandedSyllabi.has(sid)) expandedSyllabi.delete(sid);
        else expandedSyllabi.add(sid);
        renderSyllabusTree();
        return;
      }

      if (e.target.closest('[data-tree-all]')) {
        state.syllabus = '';
        state.node = '';
        sylFilter.value = '';
        syncNodeDropdown('', '');
        state.page = 1;
        renderSyllabusTree();
        loadQuestions();
        return;
      }

      const sylBtn = e.target.closest('[data-tree-syl]');
      if (sylBtn) {
        const sid = sylBtn.getAttribute('data-tree-syl');
        state.syllabus = sid;
        state.node = '';
        expandedSyllabi.add(sid);
        sylFilter.value = sid;
        syncNodeDropdown(sid, '');
        state.page = 1;
        renderSyllabusTree();
        loadQuestions();
        return;
      }

      const nodeBtn = e.target.closest('[data-tree-node]');
      if (nodeBtn) {
        const [sid, nid] = nodeBtn.getAttribute('data-tree-node').split(':');
        state.syllabus = sid;
        state.node = nid;
        expandedSyllabi.add(sid);
        sylFilter.value = sid;
        syncNodeDropdown(sid, nid);
        state.page = 1;
        renderSyllabusTree();
        loadQuestions();
      }
    });
  }

  if (treeSearchInput) {
    treeSearchInput.addEventListener('input', renderSyllabusTree);
  }
  if (treeResetBtn) {
    treeResetBtn.addEventListener('click', () => {
      state.syllabus = '';
      state.node = '';
      sylFilter.value = '';
      syncNodeDropdown('', '');
      state.page = 1;
      renderSyllabusTree();
      loadQuestions();
    });
  }

  sylFilter.addEventListener('change', () => {
    state.syllabus = sylFilter.value;
    state.node = '';
    if (state.syllabus) expandedSyllabi.add(state.syllabus);
    syncNodeDropdown(state.syllabus, '');
    state.page = 1;
    renderSyllabusTree();
    loadQuestions();
  });

  nodeFilter.addEventListener('change', () => {
    state.node = nodeFilter.value;
    state.page = 1;
    renderSyllabusTree();
    loadQuestions();
  });
  typeFilter.addEventListener('change', () => {
    state.type = typeFilter.value;
    state.page = 1;
    loadQuestions();
  });
  diffFilter.addEventListener('change', () => {
    state.difficulty = diffFilter.value;
    state.page = 1;
    loadQuestions();
  });
  statusFilter.addEventListener('change', () => {
    state.status = statusFilter.value;
    state.page = 1;
    loadQuestions();
  });
  if (pyqFilter) {
    pyqFilter.addEventListener('change', () => {
      state.pyqOnly = pyqFilter.value;
      state.page = 1;
      loadQuestions();
    });
  }

  prevBtn.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      loadQuestions();
    }
  });
  nextBtn.addEventListener('click', () => {
    state.page += 1;
    loadQuestions();
  });

  // Row selection & Bulk Bar
  listEl.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-select-q]');
    if (!chk) return;
    const id = chk.getAttribute('data-select-q');
    if (chk.checked) state.selectedIds.add(id);
    else state.selectedIds.delete(id);
    syncBulkBar();
  });

  selectAllVisibleChk.addEventListener('change', () => {
    listEl.querySelectorAll('[data-select-q]').forEach((chk) => {
      chk.checked = selectAllVisibleChk.checked;
      const id = chk.getAttribute('data-select-q');
      if (chk.checked) state.selectedIds.add(id);
      else state.selectedIds.delete(id);
    });
    syncBulkBar();
  });

  bulkClearBtn.addEventListener('click', () => {
    state.selectedIds.clear();
    selectAllVisibleChk.checked = false;
    listEl.querySelectorAll('[data-select-q]').forEach((c) => (c.checked = false));
    syncBulkBar();
  });

  document.querySelectorAll('[data-bulk-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-bulk-action');
      const ids = Array.from(state.selectedIds);
      if (!ids.length) return;
      const res = await fetch('/api/org/questions/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ action, ids }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Bulk update failed', json.message);
        return;
      }
      toast('success', 'Updated', json.message);
      state.selectedIds.clear();
      selectAllVisibleChk.checked = false;
      syncBulkBar();
      loadQuestions();
      refreshStats();
    });
  });

  // Share / Bulk Visibility Modal helpers
  function renderShareAppearsPreview() {
    const vis = qsVis.value;
    const dtStr = qsPublicAfter.value ? new Date(qsPublicAfter.value).toLocaleDateString() : '';

    let pubPool = '<span class="text-rose-600 font-semibold">No (Private)</span>';
    let mockTests = '<span class="text-rose-600 font-semibold">No</span>';
    if (vis === 'public') {
      pubPool = '<span class="text-emerald-600 font-semibold">Yes (Immediate)</span>';
      mockTests = '<span class="text-emerald-600 font-semibold">Yes (Immediate)</span>';
    } else if (vis === 'private_until_exam') {
      const when = dtStr ? `After ${escapeHtml(dtStr)}` : 'After Exam Ends';
      pubPool = `<span class="text-violet-700 font-semibold">${when}</span>`;
      mockTests = `<span class="text-violet-700 font-semibold">${when}</span>`;
    }

    qsAppearsPreview.innerHTML = `
      <div><span class="text-slate-400 block">Public Pool</span>${pubPool}</div>
      <div><span class="text-slate-400 block">Other Orgs / Mock Tests</span>${mockTests}</div>
    `;
  }

  function setShareEmbargoDays(days) {
    const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    qsPublicAfter.value = toLocalDateTimeValue(target);
    shareModal.querySelectorAll('.qs-embargo-chip').forEach((c) => {
      const active = Number(c.getAttribute('data-qs-days')) === days;
      c.className = active
        ? 'qs-embargo-chip rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white'
        : 'qs-embargo-chip rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-violet-700 border border-violet-200';
    });
    renderShareAppearsPreview();
  }

  function applySharePreset(preset) {
    qsVis.value = preset;
    shareModal.querySelectorAll('.qs-preset-card').forEach((card) => {
      const active = card.getAttribute('data-qs-preset') === preset;
      card.classList.toggle('border-2', active);
      card.classList.toggle('border-slate-900', active);
      card.classList.toggle('border', !active);
      card.classList.toggle('border-slate-200', !active);
    });

    qsDateWrap.classList.toggle('hidden', preset !== 'private_until_exam');
    renderShareAppearsPreview();
  }

  shareModal.querySelectorAll('.qs-preset-card').forEach((card) => {
    card.addEventListener('click', () => applySharePreset(card.getAttribute('data-qs-preset')));
  });
  shareModal.querySelectorAll('.qs-embargo-chip').forEach((chip) => {
    chip.addEventListener('click', () => setShareEmbargoDays(Number(chip.getAttribute('data-qs-days'))));
  });
  if (qsClearDateBtn) {
    qsClearDateBtn.addEventListener('click', () => {
      qsPublicAfter.value = '';
      shareModal.querySelectorAll('.qs-embargo-chip').forEach((c) => {
        c.className = 'qs-embargo-chip rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-violet-700 border border-violet-200';
      });
      renderShareAppearsPreview();
    });
  }
  qsPublicAfter.addEventListener('change', renderShareAppearsPreview);
  shareModal.querySelectorAll('[data-close-share]').forEach((el) =>
    el.addEventListener('click', () => shareModal.classList.add('hidden'))
  );

  bulkVisibilityBtn.addEventListener('click', () => {
    const count = state.selectedIds.size;
    if (!count) return;
    qsMode.value = 'bulk';
    qsId.value = '';
    qsTitle.textContent = `Set Visibility for ${count} Selected Questions`;
    qsSubtitle.textContent = 'Apply Private, Private Until Exam Ends, or Public to all selected questions.';
    qsPublicAfter.value = '';
    applySharePreset('private');
    shareModal.classList.remove('hidden');
  });

  shareForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const visibility = qsVis.value;
    const publicAfter =
      visibility === 'private_until_exam' && qsPublicAfter.value
        ? new Date(qsPublicAfter.value).toISOString()
        : null;

    const sharingPayload = {
      visibility,
      publicAfter,
    };

    let res;
    if (qsMode.value === 'bulk') {
      res = await fetch('/api/org/questions/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({
          action: 'set_visibility',
          ids: Array.from(state.selectedIds),
          sharing: sharingPayload,
        }),
      });
    } else if (qsMode.value === 'set') {
      res = await fetch('/api/org/questions/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({
          action: 'set_visibility',
          questionSet: state.questionSet,
          sharing: sharingPayload,
        }),
      });
    } else {
      res = await fetch(`/api/org/questions/${encodeURIComponent(qsId.value)}/sharing`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify(sharingPayload),
      });
    }

    const json = await res.json();
    if (!res.ok) {
      toast('error', 'Update failed', json.message);
      return;
    }
    toast('success', 'Updated', json.message);
    shareModal.classList.add('hidden');
    if (qsMode.value === 'bulk') {
      state.selectedIds.clear();
      selectAllVisibleChk.checked = false;
      syncBulkBar();
    }
    loadQuestions();
    refreshStats();
  });

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const id = btn.getAttribute('data-id');
    const q = state.itemsCache.get(id);
    if (!q) return;

    if (action === 'preview') {
      if (state.expandedIds.has(id)) state.expandedIds.delete(id);
      else state.expandedIds.add(id);
      loadQuestions();
    } else if (action === 'toggle-status') {
      const nextStatus = q.status === 'active' ? 'draft' : 'active';
      const res = await fetch(`/api/org/questions/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) toast('error', 'Failed', json.message);
      else {
        toast('success', 'Status updated', json.message);
        loadQuestions();
        refreshStats();
      }
    } else if (action === 'edit') {
      window.QBEditor.open(q, syllabi);
    } else if (action === 'share') {
      qsMode.value = 'single';
      qsId.value = q.id;
      qsTitle.textContent = 'Visibility';
      qsSubtitle.textContent = 'Choose Private, Private Until Exam Ends, or Public.';
      qsPublicAfter.value = q.sharing?.publicAfter ? toLocalDateTimeValue(new Date(q.sharing.publicAfter)) : '';
      applySharePreset(q.sharing?.visibility || 'private');
      shareModal.classList.remove('hidden');
    } else if (action === 'archive') {
      const res = await fetch(`/api/org/questions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-CSRF-Token': csrfToken() },
      });
      const json = await res.json();
      if (!res.ok) toast('error', 'Archive failed', json.message);
      else {
        toast('success', 'Archived', json.message);
        loadQuestions();
        refreshStats();
      }
    } else if (action === 'clone') {
      const res = await fetch(`/api/org/questions/${encodeURIComponent(id)}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) toast('error', 'Clone failed', json.message);
      else {
        toast('success', 'Cloned', json.message);
        refreshStats();
      }
    }
  });

  // Top action buttons
  document.getElementById('qb-open-create-modal').addEventListener('click', () => {
    window.QBEditor.open(null, syllabi);
  });
  document.getElementById('qb-open-import-modal').addEventListener('click', () => {
    window.QBImport.open();
  });
  const openAiBtn = document.getElementById('qb-open-ai-modal');
  if (openAiBtn) {
    openAiBtn.addEventListener('click', () => {
      if (window.QBAI) window.QBAI.open(syllabi);
    });
  }
  document.getElementById('qb-open-imports-history').addEventListener('click', async () => {
    const res = await fetch('/api/org/questions/imports');
    const json = await res.json();
    const items = (json.data && json.data.items) || [];
    const html = items.length
      ? `<div class="text-left text-xs space-y-2 max-h-64 overflow-y-auto">${items
          .map(
            (j) =>
              `<div class="border-b border-slate-100 pb-2"><p class="font-semibold">${escapeHtml(j.originalFilename)} (${j.format.toUpperCase()})</p><p class="text-slate-500">Imported: ${j.importedCount} · Errors: ${j.errorCount}</p></div>`
          )
          .join('')}</div>`
      : '<p class="text-xs text-slate-500">No imports yet.</p>';
    if (window.Swal) {
      window.Swal.fire({ title: 'Recent Import Jobs', html, confirmButtonText: 'Close' });
    }
  });

  window.addEventListener('qb:reload', () => {
    loadQuestions();
    refreshStats();
  });

  renderSyllabusTree();
  loadQuestions();
})();
