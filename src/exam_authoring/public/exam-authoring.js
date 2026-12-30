/**
 * Organization Exam Creation & Authoring Workspace
 */
(function () {
  'use strict';

  const root = document.getElementById('ex-root');
  if (!root) return;

  const listEl = document.getElementById('ex-list-container');
  const pageInfoEl = document.getElementById('ex-page-info');
  const prevBtn = document.getElementById('ex-prev-page');
  const nextBtn = document.getElementById('ex-next-page');
  const filterSearch = document.getElementById('ex-filter-search');
  const filterStatus = document.getElementById('ex-filter-status');
  const filterType = document.getElementById('ex-filter-type');

  const builderModal = document.getElementById('ex-builder-modal');
  const builderForm = document.getElementById('ex-builder-form');
  const builderTitle = document.getElementById('ex-builder-title');
  const sectionsListEl = document.getElementById('eb-sections-list');
  const tabQCountEl = document.getElementById('ex-tab-qcount');
  const summaryFooterEl = document.getElementById('eb-summary-footer');
  const stageIndicatorEl = document.getElementById('eb-stage-indicator');
  const passingMarksPreviewEl = document.getElementById('eb-passing-marks-preview');
  const prevStageBtn = document.getElementById('eb-prev-stage-btn');
  const nextStageBtn = document.getElementById('eb-next-stage-btn');
  const saveBtn = document.getElementById('eb-save-btn');

  // Picker Modal
  const pickerModal = document.getElementById('ex-picker-modal');
  const pickerSectionName = document.getElementById('ep-section-name');
  const pickerListEl = document.getElementById('ep-list');
  const pickerSearch = document.getElementById('ep-search');
  const pickerScope = document.getElementById('ep-scope');
  const pickerSyllabus = document.getElementById('ep-syllabus');
  const pickerSet = document.getElementById('ep-set');
  const pickerType = document.getElementById('ep-type');
  const pickerDiff = document.getElementById('ep-difficulty');
  const pickerPyq = document.getElementById('ep-pyq');
  const pickerAddAllBtn = document.getElementById('ep-add-all-btn');
  const epTreeBody = document.getElementById('ep-tree-body');
  const epTreeSearch = document.getElementById('ep-tree-search');
  const epTreeReset = document.getElementById('ep-tree-reset');

  let syllabiData = [];
  try {
    syllabiData = JSON.parse(root.getAttribute('data-syllabi') || '[]');
  } catch {
    syllabiData = [];
  }
  const epExpandedSyllabi = new Set(syllabiData.slice(0, 1).map((s) => s.id));
  const pickerPrev = document.getElementById('ep-prev');
  const pickerNext = document.getElementById('ep-next');
  const pickerPageInfo = document.getElementById('ep-page-info');

  const listState = { page: 1, search: '', status: 'all', examType: 'all' };
  const pickerState = { sectionIdx: 0, page: 1, syllabus: '', node: '', items: new Map() };
  const STAGE_TABS = ['basics', 'sections', 'shuffle', 'results'];
  let currentStage = 1;
  let maxReachedStage = 1;
  let builderSections = [];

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

  function usedQuestionIdsSet() {
    const set = new Set();
    builderSections.forEach((sec) => {
      (sec.questions || []).forEach((q) => set.add(String(q.id)));
    });
    return set;
  }

  function statusBadge(st) {
    const map = {
      draft: 'bg-amber-50 text-amber-700 ring-amber-200',
      scheduled: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
      active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
      completed: 'bg-sky-50 text-sky-700 ring-sky-200',
      archived: 'bg-slate-100 text-slate-500 ring-slate-200',
    };
    return `<span class="rounded-full px-2.5 py-0.5 text-[10px] font-semibold ring-1 capitalize ${map[st] || map.draft}">${escapeHtml(st)}</span>`;
  }

  function goToStage(stageNum) {
    currentStage = Math.max(1, Math.min(4, Number(stageNum) || 1));
    if (currentStage > maxReachedStage) maxReachedStage = currentStage;
    const tabName = STAGE_TABS[currentStage - 1];

    builderModal.querySelectorAll('.ex-tab-btn').forEach((btn) => {
      const btnStage = Number(btn.getAttribute('data-stage') || 1);
      const active = btnStage === currentStage;
      const reached = btnStage <= maxReachedStage;
      btn.classList.toggle('border-slate-900', active);
      btn.classList.toggle('text-slate-900', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('border-transparent', !active);
      btn.classList.toggle('text-slate-600', !active && reached);
      btn.classList.toggle('text-slate-400', !active && !reached);
      btn.classList.toggle('font-medium', !active);
      btn.classList.toggle('cursor-not-allowed', !reached);

      const dot = btn.querySelector('.ex-stage-dot');
      if (dot) {
        dot.classList.toggle('bg-slate-900', active);
        dot.classList.toggle('text-white', active || (!active && btnStage < currentStage));
        dot.classList.toggle('bg-emerald-600', !active && btnStage < currentStage);
        dot.classList.toggle('bg-slate-200', !active && btnStage >= currentStage);
        dot.classList.toggle('text-slate-600', !active && btnStage >= currentStage);
      }
    });

    builderModal.querySelectorAll('[data-ex-panel]').forEach((panel) => {
      panel.classList.toggle('hidden', panel.getAttribute('data-ex-panel') !== tabName);
    });

    if (stageIndicatorEl) stageIndicatorEl.textContent = `Stage ${currentStage} of 4`;
    if (prevStageBtn) prevStageBtn.classList.toggle('hidden', currentStage <= 1);
    if (nextStageBtn) nextStageBtn.classList.toggle('hidden', currentStage >= 4);
    if (saveBtn) saveBtn.classList.toggle('hidden', currentStage !== 4);
  }

  function validateStage(stageNum) {
    if (stageNum === 1) {
      const title = document.getElementById('eb-title').value.trim();
      if (!title) {
        toast('warning', 'Stage 1 incomplete', 'Please enter an Exam Title.');
        document.getElementById('eb-title').focus();
        return false;
      }
      const sAt = document.getElementById('eb-starts-at').value;
      const eAt = document.getElementById('eb-ends-at').value;
      if (sAt && eAt && new Date(eAt) <= new Date(sAt)) {
        toast('warning', 'Invalid Time Window', 'Ends At must be after Starts At.');
        return false;
      }
      const tMode = document.getElementById('eb-timer-mode').value;
      if (tMode === 'overall' && Number(document.getElementById('eb-duration').value || 0) < 1) {
        toast('warning', 'Invalid Duration', 'Duration must be at least 1 minute.');
        return false;
      }
      if (tMode === 'per_question' && Number(document.getElementById('eb-per-q-sec').value || 0) < 5) {
        toast('warning', 'Invalid Timer', 'Seconds per question must be at least 5.');
        return false;
      }
      return true;
    }

    if (stageNum === 2) {
      if (!builderSections.length) {
        toast('warning', 'Stage 2 incomplete', 'Add at least one section.');
        return false;
      }
      const tMode = document.getElementById('eb-timer-mode').value;
      let totalQ = 0;
      for (let i = 0; i < builderSections.length; i += 1) {
        const sec = builderSections[i];
        if (!String(sec.title || '').trim()) {
          toast('warning', 'Missing Section Title', `Section ${i + 1} needs a title.`);
          return false;
        }
        const qLen = (sec.questions || []).length;
        totalQ += qLen;
        if (tMode === 'sectional' && Number(sec.durationMinutes || 0) < 1) {
          toast('warning', 'Section Duration Required', `"${sec.title}" needs a duration in minutes.`);
          return false;
        }
        if (Number(sec.drawCount || 0) > qLen) {
          toast('warning', 'Invalid Draw Count', `"${sec.title}" draw count (${sec.drawCount}) exceeds its questions (${qLen}).`);
          return false;
        }
      }
      const status = document.getElementById('eb-status').value;
      if (status !== 'draft' && totalQ < 1) {
        toast('warning', 'No Questions Added', 'Add at least 1 question or set status to Draft.');
        return false;
      }
      return true;
    }

    if (stageNum === 3) {
      const tabLimit = Number(document.getElementById('eb-int-tablimit').value || 0);
      if (tabLimit < 0 || tabLimit > 50) {
        toast('warning', 'Invalid Tab Limit', 'Tab Switch Limit must be between 0 and 50.');
        return false;
      }
      return true;
    }

    if (stageNum === 4) {
      const passingPct = Number(document.getElementById('eb-passing-pct').value);
      if (Number.isNaN(passingPct) || passingPct < 0 || passingPct > 100) {
        toast('warning', 'Invalid Passing Percentage', 'Passing Percentage must be between 0 and 100.');
        return false;
      }
      if (document.getElementById('eb-access-mode').value === 'access_code' && !document.getElementById('eb-access-code').value.trim()) {
        toast('warning', 'Access Code Required', 'Enter an Access Code or change the Access Mode.');
        return false;
      }
      if (document.getElementById('eb-result-vis').value === 'scheduled_date' && !document.getElementById('eb-result-publish-at').value) {
        toast('warning', 'Publish Date Required', 'Choose a date & time for scheduled result release.');
        return false;
      }
      return true;
    }
    return true;
  }

  function syncConditionalFields() {
    const tMode = document.getElementById('eb-timer-mode').value;
    document.getElementById('eb-duration-wrap').classList.toggle('hidden', tMode !== 'overall');
    document.getElementById('eb-per-q-wrap').classList.toggle('hidden', tMode !== 'per_question');

    const mMode = document.getElementById('eb-marking-mode').value;
    document.getElementById('eb-uniform-marks-wrap').classList.toggle('hidden', mMode !== 'uniform');
    document.getElementById('eb-uniform-neg-wrap').classList.toggle('hidden', mMode !== 'uniform');

    const aMode = document.getElementById('eb-access-mode').value;
    document.getElementById('eb-access-code-wrap').classList.toggle('hidden', aMode !== 'access_code');

    const rVis = document.getElementById('eb-result-vis').value;
    document.getElementById('eb-result-publish-wrap').classList.toggle('hidden', rVis !== 'scheduled_date');

    const certWrap = document.getElementById('eb-cert-settings');
    const certChk = document.getElementById('eb-res-cert');
    if (certWrap && certChk) {
      certWrap.classList.toggle('hidden', !certChk.checked);
    }
  }

  function updateSummaryFooter() {
    const isUniform = document.getElementById('eb-marking-mode').value === 'uniform';
    const uMarks = Number(document.getElementById('eb-uniform-marks').value || 1);
    let qCount = 0;
    let totalMarks = 0;

    builderSections.forEach((sec) => {
      const qs = sec.questions || [];
      const draw = Number(sec.drawCount || 0);
      const eff = draw > 0 ? Math.min(draw, qs.length) : qs.length;
      qCount += qs.length;
      if (isUniform) {
        totalMarks += eff * uMarks;
      } else if (draw > 0 && qs.length > 0) {
        const avg = qs.reduce((s, q) => s + Number(q.marks || 0), 0) / qs.length;
        totalMarks += eff * avg;
      } else {
        totalMarks += qs.reduce((s, q) => s + Number(q.marks || 0), 0);
      }
    });

    const roundedTotal = Number(totalMarks.toFixed(2));
    const rawPct = Number(document.getElementById('eb-passing-pct')?.value ?? 40);
    const passingPct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 40;
    const reqMarks = Number(((roundedTotal * passingPct) / 100).toFixed(2));

    tabQCountEl.textContent = String(qCount);
    summaryFooterEl.textContent = `${builderSections.length} section${builderSections.length === 1 ? '' : 's'} · ${qCount} question${qCount === 1 ? '' : 's'} · ${roundedTotal} total marks`;
    if (passingMarksPreviewEl) {
      passingMarksPreviewEl.textContent = `Required: ${reqMarks} / ${roundedTotal} marks (${passingPct}% of full exam)`;
    }
  }

  function renderSections() {
    const isSectional = document.getElementById('eb-timer-mode').value === 'sectional';
    sectionsListEl.innerHTML = builderSections
      .map((sec, sIdx) => {
        const qs = sec.questions || [];
        return `
          <div class="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3" data-sec-idx="${sIdx}">
            <div class="flex flex-wrap items-center gap-2.5">
              <input type="text" data-sec-title="${sIdx}" value="${escapeHtml(sec.title)}" placeholder="Section Title" class="flex-1 min-w-[180px] rounded-xl border-slate-200 bg-white text-xs font-semibold" />
              ${
                isSectional
                  ? `<input type="number" min="1" max="600" data-sec-dur="${sIdx}" value="${sec.durationMinutes || 30}" placeholder="Min" class="w-20 rounded-xl border-slate-200 bg-white text-xs" title="Section duration (minutes)" />`
                  : ''
              }
              <div class="flex items-center gap-1 text-[11px] text-slate-600">
                <span>Draw:</span>
                <input type="number" min="0" max="500" data-sec-draw="${sIdx}" value="${sec.drawCount || 0}" class="w-16 rounded-xl border-slate-200 bg-white text-xs text-center" title="0 = all questions; >0 = random subset" />
              </div>
              <button type="button" data-open-picker="${sIdx}" class="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700">
                <i data-lucide="plus" class="size-3.5"></i> Add Questions
              </button>
              ${
                builderSections.length > 1
                  ? `<button type="button" data-remove-sec="${sIdx}" class="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove section"><i data-lucide="trash-2" class="size-4"></i></button>`
                  : ''
              }
            </div>

            ${
              qs.length === 0
                ? '<div class="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-400">No questions in this section yet. Click "Add Questions".</div>'
                : `<div class="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">${qs
                    .map(
                      (q, qIdx) => `
                    <div class="px-3 py-2 flex items-center gap-2 text-xs">
                      <span class="w-5 font-mono text-slate-400">${qIdx + 1}.</span>
                      <div class="flex-1 min-w-0">
                        <p class="font-medium text-slate-800 truncate">${escapeHtml(q.stemText || 'Question')}</p>
                        <div class="flex flex-wrap gap-1.5 text-[10px] text-slate-400 mt-0.5">
                          <span>${escapeHtml(q.type || '')}</span>
                          <span>${escapeHtml(q.visibility || '')}</span>
                        </div>
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        <input type="number" step="0.25" min="0" data-q-marks="${sIdx}:${qIdx}" value="${q.marks ?? 1}" class="w-14 rounded-lg border-slate-200 py-1 text-[11px] text-center" title="Marks" />
                        <input type="number" step="0.25" min="0" data-q-neg="${sIdx}:${qIdx}" value="${q.negativeMarks ?? 0}" class="w-14 rounded-lg border-slate-200 py-1 text-[11px] text-center" title="Negative marks" />
                        <button type="button" data-remove-q="${sIdx}:${qIdx}" class="rounded p-1 text-slate-400 hover:text-rose-600" title="Remove">&times;</button>
                      </div>
                    </div>
                  `
                    )
                    .join('')}</div>`
            }
          </div>
        `;
      })
      .join('');

    updateSummaryFooter();
    if (window.lucide) window.lucide.createIcons();
  }

  async function loadExams() {
    const params = new URLSearchParams({
      page: String(listState.page),
      status: listState.status,
      examType: listState.examType,
    });
    if (listState.search) params.set('search', listState.search);

    const res = await fetch(`/api/org/exams?${params.toString()}`);
    const json = await res.json();
    if (!res.ok) {
      listEl.innerHTML = `<div class="p-8 text-center text-sm text-rose-600">${escapeHtml(json.message || 'Failed to load')}</div>`;
      return;
    }

    const stats = json.data.stats || {};
    Object.entries(stats).forEach(([k, v]) => {
      const el = document.getElementById(`ex-stat-${k}`);
      if (el) el.textContent = String(v);
    });

    const items = json.data.items || [];
    const pag = json.data.pagination;

    if (!items.length) {
      listEl.innerHTML = `
        <div class="p-12 text-center space-y-2">
          <p class="text-sm font-semibold text-slate-800">No exams created yet</p>
          <p class="text-xs text-slate-500">Click "Create Exam" to build a scheduled exam or mock test from your Question Bank.</p>
        </div>
      `;
    } else {
      listEl.innerHTML = items
        .map((ex) => {
          const win =
            ex.timing?.startsAt && ex.timing?.endsAt
              ? `${new Date(ex.timing.startsAt).toLocaleDateString()} → ${new Date(ex.timing.endsAt).toLocaleDateString()}`
              : 'Flexible / No window';

          return `
            <div class="p-4 sm:px-5 hover:bg-slate-50/70 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div class="space-y-1.5 min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  ${statusBadge(ex.status)}
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 uppercase">${escapeHtml(ex.examType)}</span>
                  <span class="text-sm font-bold text-slate-900 truncate">${escapeHtml(ex.title)}</span>
                </div>
                <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span>${ex.sections?.length || 0} section(s) · ${ex.questionCount} questions (${ex.totalMarks} marks)</span>
                  <span>Timer: ${escapeHtml(ex.timing?.timerMode || 'overall')} (${ex.timing?.durationMinutes || 60}m)</span>
                  <span>Window: ${escapeHtml(win)}</span>
                  <span>Results: ${escapeHtml((ex.resultRules?.visibility || 'after_exam_ends').replace(/_/g, ' '))}</span>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                <a href="/org/exams/${escapeHtml(ex.id)}/responses" class="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100">Responses</a>
                <button type="button" data-ex-action="edit" data-id="${escapeHtml(ex.id)}" class="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Edit</button>
                <button type="button" data-ex-action="copy-link" data-id="${escapeHtml(ex.id)}" class="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50" title="Copy direct exam link">Copy Link</button>
                <button type="button" data-ex-action="copy-whatsapp" data-id="${escapeHtml(ex.id)}" data-title="${escapeHtml(ex.title)}" data-qcount="${ex.questionCount || 0}" data-dur="${ex.timing?.durationMinutes || 60}" data-marks="${ex.totalMarks || 0}" data-starts="${escapeHtml(ex.timing?.startsAt || '')}" data-ends="${escapeHtml(ex.timing?.endsAt || '')}" class="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100" title="Copy WhatsApp invite message">WhatsApp</button>
                ${
                  ex.status === 'draft'
                    ? `<button type="button" data-ex-action="publish" data-id="${escapeHtml(ex.id)}" class="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700">Publish</button>`
                    : ''
                }
                ${
                  ['scheduled', 'active'].includes(ex.status)
                    ? `<button type="button" data-ex-action="complete" data-id="${escapeHtml(ex.id)}" class="rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700" title="Complete exam and release Private Until Exam questions">Complete Exam</button>`
                    : ''
                }
                <button type="button" data-ex-action="duplicate" data-id="${escapeHtml(ex.id)}" class="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">Duplicate</button>
                <button type="button" data-ex-action="archive" data-id="${escapeHtml(ex.id)}" class="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Archive"><i data-lucide="archive" class="size-4"></i></button>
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
  }

  function openBuilder(exam = null) {
    builderForm.reset();
    maxReachedStage = exam ? 4 : 1;
    goToStage(1);

    if (exam) {
      builderTitle.textContent = 'Edit Exam';
      document.getElementById('eb-id').value = exam.id;
      document.getElementById('eb-title').value = exam.title || '';
      document.getElementById('eb-type').value = exam.examType || 'scheduled';
      document.getElementById('eb-status').value = exam.status === 'archived' ? 'draft' : exam.status || 'draft';
      document.getElementById('eb-syllabus').value = exam.syllabus?.id || '';
      document.getElementById('eb-description').value = exam.description || '';
      document.getElementById('eb-instructions').value = exam.instructions || '';

      const t = exam.timing || {};
      document.getElementById('eb-starts-at').value = t.startsAt ? toLocalDateTimeValue(new Date(t.startsAt)) : '';
      document.getElementById('eb-ends-at').value = t.endsAt ? toLocalDateTimeValue(new Date(t.endsAt)) : '';
      document.getElementById('eb-late-cutoff').value = t.lateEntryCutoffMinutes ?? 0;
      document.getElementById('eb-timer-mode').value = t.timerMode || 'overall';
      document.getElementById('eb-duration').value = t.durationMinutes ?? 60;
      document.getElementById('eb-per-q-sec').value = t.perQuestionSeconds ?? 60;
      document.getElementById('eb-grace-sec').value = t.graceSeconds ?? 10;
      document.getElementById('eb-hard-cutoff').checked = t.hardCutoffAtEnd !== false;

      const sh = exam.shuffle || {};
      document.getElementById('eb-shuffle-sections').checked = Boolean(sh.sections);
      document.getElementById('eb-shuffle-questions').checked = Boolean(sh.questions);
      document.getElementById('eb-shuffle-options').checked = Boolean(sh.options);

      const nav = exam.navigation || {};
      document.getElementById('eb-nav-section-switch').checked = nav.allowSectionSwitch !== false;
      document.getElementById('eb-nav-back').checked = nav.allowBackNavigation !== false;
      document.getElementById('eb-nav-skip').checked = nav.allowQuestionSkip !== false;
      document.getElementById('eb-nav-palette').checked = nav.showQuestionPalette !== false;
      document.getElementById('eb-nav-review').checked = nav.markForReview !== false;

      const intg = exam.integrity || {};
      document.getElementById('eb-int-fullscreen').checked = Boolean(intg.requireFullscreen);
      document.getElementById('eb-int-copypaste').checked = Boolean(intg.disableCopyPaste);
      document.getElementById('eb-int-calc').checked = Boolean(intg.showCalculator);
      document.getElementById('eb-int-tablimit').value = intg.tabSwitchLimit ?? 0;

      const sc = exam.scoring || {};
      document.getElementById('eb-marking-mode').value = sc.markingMode || 'per_question';
      document.getElementById('eb-uniform-marks').value = sc.uniformMarks ?? 1;
      document.getElementById('eb-uniform-neg').value = sc.uniformNegativeMarks ?? 0;
      document.getElementById('eb-passing-pct').value = sc.passingPercentage ?? 40;
      document.getElementById('eb-partial-multi').checked = Boolean(sc.partialMarkingForMulti);

      const ac = exam.access || {};
      document.getElementById('eb-access-mode').value = ac.mode || 'org_candidates';
      document.getElementById('eb-access-code').value = ac.accessCode || '';
      document.getElementById('eb-attempts-allowed').value = ac.attemptsAllowed ?? 1;
      document.getElementById('eb-cooldown-min').value = ac.cooldownMinutes ?? 0;

      const rr = exam.resultRules || {};
      document.getElementById('eb-result-vis').value = rr.visibility || 'after_exam_ends';
      document.getElementById('eb-result-publish-at').value = rr.publishAt ? toLocalDateTimeValue(new Date(rr.publishAt)) : '';
      document.getElementById('eb-res-score').checked = rr.showScore !== false;
      document.getElementById('eb-res-rank').checked = rr.showRankAndPercentile !== false;
      document.getElementById('eb-res-answers').checked = rr.showCorrectAnswers !== false;
      document.getElementById('eb-res-expl').checked = rr.showExplanations !== false;
      document.getElementById('eb-res-responses').checked = rr.showCandidateResponses !== false;
      document.getElementById('eb-res-mistake').checked = rr.allowMistakeAnalyser !== false;
      document.getElementById('eb-res-cert').checked = Boolean(rr.allowCertificate);

      const cc = exam.certificate || {};
      document.getElementById('eb-cert-criteria').value = cc.criteria || 'all_submitted';
      document.getElementById('eb-cert-theme').value = cc.theme || 'navy_gold';
      document.getElementById('eb-cert-title').value = cc.title || 'Certificate of Achievement';
      document.getElementById('eb-cert-sig-name').value = cc.signatoryName || '';
      document.getElementById('eb-cert-sig-title').value = cc.signatoryTitle || 'Controller of Examinations';

      builderSections = (exam.sections || []).map((s) => ({
        sectionId: s.sectionId,
        title: s.title,
        durationMinutes: s.durationMinutes,
        drawCount: s.drawCount || 0,
        questions: (s.questions || []).map((q) => ({ ...q })),
      }));
    } else {
      builderTitle.textContent = 'Create Exam';
      document.getElementById('eb-id').value = '';
      document.getElementById('eb-res-cert').checked = true;
      document.getElementById('eb-cert-criteria').value = 'all_submitted';
      document.getElementById('eb-cert-theme').value = 'navy_gold';
      document.getElementById('eb-cert-title').value = 'Certificate of Achievement';
      document.getElementById('eb-cert-sig-name').value = '';
      document.getElementById('eb-cert-sig-title').value = 'Controller of Examinations';
      builderSections = [{ title: 'Section A', durationMinutes: null, drawCount: 0, questions: [] }];
    }

    syncConditionalFields();
    renderSections();
    builderModal.classList.remove('hidden');
  }

  async function loadPickableQuestions() {
    const params = new URLSearchParams({
      page: String(pickerState.page),
      limit: '15',
      scope: pickerScope.value,
      type: pickerType.value,
    });
    if (pickerSearch.value.trim()) params.set('search', pickerSearch.value.trim());
    const activeSyl = pickerState.syllabus || (pickerSyllabus ? pickerSyllabus.value : '');
    if (activeSyl) params.set('syllabus', activeSyl);
    if (pickerState.node) params.set('node', pickerState.node);
    if (pickerSet.value) params.set('questionSet', pickerSet.value);
    if (pickerDiff && pickerDiff.value !== 'all') params.set('difficulty', pickerDiff.value);
    if (pickerPyq && pickerPyq.value !== 'all') params.set('pyqOnly', pickerPyq.value);

    const res = await fetch(`/api/org/exams/pickable-questions?${params.toString()}`);
    const json = await res.json();
    if (!res.ok) return;

    const used = usedQuestionIdsSet();
    const items = json.data.items || [];
    const pag = json.data.pagination;
    pickerState.items.clear();
    items.forEach((q) => pickerState.items.set(q.id, q));

    pickerListEl.innerHTML = items.length
      ? items
          .map((q) => {
            const already = used.has(q.id);
            return `
              <div class="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50">
                <div class="min-w-0 flex-1">
                  <p class="font-medium text-slate-900 truncate">${escapeHtml(q.stemText)}</p>
                  <div class="flex flex-wrap gap-2 text-[10px] text-slate-500 mt-0.5">
                    <span>${escapeHtml(q.type)}</span>
                    <span class="capitalize">${escapeHtml(q.difficulty)}</span>
                    <span>${q.marks}m / -${q.negativeMarks}m</span>
                    ${
                      q.pyq?.isPyq
                        ? `<span class="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800 ring-1 ring-orange-200">PYQ${
                            q.pyq.examName || q.pyq.year || q.pyq.session
                              ? ` · ${escapeHtml([q.pyq.examName, q.pyq.year, q.pyq.session].filter(Boolean).join(' '))}`
                              : ''
                          }</span>`
                        : ''
                    }
                    ${q.questionSet ? `<span class="text-amber-700 font-semibold">${escapeHtml(q.questionSet)}</span>` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  data-pick-q="${escapeHtml(q.id)}"
                  ${already ? 'disabled' : ''}
                  class="shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
                    already ? 'bg-emerald-50 text-emerald-700 cursor-default' : 'bg-slate-900 text-white hover:bg-slate-800'
                  }"
                >
                  ${already ? 'Added ✓' : '+ Add'}
                </button>
              </div>
            `;
          })
          .join('')
      : '<div class="p-8 text-center text-xs text-slate-400">No active questions match your filter.</div>';

    pickerPageInfo.textContent = `Page ${pag.page} of ${pag.totalPages}`;
    pickerPrev.disabled = pag.page <= 1;
    pickerNext.disabled = pag.page >= pag.totalPages;
  }

  // Events
  document.getElementById('ex-open-create-btn').addEventListener('click', () => openBuilder(null));
  builderModal.querySelectorAll('[data-close-builder]').forEach((el) =>
    el.addEventListener('click', () => builderModal.classList.add('hidden'))
  );
  builderModal.querySelectorAll('.ex-tab-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      const targetStage = Number(btn.getAttribute('data-stage') || 1);
      if (targetStage <= maxReachedStage) {
        goToStage(targetStage);
      } else {
        toast('info', 'Step-by-step Required', 'Please complete the current stage and click Next Stage.');
      }
    })
  );

  if (prevStageBtn) {
    prevStageBtn.addEventListener('click', () => {
      if (currentStage > 1) goToStage(currentStage - 1);
    });
  }
  if (nextStageBtn) {
    nextStageBtn.addEventListener('click', () => {
      if (!validateStage(currentStage)) return;
      if (currentStage < 4) goToStage(currentStage + 1);
    });
  }

  builderModal.querySelectorAll('.ex-window-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const days = Number(chip.getAttribute('data-window-days'));
      const start = new Date();
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      document.getElementById('eb-starts-at').value = toLocalDateTimeValue(start);
      document.getElementById('eb-ends-at').value = toLocalDateTimeValue(end);
    });
  });

  ['eb-timer-mode', 'eb-marking-mode', 'eb-access-mode', 'eb-result-vis', 'eb-res-cert'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      syncConditionalFields();
      renderSections();
    });
  });
  document.getElementById('eb-uniform-marks').addEventListener('input', updateSummaryFooter);
  document.getElementById('eb-passing-pct').addEventListener('input', updateSummaryFooter);

  document.getElementById('eb-add-section-btn').addEventListener('click', () => {
    const letter = String.fromCharCode(65 + builderSections.length);
    builderSections.push({ title: `Section ${letter}`, durationMinutes: 30, drawCount: 0, questions: [] });
    renderSections();
  });

  sectionsListEl.addEventListener('input', (e) => {
    const t = e.target;
    if (t.hasAttribute('data-sec-title')) {
      builderSections[Number(t.getAttribute('data-sec-title'))].title = t.value;
    } else if (t.hasAttribute('data-sec-dur')) {
      builderSections[Number(t.getAttribute('data-sec-dur'))].durationMinutes = Number(t.value || 30);
    } else if (t.hasAttribute('data-sec-draw')) {
      builderSections[Number(t.getAttribute('data-sec-draw'))].drawCount = Math.max(0, Number(t.value || 0));
      updateSummaryFooter();
    } else if (t.hasAttribute('data-q-marks')) {
      const [sIdx, qIdx] = t.getAttribute('data-q-marks').split(':').map(Number);
      builderSections[sIdx].questions[qIdx].marks = Number(t.value || 0);
      updateSummaryFooter();
    } else if (t.hasAttribute('data-q-neg')) {
      const [sIdx, qIdx] = t.getAttribute('data-q-neg').split(':').map(Number);
      builderSections[sIdx].questions[qIdx].negativeMarks = Number(t.value || 0);
    }
  });

  sectionsListEl.addEventListener('click', (e) => {
    const pickBtn = e.target.closest('[data-open-picker]');
    if (pickBtn) {
      pickerState.sectionIdx = Number(pickBtn.getAttribute('data-open-picker'));
      pickerState.page = 1;
      pickerSectionName.textContent = builderSections[pickerState.sectionIdx]?.title || 'Section';
      pickerModal.classList.remove('hidden');
      loadPickableQuestions();
      return;
    }
    const remSec = e.target.closest('[data-remove-sec]');
    if (remSec) {
      builderSections.splice(Number(remSec.getAttribute('data-remove-sec')), 1);
      renderSections();
      return;
    }
    const remQ = e.target.closest('[data-remove-q]');
    if (remQ) {
      const [sIdx, qIdx] = remQ.getAttribute('data-remove-q').split(':').map(Number);
      builderSections[sIdx].questions.splice(qIdx, 1);
      renderSections();
    }
  });

  // Picker events
  pickerModal.querySelectorAll('[data-close-picker]').forEach((el) =>
    el.addEventListener('click', () => pickerModal.classList.add('hidden'))
  );
  let pickerTimer;
  pickerSearch.addEventListener('input', () => {
    clearTimeout(pickerTimer);
    pickerTimer = setTimeout(() => {
      pickerState.page = 1;
      loadPickableQuestions();
    }, 250);
  });
  function renderPickerTree() {
    if (!epTreeBody) return;
    const q = (epTreeSearch?.value || '').trim().toLowerCase();
    if (!syllabiData.length) {
      epTreeBody.innerHTML = '<p class="p-2 text-[11px] text-slate-400">No syllabi found.</p>';
      return;
    }
    const allActive = !pickerState.syllabus && !pickerState.node;
    let html = `<button type="button" data-ep-all class="w-full text-left px-2 py-1 rounded-lg text-[11px] ${allActive ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700 hover:bg-white font-medium'}">All Questions</button>`;
    for (const s of syllabiData) {
      const nodes = s.nodes || [];
      const matching = q ? nodes.filter((n) => n.title.toLowerCase().includes(q)) : nodes;
      if (q && !s.title.toLowerCase().includes(q) && matching.length === 0) continue;
      const isExp = Boolean(q) || epExpandedSyllabi.has(s.id) || pickerState.syllabus === s.id;
      const isSylAct = pickerState.syllabus === s.id && !pickerState.node;
      html += `
        <div class="pt-0.5">
          <div class="flex items-center gap-1">
            <button type="button" data-ep-toggle="${escapeHtml(s.id)}" class="p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0">
              <i data-lucide="${isExp ? 'chevron-down' : 'chevron-right'}" class="size-3"></i>
            </button>
            <button type="button" data-ep-syl="${escapeHtml(s.id)}" class="flex-1 min-w-0 text-left px-1.5 py-1 rounded-lg text-[11px] truncate ${isSylAct ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-800 hover:bg-white font-semibold'}">${escapeHtml(s.title)}</button>
          </div>
          ${isExp && matching.length ? `<div class="ml-3.5 pl-1.5 border-l border-slate-200 mt-0.5 space-y-0.5">${matching.map((n) => {
            const isAct = pickerState.syllabus === s.id && pickerState.node === n.id;
            const pad = Math.min(3, Number(n.depth || 0)) * 8;
            return `<button type="button" data-ep-node="${escapeHtml(s.id)}:${escapeHtml(n.id)}" style="padding-left:${6 + pad}px" class="w-full text-left pr-1.5 py-0.5 rounded text-[11px] truncate ${isAct ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-600 hover:bg-white'}">${escapeHtml(n.title)}</button>`;
          }).join('')}</div>` : ''}
        </div>
      `;
    }
    epTreeBody.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
  }

  if (epTreeBody) {
    epTreeBody.addEventListener('click', (e) => {
      const tog = e.target.closest('[data-ep-toggle]');
      if (tog) {
        const sid = tog.getAttribute('data-ep-toggle');
        if (epExpandedSyllabi.has(sid)) epExpandedSyllabi.delete(sid);
        else epExpandedSyllabi.add(sid);
        renderPickerTree();
        return;
      }
      if (e.target.closest('[data-ep-all]')) {
        pickerState.syllabus = '';
        pickerState.node = '';
        if (pickerSyllabus) pickerSyllabus.value = '';
        pickerState.page = 1;
        renderPickerTree();
        loadPickableQuestions();
        return;
      }
      const sylBtn = e.target.closest('[data-ep-syl]');
      if (sylBtn) {
        const sid = sylBtn.getAttribute('data-ep-syl');
        pickerState.syllabus = sid;
        pickerState.node = '';
        epExpandedSyllabi.add(sid);
        if (pickerSyllabus) pickerSyllabus.value = sid;
        pickerState.page = 1;
        renderPickerTree();
        loadPickableQuestions();
        return;
      }
      const nodeBtn = e.target.closest('[data-ep-node]');
      if (nodeBtn) {
        const [sid, nid] = nodeBtn.getAttribute('data-ep-node').split(':');
        pickerState.syllabus = sid;
        pickerState.node = nid;
        epExpandedSyllabi.add(sid);
        if (pickerSyllabus) pickerSyllabus.value = sid;
        pickerState.page = 1;
        renderPickerTree();
        loadPickableQuestions();
      }
    });
  }
  if (epTreeSearch) epTreeSearch.addEventListener('input', renderPickerTree);
  if (epTreeReset) {
    epTreeReset.addEventListener('click', () => {
      pickerState.syllabus = '';
      pickerState.node = '';
      if (pickerSyllabus) pickerSyllabus.value = '';
      pickerState.page = 1;
      renderPickerTree();
      loadPickableQuestions();
    });
  }
  if (pickerSyllabus) {
    pickerSyllabus.addEventListener('change', () => {
      pickerState.syllabus = pickerSyllabus.value;
      pickerState.node = '';
      if (pickerState.syllabus) epExpandedSyllabi.add(pickerState.syllabus);
      renderPickerTree();
    });
  }
  renderPickerTree();

  [pickerScope, pickerSyllabus, pickerSet, pickerType, pickerDiff, pickerPyq].filter(Boolean).forEach((el) =>
    el.addEventListener('change', () => {
      pickerState.page = 1;
      loadPickableQuestions();
    })
  );
  if (pickerAddAllBtn) {
    pickerAddAllBtn.addEventListener('click', () => {
      const used = usedQuestionIdsSet();
      let addedCount = 0;
      pickerState.items.forEach((q) => {
        if (used.has(q.id)) return;
        used.add(q.id);
        builderSections[pickerState.sectionIdx].questions.push({
          id: q.id,
          stemText: q.stemText,
          type: q.type,
          visibility: q.sharing?.visibility || 'private',
          marks: q.marks ?? 1,
          negativeMarks: q.negativeMarks ?? 0,
        });
        addedCount += 1;
      });
      if (addedCount > 0) {
        renderSections();
        loadPickableQuestions();
        toast('success', 'Added', `${addedCount} question${addedCount === 1 ? '' : 's'} added to section.`);
      } else {
        toast('info', 'Nothing to add', 'All questions on this page are already in the exam.');
      }
    });
  }
  pickerPrev.addEventListener('click', () => {
    if (pickerState.page > 1) {
      pickerState.page -= 1;
      loadPickableQuestions();
    }
  });
  pickerNext.addEventListener('click', () => {
    pickerState.page += 1;
    loadPickableQuestions();
  });
  pickerListEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-q]');
    if (!btn || btn.disabled) return;
    const q = pickerState.items.get(btn.getAttribute('data-pick-q'));
    if (!q) return;
    if (usedQuestionIdsSet().has(q.id)) return;
    builderSections[pickerState.sectionIdx].questions.push({
      id: q.id,
      stemText: q.stemText,
      type: q.type,
      visibility: q.sharing?.visibility || 'private',
      marks: q.marks ?? 1,
      negativeMarks: q.negativeMarks ?? 0,
    });
    btn.disabled = true;
    btn.textContent = 'Added ✓';
    btn.className = 'shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 cursor-default';
    renderSections();
  });

  // Save Exam (only allowed after passing through all 4 stages)
  builderForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (currentStage < 4) {
      if (validateStage(currentStage)) goToStage(currentStage + 1);
      return;
    }
    if (!validateStage(4)) return;
    const id = document.getElementById('eb-id').value;
    const sAt = document.getElementById('eb-starts-at').value;
    const eAt = document.getElementById('eb-ends-at').value;
    const pubAt = document.getElementById('eb-result-publish-at').value;

    const payload = {
      title: document.getElementById('eb-title').value.trim(),
      description: document.getElementById('eb-description').value.trim(),
      examType: document.getElementById('eb-type').value,
      syllabus: document.getElementById('eb-syllabus').value || null,
      instructions: document.getElementById('eb-instructions').value.trim(),
      status: document.getElementById('eb-status').value,
      timing: {
        startsAt: sAt ? new Date(sAt).toISOString() : null,
        endsAt: eAt ? new Date(eAt).toISOString() : null,
        timerMode: document.getElementById('eb-timer-mode').value,
        durationMinutes: Number(document.getElementById('eb-duration').value || 60),
        perQuestionSeconds: Number(document.getElementById('eb-per-q-sec').value || 60),
        lateEntryCutoffMinutes: Number(document.getElementById('eb-late-cutoff').value || 0),
        hardCutoffAtEnd: document.getElementById('eb-hard-cutoff').checked,
        graceSeconds: Number(document.getElementById('eb-grace-sec').value || 10),
      },
      sections: builderSections.map((sec, idx) => ({
        sectionId: sec.sectionId,
        title: (sec.title || `Section ${idx + 1}`).trim(),
        order: idx,
        durationMinutes: sec.durationMinutes ? Number(sec.durationMinutes) : null,
        drawCount: Number(sec.drawCount || 0),
        questions: (sec.questions || []).map((q, qIdx) => ({
          question: q.id,
          order: qIdx,
          marks: Number(q.marks ?? 1),
          negativeMarks: Number(q.negativeMarks ?? 0),
        })),
      })),
      shuffle: {
        sections: document.getElementById('eb-shuffle-sections').checked,
        questions: document.getElementById('eb-shuffle-questions').checked,
        options: document.getElementById('eb-shuffle-options').checked,
      },
      navigation: {
        allowSectionSwitch: document.getElementById('eb-nav-section-switch').checked,
        allowBackNavigation: document.getElementById('eb-nav-back').checked,
        allowQuestionSkip: document.getElementById('eb-nav-skip').checked,
        showQuestionPalette: document.getElementById('eb-nav-palette').checked,
        markForReview: document.getElementById('eb-nav-review').checked,
      },
      scoring: {
        markingMode: document.getElementById('eb-marking-mode').value,
        uniformMarks: Number(document.getElementById('eb-uniform-marks').value || 1),
        uniformNegativeMarks: Number(document.getElementById('eb-uniform-neg').value || 0),
        partialMarkingForMulti: document.getElementById('eb-partial-multi').checked,
        passingPercentage: Number(document.getElementById('eb-passing-pct').value ?? 40),
        roundScoreTo: 'none',
      },
      resultRules: {
        visibility: document.getElementById('eb-result-vis').value,
        publishAt: pubAt ? new Date(pubAt).toISOString() : null,
        showScore: document.getElementById('eb-res-score').checked,
        showRankAndPercentile: document.getElementById('eb-res-rank').checked,
        showCorrectAnswers: document.getElementById('eb-res-answers').checked,
        showExplanations: document.getElementById('eb-res-expl').checked,
        showCandidateResponses: document.getElementById('eb-res-responses').checked,
        allowMistakeAnalyser: document.getElementById('eb-res-mistake').checked,
        allowCertificate: document.getElementById('eb-res-cert').checked,
      },
      certificate: {
        criteria: document.getElementById('eb-cert-criteria').value || 'all_submitted',
        theme: document.getElementById('eb-cert-theme').value || 'navy_gold',
        title: document.getElementById('eb-cert-title').value.trim() || 'Certificate of Achievement',
        signatoryName: document.getElementById('eb-cert-sig-name').value.trim(),
        signatoryTitle: document.getElementById('eb-cert-sig-title').value.trim() || 'Controller of Examinations',
      },
      access: {
        mode: document.getElementById('eb-access-mode').value,
        accessCode: document.getElementById('eb-access-code').value.trim(),
        attemptsAllowed: Number(document.getElementById('eb-attempts-allowed').value ?? 1),
        cooldownMinutes: Number(document.getElementById('eb-cooldown-min').value || 0),
      },
      integrity: {
        requireFullscreen: document.getElementById('eb-int-fullscreen').checked,
        tabSwitchLimit: Number(document.getElementById('eb-int-tablimit').value || 0),
        disableCopyPaste: document.getElementById('eb-int-copypaste').checked,
        showCalculator: document.getElementById('eb-int-calc').checked,
      },
    };

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      const url = id ? `/api/org/exams/${encodeURIComponent(id)}` : '/api/org/exams';
      const method = id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Save failed', json.message || 'Check exam fields.');
        return;
      }
      toast('success', 'Saved', json.message);
      builderModal.classList.add('hidden');
      loadExams();
    } catch {
      toast('error', 'Network error', 'Failed to save exam.');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Exam';
    }
  });

  // List filters & actions
  let listTimer;
  filterSearch.addEventListener('input', () => {
    clearTimeout(listTimer);
    listTimer = setTimeout(() => {
      listState.search = filterSearch.value.trim();
      listState.page = 1;
      loadExams();
    }, 250);
  });
  filterStatus.addEventListener('change', () => {
    listState.status = filterStatus.value;
    listState.page = 1;
    loadExams();
  });
  filterType.addEventListener('change', () => {
    listState.examType = filterType.value;
    listState.page = 1;
    loadExams();
  });
  prevBtn.addEventListener('click', () => {
    if (listState.page > 1) {
      listState.page -= 1;
      loadExams();
    }
  });
  nextBtn.addEventListener('click', () => {
    listState.page += 1;
    loadExams();
  });

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-ex-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-ex-action');
    const id = btn.getAttribute('data-id');

    if (action === 'copy-link') {
      const url = `${window.location.origin}/exams?exam=${encodeURIComponent(id)}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast('success', 'Link Copied', 'Direct exam link copied to clipboard.');
      } else {
        window.prompt('Copy exam link:', url);
      }
      return;
    }
    if (action === 'copy-whatsapp') {
      const url = `${window.location.origin}/exams?exam=${encodeURIComponent(id)}`;
      const title = btn.getAttribute('data-title') || 'Exam';
      const qCount = btn.getAttribute('data-qcount') || '0';
      const dur = btn.getAttribute('data-dur') || '60';
      const marks = btn.getAttribute('data-marks') || '0';
      const sRaw = btn.getAttribute('data-starts');
      const eRaw = btn.getAttribute('data-ends');
      const lines = [
        `📝 *${title}*`,
        `━━━━━━━━━━━━━━━━━━`,
        `❓ *Questions:* ${qCount}`,
        `🏆 *Total Marks:* ${marks}`,
        `⏱ *Duration:* ${dur} mins`,
      ];
      if (sRaw) lines.push(`🟢 *Starts:* ${new Date(sRaw).toLocaleString()}`);
      if (eRaw) lines.push(`🔴 *Ends:* ${new Date(eRaw).toLocaleString()}`);
      lines.push('', '👉 *Attempt Exam Now:*', url);
      const msg = lines.join('\n');
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(msg);
        toast('success', 'WhatsApp Message Copied', 'Ready to paste in WhatsApp!');
      } else {
        window.prompt('Copy WhatsApp message:', msg);
      }
      return;
    }
    if (action === 'edit') {
      const res = await fetch(`/api/org/exams/${encodeURIComponent(id)}`);
      const json = await res.json();
      if (res.ok) openBuilder(json.data);
    } else if (action === 'publish' || action === 'complete') {
      const nextStatus = action === 'publish' ? 'active' : 'completed';
      const res = await fetch(`/api/org/exams/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) toast('error', 'Failed', json.message);
      else {
        toast('success', 'Updated', json.message);
        loadExams();
      }
    } else if (action === 'duplicate') {
      const res = await fetch(`/api/org/exams/${encodeURIComponent(id)}/duplicate`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken() },
      });
      const json = await res.json();
      if (!res.ok) toast('error', 'Failed', json.message);
      else {
        toast('success', 'Duplicated', json.message);
        loadExams();
      }
    } else if (action === 'archive') {
      const res = await fetch(`/api/org/exams/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-CSRF-Token': csrfToken() },
      });
      const json = await res.json();
      if (!res.ok) toast('error', 'Failed', json.message);
      else {
        toast('success', 'Archived', json.message);
        loadExams();
      }
    }
  });

  loadExams();
})();
