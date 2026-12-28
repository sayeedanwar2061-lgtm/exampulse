/**
 * Unified Organization "Exams & Syllabuses" Workspace controller (Vanilla JS, CSP-safe).
 * Handles:
 *  - Horizontal exam switcher cards with instant zero-reload tree switching (?syllabus=<id>)
 *  - Live card counters & badge updates synced from SyllabusTree.mount callbacks
 *  - 5 native in-page modals: Request Exam, Import Exam, Create Custom Exam, Add Chooser, All Requests
 *  - Status & safe delete actions directly on the active syllabus
 */
(function () {
  'use strict';

  const root = document.getElementById('org-workspace-root');
  if (!root || !window.AuthPortal || !window.SyllabusTree) return;

  const { apiRequest, toast, setButtonLoading, withButtonBusy, clearFieldErrors, showFieldErrors } = window.AuthPortal;

  const dataEl = document.getElementById('org-workspace-data');
  let initial = { syllabi: [], availableExams: [], requests: [], selectedSyllabusId: null, initialTreeData: null };
  try {
    initial = JSON.parse(dataEl?.textContent || '{}');
  } catch {
    // keep defaults
  }

  // In-memory SWR cache for instant 0ms switching across previously opened syllabuses
  const treeCache = new Map();
  if (initial.initialTreeData && initial.initialTreeData.syllabus?.id) {
    treeCache.set(initial.initialTreeData.syllabus.id, initial.initialTreeData);
  }

  const state = {
    syllabi: Array.isArray(initial.syllabi) ? initial.syllabi : [],
    availableExams: Array.isArray(initial.availableExams) ? initial.availableExams : [],
    requests: Array.isArray(initial.requests) ? initial.requests : [],
    selectedId: initial.selectedSyllabusId || null,
    reqFilter: 'all',
    importSearch: '',
    treeInstance: null,
    firstMount: true,
  };

  const modals = {
    request: document.getElementById('modal-request-exam'),
    import: document.getElementById('modal-import-exam'),
    custom: document.getElementById('modal-custom-exam'),
    requests: document.getElementById('modal-all-requests'),
  };

  const statusBadgeCls = {
    active: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    draft: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    archived: 'bg-slate-100 text-slate-600 ring-slate-500/20',
    pending: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    approved: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    rejected: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function updateUrlParam(syllabusId) {
    const url = new URL(window.location.href);
    if (syllabusId) url.searchParams.set('syllabus', syllabusId);
    else url.searchParams.delete('syllabus');
    url.searchParams.delete('modal');
    window.history.replaceState({}, '', url.pathname + url.search);
  }

  // =========================================================================
  // MODAL HELPERS
  // =========================================================================
  function closeAllModals() {
    Object.values(modals).forEach((m) => m && m.classList.add('hidden'));
    document.body.classList.remove('overflow-hidden');
  }

  function openModal(key) {
    closeAllModals();
    const target = modals[key];
    if (!target) return;
    target.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');

    if (key === 'import') {
      state.importSearch = '';
      const s = document.getElementById('import-search-input');
      if (s) {
        s.value = '';
        s.focus();
      }
      renderImportList();
    } else if (key === 'requests') {
      renderAllRequests();
    } else if (key === 'custom') {
      const cf = document.getElementById('ws-custom-form');
      if (cf) clearFieldErrors(cf);
      renderCustomExamSelect();
      const t = document.getElementById('ws-cs-title');
      if (t) t.focus();
    } else if (key === 'request') {
      const rf = document.getElementById('ws-request-form');
      if (rf) clearFieldErrors(rf);
      const n = document.getElementById('ws-req-name');
      if (n) n.focus();
    }
    refreshIcons();
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllModals();
  });

  document.querySelectorAll('button[data-open-modal], a[data-open-modal]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      openModal(btn.dataset.openModal);
    });
  });
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllModals();
    });
  });
  document.querySelectorAll('button[data-switch-modal], a[data-switch-modal]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      openModal(btn.dataset.switchModal);
    });
  });

  // =========================================================================
  // DATA REFRESH
  // =========================================================================
  async function refreshWorkspaceData(preferredSyllabusId = state.selectedId) {
    const query = preferredSyllabusId ? `?syllabus=${encodeURIComponent(preferredSyllabusId)}` : '';
    const res = await apiRequest(`/api/org/workspace${query}`, { method: 'GET' });
    if (!res.ok) return;
    state.syllabi = res.data.syllabi || [];
    state.availableExams = res.data.availableExams || [];
    state.requests = res.data.requests || [];
    state.selectedId = res.data.selectedSyllabusId || null;
  }

  // =========================================================================
  // HORIZONTAL EXAM SWITCHER CARDS
  // =========================================================================
  function renderCards() {
    const row = document.getElementById('exam-cards-row');
    if (!row) return;

    const cardsHtml = state.syllabi
      .map((s) => {
        const isActive = s.id === state.selectedId;
        const primaryTitle = s.globalExam ? s.globalExam.name : s.title;
        const secondaryLine = s.globalExam ? s.title : (s.sourceType === 'template' ? 'From template' : 'Custom');

        return `
          <button
            type="button"
            data-select-syllabus="${esc(s.id)}"
            class="w-[205px] sm:w-[220px] shrink-0 text-left rounded-xl border px-3.5 py-3 transition focus:outline-none ${
              isActive
                ? 'border-slate-900 bg-white ring-1 ring-slate-900/10 shadow-xs'
                : 'border-slate-200/80 bg-slate-50/60 hover:bg-white hover:border-slate-300'
            }"
          >
            <div class="flex items-center justify-between gap-2">
              <p class="text-sm font-semibold text-slate-900 truncate">${esc(primaryTitle)}</p>
              <span class="flex items-center gap-1.5 shrink-0">
                ${s.hasTemplateUpdate ? `<span class="size-1.5 rounded-full bg-amber-500" title="Template update available"></span>` : ''}
                ${isActive ? `<span class="size-1.5 rounded-full bg-indigo-600"></span>` : ''}
              </span>
            </div>
            <p class="mt-0.5 text-[11px] text-slate-500 truncate">${esc(secondaryLine)}</p>
            <p class="mt-2 text-[11px] text-slate-400 tabular-nums">
              ${s.nodeCount} node${s.nodeCount === 1 ? '' : 's'} &middot; ${cap(s.status)} v${s.version}
            </p>
          </button>
        `;
      })
      .join('');

    const addCardHtml = `
      <button
        type="button"
        data-add-card-trigger
        class="w-[132px] shrink-0 rounded-xl border border-dashed border-slate-300 bg-white/50 hover:border-slate-400 hover:bg-white px-3 py-3 flex flex-col items-center justify-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition focus:outline-none"
      >
        <i data-lucide="plus" class="size-4"></i>
        <span>Add Exam</span>
      </button>
    `;

    row.innerHTML = cardsHtml + addCardHtml;

    row.querySelectorAll('[data-select-syllabus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.selectSyllabus;
        if (id === state.selectedId) return;
        selectSyllabus(id);
      });
    });

    const addTrigger = row.querySelector('[data-add-card-trigger]');
    if (addTrigger) addTrigger.addEventListener('click', () => openModal('import'));

    refreshIcons();
  }

  function cap(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  // =========================================================================
  // ACTIVE SYLLABUS EDITOR MOUNT & LIVE SYNC
  // =========================================================================
  function syncActiveHeaderBadges(syl) {
    const statusEl = document.getElementById('active-syl-status');
    if (statusEl && syl) {
      statusEl.textContent = syl.status;
      statusEl.className = `rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${statusBadgeCls[syl.status] || statusBadgeCls.draft}`;
    }

    const banner = document.getElementById('template-update-banner');
    if (banner) {
      if (syl && syl.templateInfo && syl.templateInfo.hasUpdate) {
        banner.innerHTML = `The source template <strong>${esc(syl.templateInfo.title)}</strong> was updated to <strong>v${syl.templateInfo.latestVersion}</strong> (your copy started from v${syl.templateInfo.importedFromVersion}). Your customized syllabus was <strong>not</strong> overwritten.`;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
    }
  }

  function selectSyllabus(syllabusId) {
    state.selectedId = syllabusId;
    updateUrlParam(syllabusId);
    renderCards();

    const editorCard = document.getElementById('workspace-editor-card');
    const emptyState = document.getElementById('workspace-empty-state');

    if (state.treeInstance) {
      state.treeInstance.destroy();
      state.treeInstance = null;
    }

    const selected = state.syllabi.find((s) => s.id === syllabusId);
    if (!selected) {
      editorCard.classList.add('hidden');
      emptyState.classList.remove('hidden');
      refreshIcons();
      return;
    }

    emptyState.classList.add('hidden');
    editorCard.classList.remove('hidden');
    // Immediately reflect selected card metadata before tree fetch completes
    const setImmediate = (sel, val) => {
      document.querySelectorAll(sel).forEach((el) => { el.textContent = String(val); });
    };
    setImmediate('[data-syllabus-title-display]', selected.title);
    setImmediate('[data-syllabus-desc-display]', selected.description || 'Dynamic hierarchical syllabus tree — unlimited nesting levels.');
    setImmediate('[data-stat-nodes]', selected.nodeCount || 0);
    setImmediate('[data-stat-roots]', selected.rootCount || 0);
    setImmediate('[data-stat-depth]', selected.maxDepth || 0);
    setImmediate('[data-stat-version]', `v${selected.version || 1}`);
    document.querySelectorAll('[data-badge-customized]').forEach((el) => {
      el.classList.toggle('hidden', !selected.isCustomized);
    });
    syncActiveHeaderBadges(selected);

    const cachedTree = treeCache.get(selected.id) || null;
    state.treeInstance = window.SyllabusTree.mount({
      apiBase: `/api/org/syllabi/${encodeURIComponent(selected.id)}`,
      isGlobal: false,
      initialTreeData: cachedTree,
      revalidateInBackground: Boolean(cachedTree && !state.firstMount),
      onDataChange: ({ syllabus, stats, nodes, tree }) => {
        treeCache.set(syllabus.id, { syllabus, stats, nodes, tree });
        const card = state.syllabi.find((s) => s.id === syllabus.id);
        if (card) {
          card.title = syllabus.title;
          card.description = syllabus.description;
          card.status = syllabus.status;
          card.version = syllabus.version;
          card.isCustomized = syllabus.isCustomized;
          card.nodeCount = stats.nodeCount;
          card.rootCount = stats.rootCount;
          card.maxDepth = stats.maxDepth;
          card.hasTemplateUpdate = Boolean(syllabus.templateInfo && syllabus.templateInfo.hasUpdate);
        }
        syncActiveHeaderBadges(syllabus);
        renderCards();
      },
    });
    state.firstMount = false;
  }

  // Active syllabus Status & Delete buttons
  const statusBtn = document.getElementById('btn-active-syl-status');
  if (statusBtn) {
    statusBtn.addEventListener('click', async () => {
      const syl = state.syllabi.find((s) => s.id === state.selectedId);
      if (!syl) return;
      const result = await window.Swal.fire({
        title: `Status for "${syl.title}"`,
        input: 'select',
        inputOptions: { draft: 'Draft', active: 'Active', archived: 'Archived' },
        inputValue: syl.status,
        showCancelButton: true,
        confirmButtonText: 'Save status',
        confirmButtonColor: '#0f172a',
        cancelButtonColor: '#64748b',
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !window.Swal.isLoading(),
        preConfirm: async (status) => {
          if (!status || status === syl.status) return null;
          const res = await apiRequest(`/api/org/syllabi/${encodeURIComponent(syl.id)}/status`, {
            method: 'PATCH',
            body: { status },
          });
          if (!res.ok) {
            window.Swal.showValidationMessage(res.message);
            return false;
          }
          return { status, message: res.message };
        },
      });
      if (!result.isConfirmed || !result.value) return;
      syl.status = result.value.status;
      const cached = treeCache.get(syl.id);
      if (cached?.syllabus) cached.syllabus.status = result.value.status;
      syncActiveHeaderBadges(syl);
      renderCards();
      toast('success', result.value.message);
    });
  }

  const deleteBtn = document.getElementById('btn-active-syl-delete');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const syl = state.syllabi.find((s) => s.id === state.selectedId);
      if (!syl) return;
      const count = syl.nodeCount || 0;
      const confirm = await window.Swal.fire({
        icon: count > 0 ? 'warning' : 'question',
        title: `Delete "${syl.title}"?`,
        text:
          count > 0
            ? `This syllabus has ${count} node(s). Deleting permanently removes your copy. Standard templates are never affected.`
            : 'This empty syllabus will be permanently removed.',
        showCancelButton: true,
        confirmButtonText: 'Delete permanently',
        confirmButtonColor: '#e11d48',
        cancelButtonColor: '#64748b',
        reverseButtons: true,
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !window.Swal.isLoading(),
        preConfirm: async () => {
          const res = await apiRequest(`/api/org/syllabi/${encodeURIComponent(syl.id)}?force=true`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            window.Swal.showValidationMessage(res.message);
            return false;
          }
          return res;
        },
      });
      if (!confirm.isConfirmed || !confirm.value) return;

      treeCache.delete(syl.id);
      toast('success', confirm.value.message);
      await refreshWorkspaceData(null);
      renderRequestsStrip();
      selectSyllabus(state.selectedId);
    });
  }

  // =========================================================================
  // RECENT REQUESTS STRIP + ALL REQUESTS MODAL
  // =========================================================================
  function renderRequestsStrip() {
    const summary = document.getElementById('recent-requests-summary');
    const dot = document.getElementById('recent-requests-dot');
    const countBadge = document.getElementById('header-requests-count');
    if (countBadge) {
      countBadge.textContent = String(state.requests.length);
      countBadge.classList.toggle('hidden', state.requests.length === 0);
    }
    if (!summary) return;
    if (!state.requests.length) {
      summary.textContent = 'No exam requests submitted yet.';
      if (dot) dot.className = 'size-1.5 rounded-full bg-slate-300 shrink-0';
      return;
    }
    const pendingCount = state.requests.filter((r) => r.status === 'pending').length;
    if (dot) {
      dot.className = `size-1.5 rounded-full shrink-0 ${pendingCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`;
    }
    const recent = state.requests
      .slice(0, 2)
      .map((r) => `${r.requestedName} (${cap(r.status)})`)
      .join(' · ');
    summary.textContent = `Recent requests: ${recent}`;
  }

  function renderAllRequests() {
    const tabsEl = document.getElementById('requests-filter-tabs');
    const listEl = document.getElementById('all-requests-list');
    if (!tabsEl || !listEl) return;

    const counts = { all: state.requests.length, pending: 0, approved: 0, rejected: 0 };
    state.requests.forEach((r) => {
      counts[r.status] = (counts[r.status] || 0) + 1;
    });

    tabsEl.innerHTML = ['all', 'pending', 'approved', 'rejected']
      .map(
        (st) => `
        <button type="button" data-req-tab="${st}" class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
          state.reqFilter === st
            ? 'bg-slate-900 text-white'
            : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
        }">
          <span>${st}</span>
          <span class="tabular-nums ${state.reqFilter === st ? 'text-slate-300' : 'text-slate-400'}">${counts[st] || 0}</span>
        </button>`
      )
      .join('');

    tabsEl.querySelectorAll('[data-req-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        state.reqFilter = b.dataset.reqTab;
        renderAllRequests();
      });
    });

    const filtered = state.requests.filter(
      (r) => state.reqFilter === 'all' || r.status === state.reqFilter
    );

    if (!filtered.length) {
      listEl.innerHTML = `<div class="py-10 text-center text-xs text-slate-500 rounded-xl border border-dashed border-slate-200">No ${state.reqFilter === 'all' ? '' : state.reqFilter + ' '}exam requests yet.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map(
        (r) => `
        <div class="rounded-xl border border-slate-200 p-4 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${statusBadgeCls[r.status] || statusBadgeCls.pending}">${esc(r.status)}</span>
              ${r.code ? `<span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">${esc(r.code)}</span>` : ''}
              ${r.category ? `<span class="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">${esc(r.category)}</span>` : ''}
              ${r.autoImportTemplate ? `<span class="rounded bg-slate-50 border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500">Auto-import</span>` : ''}
            </div>
            <span class="text-[11px] text-slate-400">${new Date(r.createdAt).toLocaleDateString()}</span>
          </div>
          <p class="text-sm font-semibold text-slate-900">${esc(r.requestedName)}</p>
          ${r.description ? `<p class="text-xs text-slate-600">${esc(r.description)}</p>` : ''}
          ${r.reviewNote ? `<p class="rounded-lg bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs text-slate-700"><strong>Review note:</strong> ${esc(r.reviewNote)}</p>` : ''}
        </div>`
      )
      .join('');
  }

  // =========================================================================
  // IMPORT EXAM MODAL
  // =========================================================================
  function renderImportList() {
    const listEl = document.getElementById('import-exams-list');
    if (!listEl) return;
    const q = state.importSearch.trim().toLowerCase();
    const matches = state.availableExams.filter((e) => {
      if (!q) return true;
      return `${e.name} ${e.code} ${e.category} ${e.description}`.toLowerCase().includes(q);
    });

    if (!matches.length) {
      listEl.innerHTML = `<div class="py-10 text-center text-xs text-slate-500">No matching exams found. Use <strong>Request New Exam</strong> below to add one.</div>`;
      return;
    }

    listEl.innerHTML = matches
      .map((e) => {
        const metaParts = [
          e.code,
          e.category,
          `v${e.latestVersion}`,
          `${e.nodeCount} node${e.nodeCount === 1 ? '' : 's'}`,
        ].filter(Boolean);

        return `
        <div class="py-3.5 first:pt-1 last:pb-1 space-y-2.5" data-import-card="${esc(e.id)}">
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-semibold text-slate-900 truncate">${esc(e.name)}</h3>
                ${e.orgCopies.length ? `<span class="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 shrink-0">${e.orgCopies.length} added</span>` : ''}
              </div>
              <p class="text-[11px] text-slate-500 truncate mt-0.5">${esc(metaParts.join(' · '))}</p>
            </div>
            <button
              type="button"
              data-toggle-import-row="${esc(e.id)}"
              class="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition"
            >
              <i data-lucide="download" class="size-3.5"></i>
              Import
            </button>
          </div>

          <div data-import-confirm-row="${esc(e.id)}" class="hidden pt-1">
            <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                data-import-title-for="${esc(e.id)}"
                value="${esc(e.name)} Custom Syllabus"
                maxlength="140"
                class="flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-900 focus:bg-white"
                placeholder="Name your copy"
              />
              <button type="button" data-do-import="${esc(e.id)}" class="shrink-0 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition disabled:opacity-60">
                Confirm Import
              </button>
            </div>
          </div>
        </div>`;
      })
      .join('');

    listEl.querySelectorAll('[data-toggle-import-row]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const examId = btn.dataset.toggleImportRow;
        const row = listEl.querySelector(`[data-import-confirm-row="${examId}"]`);
        if (!row) return;
        const opening = row.classList.contains('hidden');
        listEl.querySelectorAll('[data-import-confirm-row]').forEach((r) => r.classList.add('hidden'));
        if (opening) {
          row.classList.remove('hidden');
          const input = listEl.querySelector(`[data-import-title-for="${examId}"]`);
          if (input) {
            input.focus();
            input.select();
          }
        }
      });
    });

    listEl.querySelectorAll('[data-do-import]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const examId = btn.dataset.doImport;
        const input = listEl.querySelector(`[data-import-title-for="${examId}"]`);
        const title = (input?.value || '').trim();
        if (title.length < 2) {
          toast('error', 'Title too short', 'Enter at least 2 characters for your syllabus title.');
          return;
        }
        await withButtonBusy(btn, 'Importing...', async () => {
          const res = await apiRequest(`/api/org/global-exams/${encodeURIComponent(examId)}/import`, {
            method: 'POST',
            body: { title },
          });
          if (!res.ok) {
            toast('error', 'Import failed', res.message);
            return;
          }
          closeAllModals();
          toast('success', res.message);
          await refreshWorkspaceData(res.data.syllabusId);
          renderRequestsStrip();
          selectSyllabus(res.data.syllabusId);
        });
      });
    });
    refreshIcons();
  }

  const importSearch = document.getElementById('import-search-input');
  if (importSearch) {
    importSearch.addEventListener('input', (e) => {
      state.importSearch = e.target.value;
      renderImportList();
    });
  }

  // =========================================================================
  // CREATE CUSTOM SYLLABUS FORM (Existing approved exam REQUIRED)
  // =========================================================================
  function renderCustomExamSelect() {
    const sel = document.getElementById('ws-cs-exam');
    const notice = document.getElementById('ws-cs-no-exams-notice');
    const submitBtn = document.getElementById('ws-cs-submit');
    if (!sel) return;

    const hasExams = state.availableExams.length > 0;
    if (notice) notice.classList.toggle('hidden', hasExams);
    if (submitBtn) submitBtn.disabled = !hasExams;
    sel.disabled = !hasExams;

    sel.innerHTML = hasExams
      ? `<option value="">Choose an approved exam...</option>` +
        state.availableExams.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')
      : `<option value="">No approved exams available</option>`;
  }

  const customForm = document.getElementById('ws-custom-form');
  if (customForm) {
    customForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(customForm);

      const examId = customForm.globalExamId.value;
      if (!examId) {
        showFieldErrors(customForm, {
          globalExamId: 'Please select an existing exam first, or request a new exam.',
        });
        return;
      }

      const submitBtn = customForm.querySelector('button[type="submit"]');
      setButtonLoading(submitBtn, true, 'Creating...');

      const res = await apiRequest('/api/org/syllabi', {
        method: 'POST',
        body: {
          title: customForm.title.value.trim(),
          globalExamId: examId,
          status: customForm.status.value || 'draft',
          description: customForm.description.value.trim(),
        },
      });
      setButtonLoading(submitBtn, false);

      if (!res.ok) {
        if (!showFieldErrors(customForm, res.fieldErrors)) {
          toast('error', 'Creation failed', res.message);
        }
        return;
      }

      customForm.reset();
      closeAllModals();
      toast('success', res.message);
      await refreshWorkspaceData(res.data.syllabusId);
      renderRequestsStrip();
      selectSyllabus(res.data.syllabusId);
    });
  }

  // =========================================================================
  // REQUEST NEW EXAM FORM (Mockup 2)
  // =========================================================================
  const reqForm = document.getElementById('ws-request-form');
  if (reqForm) {
    reqForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(reqForm);
      const submitBtn = reqForm.querySelector('button[type="submit"]');
      setButtonLoading(submitBtn, true, 'Submitting...');

      const res = await apiRequest('/api/org/exam-requests', {
        method: 'POST',
        body: {
          requestedName: reqForm.requestedName.value.trim(),
          code: reqForm.code.value.trim(),
          category: reqForm.category.value.trim(),
          description: reqForm.description.value.trim(),
          rationale: reqForm.rationale.value.trim(),
          autoImportTemplate: Boolean(reqForm.autoImportTemplate.checked),
        },
      });
      setButtonLoading(submitBtn, false);

      if (!res.ok) {
        if (!showFieldErrors(reqForm, res.fieldErrors)) {
          toast('error', 'Request failed', res.message);
        }
        return;
      }

      reqForm.reset();
      reqForm.autoImportTemplate.checked = true;
      closeAllModals();
      toast('success', res.message);
      await refreshWorkspaceData(state.selectedId);
      renderRequestsStrip();
    });
  }

  // Initial render
  renderCards();
  renderRequestsStrip();
  selectSyllabus(state.selectedId);

  const initialModal = root.dataset.initialModal;
  if (initialModal && modals[initialModal]) {
    openModal(initialModal);
  }
})();
