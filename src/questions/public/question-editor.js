/**
 * Question Authoring & Editing Modal (TinyMCE + Presets + Save & Add Next + Live Duplicate Detection)
 */
(function () {
  'use strict';

  const modal = document.getElementById('qb-editor-modal');
  const form = document.getElementById('qb-editor-form');
  if (!modal || !form) return;

  const titleEl = document.getElementById('qb-editor-title');
  const idInput = document.getElementById('qe-id');
  const typeSelect = document.getElementById('qe-type');
  const diffSelect = document.getElementById('qe-difficulty');
  const statusSelect = document.getElementById('qe-status');
  const questionSetInput = document.getElementById('qe-question-set');
  const langInput = document.getElementById('qe-language');

  const optionsSection = document.getElementById('qe-options-section');
  const optionsList = document.getElementById('qe-options-list');
  const addOptionBtn = document.getElementById('qe-add-option-btn');
  const numericalSection = document.getElementById('qe-numerical-section');
  const numericValueInput = document.getElementById('qe-numeric-value');
  const numericTolInput = document.getElementById('qe-numeric-tolerance');
  const shortSection = document.getElementById('qe-short-answer-section');
  const shortAnswersInput = document.getElementById('qe-short-answers');
  const shortCaseInput = document.getElementById('qe-short-case-sensitive');

  const syllabusSelect = document.getElementById('qe-syllabus');
  const nodesSearchWrap = document.getElementById('qe-nodes-search-wrap');
  const nodesSearchInput = document.getElementById('qe-nodes-search');
  const nodesPickerWrap = document.getElementById('qe-nodes-picker-wrap');
  const nodesChipsEl = document.getElementById('qe-nodes-chips');
  const nodesCountEl = document.getElementById('qe-nodes-count');
  const nodesChecklistEl = document.getElementById('qe-nodes-checklist');
  const nodesClearBtn = document.getElementById('qe-nodes-clear');
  const marksInput = document.getElementById('qe-marks');
  const negMarksInput = document.getElementById('qe-negative-marks');
  const timeInput = document.getElementById('qe-time-seconds');
  const tagsInput = document.getElementById('qe-tags');

  const visibilityInput = document.getElementById('qe-visibility');
  const publicAfterWrap = document.getElementById('qe-public-after-wrap');
  const publicAfterInput = document.getElementById('qe-public-after');
  const clearEmbargoDateBtn = document.getElementById('qe-clear-embargo-date');
  const allowCloneWrap = document.getElementById('qe-allow-clone-wrap');
  const allowCloneInput = document.getElementById('qe-allow-clone');
  const appearsPreviewEl = document.getElementById('qe-appears-preview');

  const saveBtn = document.getElementById('qe-save-btn');
  const saveNextBtn = document.getElementById('qe-save-next-btn');
  const resetDefaultsBtn = document.getElementById('qe-reset-defaults-btn');
  const smartPasteInput = document.getElementById('qe-smart-paste');
  const smartPasteBtn = document.getElementById('qe-smart-paste-btn');

  let syllabiCache = [];
  let selectedNodeIds = new Set();
  let editorsReady = false;

  const DEFAULTS_STORAGE_KEY = 'ep_qb_last_defaults';

  function loadPreviousDefaults() {
    try {
      const raw = window.localStorage.getItem(DEFAULTS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function savePreviousDefaults(payload) {
    try {
      window.localStorage.setItem(
        DEFAULTS_STORAGE_KEY,
        JSON.stringify({
          type: payload.type,
          difficulty: payload.difficulty,
          status: payload.status,
          questionSet: payload.questionSet,
          language: payload.language,
          marks: payload.marks,
          negativeMarks: payload.negativeMarks,
          estimatedTimeSeconds: payload.estimatedTimeSeconds,
          tags: payload.tags,
          visibility: payload.sharing?.visibility || 'private',
          publicAfter: payload.sharing?.publicAfter || null,
          allowClone: payload.sharing?.allowClone !== false,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }

  function applyStandardDefaults() {
    typeSelect.value = 'mcq_single';
    diffSelect.value = 'medium';
    statusSelect.value = 'active';
    questionSetInput.value = '';
    langInput.value = 'en';
    marksInput.value = 1;
    negMarksInput.value = 0;
    timeInput.value = 60;
    tagsInput.value = '';
    allowCloneInput.checked = true;
    publicAfterInput.value = '';
    applyPreset('private');
    syncTypeSections();
    renderOptionRows([]);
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

  function toLocalDateTimeValue(date) {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  }

  function setEmbargoDays(days) {
    const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    publicAfterInput.value = toLocalDateTimeValue(target);
    modal.querySelectorAll('.qe-embargo-chip').forEach((c) => {
      const active = Number(c.getAttribute('data-embargo-days')) === days;
      c.className = active
        ? 'qe-embargo-chip rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-700'
        : 'qe-embargo-chip rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100';
    });
    renderAppearsPreview();
  }

  function renderAppearsPreview() {
    const vis = visibilityInput.value;
    const dtStr = publicAfterInput.value ? new Date(publicAfterInput.value).toLocaleDateString() : '';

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

    appearsPreviewEl.innerHTML = `
      <div><span class="text-slate-400 block">Your Org Exams</span><span class="text-emerald-600 font-semibold">Always Yes</span></div>
      <div><span class="text-slate-400 block">Public Pool</span>${pubPool}</div>
      <div><span class="text-slate-400 block">Other Mock Tests</span>${mockTests}</div>
    `;
  }

  function applyPreset(preset) {
    visibilityInput.value = preset;
    modal.querySelectorAll('.qe-preset-card').forEach((card) => {
      const isSelected = card.getAttribute('data-preset') === preset;
      card.classList.toggle('border-2', isSelected);
      card.classList.toggle('border-slate-900', isSelected);
      card.classList.toggle('border', !isSelected);
      card.classList.toggle('border-slate-200', !isSelected);
    });

    publicAfterWrap.classList.toggle('hidden', preset !== 'private_until_exam');
    allowCloneWrap.classList.toggle('hidden', preset === 'private');
    renderAppearsPreview();
  }

  function initTinyMce() {
    if (editorsReady || !window.tinymce) return;
    editorsReady = true;

    const uploadHandler = (blobInfo) =>
      new Promise((resolve, reject) => {
        const fd = new FormData();
        fd.append('file', blobInfo.blob(), blobInfo.filename());
        fetch('/api/org/questions/media', {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken() },
          body: fd,
        })
          .then((r) => r.json())
          .then((data) => {
            if (data && data.location) resolve(data.location);
            else reject(data?.message || 'Image upload failed');
          })
          .catch((err) => reject(err.message || 'Image upload failed'));
      });

    const baseCfg = {
      menubar: false,
      statusbar: false,
      plugins: 'lists link image table code charmap',
      toolbar: 'bold italic underline superscript subscript | bullist numlist | table image link | code',
      images_upload_handler: uploadHandler,
      automatic_uploads: true,
      skin: 'oxide',
      content_style: 'body { font-family: Inter, system-ui, sans-serif; font-size: 14px; }',
      setup(editor) {
        editor.on('input change keyup SetContent', () => renderLivePreview());
      },
    };

    window.tinymce.init({ ...baseCfg, selector: '#qe-stem-editor', height: 175 });
    window.tinymce.init({ ...baseCfg, selector: '#qe-explanation-editor', height: 130 });
  }

  function getEditorHtml(id, fallbackSelector) {
    const inst = window.tinymce && window.tinymce.get(id);
    if (inst) return inst.getContent();
    const el = document.querySelector(fallbackSelector);
    return el ? el.value : '';
  }

  function setEditorHtml(id, fallbackSelector, html) {
    const inst = window.tinymce && window.tinymce.get(id);
    if (inst) inst.setContent(html || '');
    const el = document.querySelector(fallbackSelector);
    if (el) el.value = html || '';
  }

  function renderOptionRows(options = []) {
    const type = typeSelect.value;
    const isMulti = type === 'mcq_multi';
    const isTF = type === 'true_false';

    let rows = options;
    if (!rows.length) {
      rows = isTF
        ? [
            { textHtml: 'True', isCorrect: true },
            { textHtml: 'False', isCorrect: false },
          ]
        : [
            { textHtml: '', isCorrect: true },
            { textHtml: '', isCorrect: false },
            { textHtml: '', isCorrect: false },
            { textHtml: '', isCorrect: false },
          ];
    }

    optionsList.innerHTML = rows
      .map((opt, idx) => {
        const key = String.fromCharCode(65 + idx);
        const inputType = isMulti ? 'checkbox' : 'radio';
        const checked = opt.isCorrect ? 'checked' : '';
        const textVal = escapeHtml((opt.textHtml || '').replace(/<[^>]+>/g, ''));
        return `
          <div class="flex items-center gap-2 qe-option-row">
            <input type="${inputType}" name="qe-correct-opt" class="qe-opt-correct rounded border-slate-300 text-indigo-600" ${checked} title="Mark as correct" />
            <span class="w-6 text-center text-xs font-bold text-slate-500">${key}</span>
            <input type="text" class="qe-opt-text flex-1 rounded-xl border-slate-200 text-xs" placeholder="Option ${key}" value="${textVal}" ${isTF ? 'readonly' : ''} />
            ${
              !isTF && rows.length > 2
                ? `<button type="button" class="qe-remove-opt rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove option"><i data-lucide="trash-2" class="size-3.5"></i></button>`
                : ''
            }
          </div>
        `;
      })
      .join('');

    addOptionBtn.classList.toggle('hidden', isTF || rows.length >= 8);
    if (window.lucide) window.lucide.createIcons();
  }

  function syncTypeSections() {
    const t = typeSelect.value;
    const isChoice = t === 'mcq_single' || t === 'mcq_multi' || t === 'true_false';
    optionsSection.classList.toggle('hidden', !isChoice);
    numericalSection.classList.toggle('hidden', t !== 'numerical');
    shortSection.classList.toggle('hidden', t !== 'short_answer');
  }

  function addNodeWithAncestors(syl, nodeId) {
    if (!syl) return;
    const byId = new Map(syl.nodes.map((n) => [n.id, n]));
    let cur = byId.get(String(nodeId));
    const guard = new Set();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      selectedNodeIds.add(cur.id);
      if (Array.isArray(cur.ancestorIds)) {
        cur.ancestorIds.forEach((aid) => selectedNodeIds.add(String(aid)));
      }
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
  }

  function renderNodeChips(syl) {
    if (!syl || selectedNodeIds.size === 0) {
      if (nodesCountEl) nodesCountEl.textContent = '0';
      nodesChipsEl.innerHTML =
        '<span class="text-[11px] text-slate-400">Click "+ Add" on any topic below — parent topics are added automatically.</span>';
      nodesClearBtn.classList.add('hidden');
      return;
    }

    // Preserve tree order & deduplicate by node ID and title
    const orderedSelected = syl.nodes.filter((n) => selectedNodeIds.has(n.id));
    if (nodesCountEl) nodesCountEl.textContent = String(orderedSelected.length);
    nodesClearBtn.classList.remove('hidden');

    nodesChipsEl.innerHTML = orderedSelected
      .map(
        (node) => `
        <span class="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-800 ring-1 ring-indigo-200 shadow-2xs">
          ${escapeHtml(node.title)}
          <button type="button" data-unpick-node="${escapeHtml(node.id)}" class="text-indigo-400 hover:text-rose-600 font-bold" title="Remove">&times;</button>
        </span>
      `
      )
      .join('');
  }

  function renderNodesChecklist(syllabusId, filterTerm = '') {
    const syl = syllabiCache.find((s) => s.id === syllabusId);
    const hasNodes = Boolean(syl && syl.nodes.length > 0);
    nodesPickerWrap.classList.toggle('hidden', !hasNodes);
    nodesSearchWrap.classList.toggle('hidden', !hasNodes);
    if (!hasNodes) {
      nodesChecklistEl.innerHTML = '';
      if (nodesCountEl) nodesCountEl.textContent = '0';
      nodesChipsEl.innerHTML = '';
      nodesClearBtn.classList.add('hidden');
      return;
    }

    renderNodeChips(syl);
    const q = filterTerm.trim().toLowerCase();
    const filtered = q
      ? syl.nodes.filter(
          (n) =>
            n.title.toLowerCase().includes(q) ||
            (n.label && n.label.toLowerCase().includes(q)) ||
            (n.code && n.code.toLowerCase().includes(q))
        )
      : syl.nodes;

    if (!filtered.length) {
      nodesChecklistEl.innerHTML = '<div class="p-3 text-xs text-slate-400 text-center">No topics match your search.</div>';
      return;
    }

    nodesChecklistEl.innerHTML = filtered
      .map((n) => {
        const isAdded = selectedNodeIds.has(n.id);
        const padLeft = 12 + Math.min(n.depth || 0, 6) * 18;
        const meta = [n.label, n.code].filter(Boolean).join(' · ');
        const branchPrefix = n.depth > 0 ? '<span class="text-slate-300 select-none">└─</span>' : '';
        return `
          <div style="padding-left: ${padLeft}px" class="flex items-center gap-2 pr-3 py-2 text-xs hover:bg-white transition">
            ${branchPrefix}
            <div class="min-w-0 flex-1">
              <span class="font-medium text-slate-800">${escapeHtml(n.title)}</span>
              ${meta ? `<span class="ml-1.5 text-[10px] text-slate-400">${escapeHtml(meta)}</span>` : ''}
            </div>
            <button
              type="button"
              data-node-toggle-btn="${escapeHtml(n.id)}"
              class="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                isAdded
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:ring-rose-200'
                  : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-600 hover:text-white'
              }"
            >
              ${isAdded ? 'Added ✓' : '+ Add'}
            </button>
          </div>
        `;
      })
      .join('');
  }

  function populateSyllabusNodes(syllabusId, initialSelectedIds = []) {
    selectedNodeIds = new Set((initialSelectedIds || []).map(String));
    if (nodesSearchInput) nodesSearchInput.value = '';
    renderNodesChecklist(syllabusId, '');
  }

  function renderSelectedOrgs() {
    orgSelectedEl.innerHTML = selectedOrgs
      .map(
        (o) => `
      <span class="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-800 ring-1 ring-indigo-200">
        ${escapeHtml(o.name)}
        <button type="button" data-remove-org="${escapeHtml(o.id)}" class="text-indigo-500 hover:text-indigo-900">&times;</button>
      </span>
    `
      )
      .join('');
    renderAppearsPreview();
  }

  async function searchOrgs(term) {
    try {
      const res = await fetch(`/api/org/questions/organizations?search=${encodeURIComponent(term || '')}`);
      const json = await res.json();
      const items = (json.data && json.data.items) || [];
      if (!items.length) {
        orgResultsEl.innerHTML = '<div class="p-2.5 text-[11px] text-slate-400">No matching organizations.</div>';
        return;
      }
      orgResultsEl.innerHTML = items
        .map(
          (o) => `
        <button type="button" data-pick-org="${escapeHtml(o.id)}" data-pick-name="${escapeHtml(o.name)}" class="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center justify-between">
          <span class="font-medium text-slate-800">${escapeHtml(o.name)}</span>
          <span class="text-[10px] text-slate-400">${escapeHtml(o.type || o.email)}</span>
        </button>
      `
        )
        .join('');
    } catch {
      orgResultsEl.innerHTML = '';
    }
  }

  function collectPayload() {
    const type = typeSelect.value;
    const stemHtml = getEditorHtml('qe-stem-editor', '#qe-stem-editor');
    const explanationHtml = getEditorHtml('qe-explanation-editor', '#qe-explanation-editor');

    const options = [];
    if (type === 'mcq_single' || type === 'mcq_multi' || type === 'true_false') {
      optionsList.querySelectorAll('.qe-option-row').forEach((row, idx) => {
        const text = row.querySelector('.qe-opt-text').value.trim();
        const isCorrect = row.querySelector('.qe-opt-correct').checked;
        if (text) {
          options.push({ key: String.fromCharCode(65 + idx), textHtml: text, isCorrect });
        }
      });
    }

    const correctAnswer = {
      numericValue: type === 'numerical' ? numericValueInput.value : null,
      numericTolerance: type === 'numerical' ? Number(numericTolInput.value || 0) : 0,
      textAnswers:
        type === 'short_answer'
          ? shortAnswersInput.value
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      caseSensitive: shortCaseInput.checked,
    };

    const syllabusNodes = Array.from(selectedNodeIds);
    const tags = tagsInput.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const visibility = visibilityInput.value;
    const publicAfter =
      visibility === 'private_until_exam' && publicAfterInput.value
        ? new Date(publicAfterInput.value).toISOString()
        : null;

    return {
      type,
      difficulty: diffSelect.value,
      status: statusSelect.value,
      questionSet: questionSetInput.value.trim(),
      pyq: (() => {
        const isPyq = Boolean(document.getElementById('qe-is-pyq')?.checked);
        const selExam = document.getElementById('qe-pyq-exam')?.value || '';
        const customExam = document.getElementById('qe-pyq-exam-custom')?.value?.trim() || '';
        const examName = selExam === 'Other' ? customExam : selExam;
        const yr = document.getElementById('qe-pyq-year')?.value;
        const session = document.getElementById('qe-pyq-session')?.value?.trim() || '';
        return { isPyq, examName, year: yr ? Number(yr) : null, session };
      })(),
      language: langInput.value.trim() || 'en',
      stemHtml,
      options,
      correctAnswer,
      explanationHtml,
      syllabus: syllabusSelect.value || null,
      syllabusNodes,
      marks: Number(marksInput.value || 1),
      negativeMarks: Number(negMarksInput.value || 0),
      estimatedTimeSeconds: Number(timeInput.value || 60),
      tags,
      sharing: {
        visibility,
        allowClone: allowCloneInput.checked,
        publicAfter,
      },
    };
  }

  async function saveQuestion({ addAnother = false } = {}) {
    const id = idInput.value;
    const payload = collectPayload();
    saveBtn.disabled = true;
    saveNextBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      const url = id ? `/api/org/questions/${encodeURIComponent(id)}` : '/api/org/questions';
      const method = id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok) {
        toast('error', 'Save failed', json.message || 'Please check the form fields.');
        return;
      }

      savePreviousDefaults(payload);
      toast('success', 'Saved', json.message || 'Question saved.');
      window.dispatchEvent(new CustomEvent('qb:reload'));

      if (addAnother) {
        // Keep Syllabus, Nodes, Question Set, Difficulty, Type, and Visibility Preset!
        idInput.value = '';
        titleEl.textContent = 'Add Question';
        setEditorHtml('qe-stem-editor', '#qe-stem-editor', '');
        setEditorHtml('qe-explanation-editor', '#qe-explanation-editor', '');
        numericValueInput.value = '';
        shortAnswersInput.value = '';
        renderOptionRows([]);
      } else {
        closeModal();
      }
    } catch {
      toast('error', 'Network error', 'Could not save question.');
    } finally {
      saveBtn.disabled = false;
      saveNextBtn.disabled = false;
      saveBtn.textContent = 'Save Question';
    }
  }

  function openModal(question = null, syllabi = []) {
    syllabiCache = syllabi;
    form.reset();
    initTinyMce();

    if (question) {
      titleEl.textContent = 'Edit Question';
      saveNextBtn.classList.add('hidden');
      if (resetDefaultsBtn) resetDefaultsBtn.classList.add('hidden');
      idInput.value = question.id;
      typeSelect.value = question.type;
      diffSelect.value = question.difficulty || 'medium';
      statusSelect.value = question.status === 'archived' ? 'draft' : question.status || 'active';
      questionSetInput.value = question.questionSet || '';
      const pyq = question.pyq || {};
      const isPyqChk = document.getElementById('qe-is-pyq');
      const pyqExamSel = document.getElementById('qe-pyq-exam');
      const pyqCustomIn = document.getElementById('qe-pyq-exam-custom');
      const pyqYearSel = document.getElementById('qe-pyq-year');
      if (isPyqChk) isPyqChk.checked = Boolean(pyq.isPyq);
      if (pyqExamSel) {
        const known = Array.from(pyqExamSel.options).some((o) => o.value === pyq.examName);
        pyqExamSel.value = pyq.examName ? (known ? pyq.examName : 'Other') : '';
        if (pyqCustomIn) pyqCustomIn.value = !known && pyq.examName ? pyq.examName : '';
      }
      if (pyqYearSel) pyqYearSel.value = pyq.year ? String(pyq.year) : '';
      const pyqSessionIn = document.getElementById('qe-pyq-session');
      if (pyqSessionIn) pyqSessionIn.value = pyq.session || '';
      syncPyqFields();
      langInput.value = question.language || 'en';
      setEditorHtml('qe-stem-editor', '#qe-stem-editor', question.stemHtml || '');
      setEditorHtml('qe-explanation-editor', '#qe-explanation-editor', question.explanationHtml || '');

      syncTypeSections();
      renderOptionRows(question.options || []);
      if (question.type === 'numerical') {
        numericValueInput.value = question.correctAnswer?.numericValue ?? '';
        numericTolInput.value = question.correctAnswer?.numericTolerance ?? 0;
      } else if (question.type === 'short_answer') {
        shortAnswersInput.value = (question.correctAnswer?.textAnswers || []).join('\n');
        shortCaseInput.checked = Boolean(question.correctAnswer?.caseSensitive);
      }

      syllabusSelect.value = question.syllabus?.id || '';
      populateSyllabusNodes(
        syllabusSelect.value,
        (question.syllabusNodes || []).map((n) => n.id)
      );
      marksInput.value = question.marks ?? 1;
      negMarksInput.value = question.negativeMarks ?? 0;
      timeInput.value = question.estimatedTimeSeconds ?? 60;
      tagsInput.value = (question.tags || []).join(', ');

      const sh = question.sharing || {};
      allowCloneInput.checked = sh.allowClone !== false;
      publicAfterInput.value = sh.publicAfter ? toLocalDateTimeValue(new Date(sh.publicAfter)) : '';
      applyPreset(sh.visibility || 'private');
    } else {
      titleEl.textContent = 'Add Question';
      saveNextBtn.classList.remove('hidden');
      idInput.value = '';
      if (document.getElementById('qe-is-pyq')) document.getElementById('qe-is-pyq').checked = false;
      if (document.getElementById('qe-pyq-exam')) document.getElementById('qe-pyq-exam').value = '';
      if (document.getElementById('qe-pyq-exam-custom')) document.getElementById('qe-pyq-exam-custom').value = '';
      if (document.getElementById('qe-pyq-year')) document.getElementById('qe-pyq-year').value = '';
      if (document.getElementById('qe-pyq-session')) document.getElementById('qe-pyq-session').value = '';
      syncPyqFields();
      setEditorHtml('qe-stem-editor', '#qe-stem-editor', '');
      setEditorHtml('qe-explanation-editor', '#qe-explanation-editor', '');
      populateSyllabusNodes('', []);

      const prev = loadPreviousDefaults();
      if (prev) {
        if (resetDefaultsBtn) resetDefaultsBtn.classList.remove('hidden');
        typeSelect.value = prev.type || 'mcq_single';
        diffSelect.value = prev.difficulty || 'medium';
        statusSelect.value = prev.status || 'active';
        questionSetInput.value = prev.questionSet || '';
        langInput.value = prev.language || 'en';
        marksInput.value = prev.marks ?? 1;
        negMarksInput.value = prev.negativeMarks ?? 0;
        timeInput.value = prev.estimatedTimeSeconds ?? 60;
        tagsInput.value = Array.isArray(prev.tags) ? prev.tags.join(', ') : '';
        allowCloneInput.checked = prev.allowClone !== false;
        publicAfterInput.value = prev.publicAfter ? toLocalDateTimeValue(new Date(prev.publicAfter)) : '';
        syncTypeSections();
        renderOptionRows([]);
        applyPreset(prev.visibility || 'private');
      } else {
        if (resetDefaultsBtn) resetDefaultsBtn.classList.add('hidden');
        applyStandardDefaults();
      }
    }

    modal.classList.remove('hidden');
  }

  function closeModal() {
    modal.classList.add('hidden');
  }

  modal.querySelectorAll('[data-close-editor]').forEach((el) => el.addEventListener('click', closeModal));
  typeSelect.addEventListener('change', () => {
    syncTypeSections();
    renderOptionRows([]);
  });
  addOptionBtn.addEventListener('click', () => {
    const existing = [];
    optionsList.querySelectorAll('.qe-option-row').forEach((row) => {
      existing.push({
        textHtml: row.querySelector('.qe-opt-text').value,
        isCorrect: row.querySelector('.qe-opt-correct').checked,
      });
    });
    if (existing.length < 8) {
      existing.push({ textHtml: '', isCorrect: false });
      renderOptionRows(existing);
    }
  });
  optionsList.addEventListener('click', (e) => {
    const btn = e.target.closest('.qe-remove-opt');
    if (!btn) return;
    const row = btn.closest('.qe-option-row');
    if (row) row.remove();
    const current = [];
    optionsList.querySelectorAll('.qe-option-row').forEach((r) => {
      current.push({
        textHtml: r.querySelector('.qe-opt-text').value,
        isCorrect: r.querySelector('.qe-opt-correct').checked,
      });
    });
    renderOptionRows(current);
  });

  syllabusSelect.addEventListener('change', () => populateSyllabusNodes(syllabusSelect.value, []));
  if (nodesSearchInput) {
    nodesSearchInput.addEventListener('input', () => {
      renderNodesChecklist(syllabusSelect.value, nodesSearchInput.value);
    });
  }
  if (nodesChecklistEl) {
    nodesChecklistEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-node-toggle-btn]');
      if (!btn) return;
      const id = btn.getAttribute('data-node-toggle-btn');
      const syl = syllabiCache.find((s) => s.id === syllabusSelect.value);
      if (selectedNodeIds.has(id)) {
        selectedNodeIds.delete(id);
      } else {
        addNodeWithAncestors(syl, id);
      }
      renderNodesChecklist(syllabusSelect.value, nodesSearchInput ? nodesSearchInput.value : '');
    });
  }
  if (nodesChipsEl) {
    nodesChipsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-unpick-node]');
      if (!btn) return;
      selectedNodeIds.delete(btn.getAttribute('data-unpick-node'));
      renderNodesChecklist(syllabusSelect.value, nodesSearchInput ? nodesSearchInput.value : '');
    });
  }
  if (nodesClearBtn) {
    nodesClearBtn.addEventListener('click', () => {
      selectedNodeIds.clear();
      renderNodesChecklist(syllabusSelect.value, nodesSearchInput ? nodesSearchInput.value : '');
    });
  }

  modal.querySelectorAll('.qe-preset-card').forEach((card) => {
    card.addEventListener('click', () => applyPreset(card.getAttribute('data-preset')));
  });
  modal.querySelectorAll('.qe-embargo-chip').forEach((chip) => {
    chip.addEventListener('click', () => setEmbargoDays(Number(chip.getAttribute('data-embargo-days'))));
  });
  if (clearEmbargoDateBtn) {
    clearEmbargoDateBtn.addEventListener('click', () => {
      publicAfterInput.value = '';
      modal.querySelectorAll('.qe-embargo-chip').forEach((c) => {
        c.className = 'qe-embargo-chip rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100';
      });
      renderAppearsPreview();
    });
  }
  publicAfterInput.addEventListener('change', renderAppearsPreview);

  if (resetDefaultsBtn) {
    resetDefaultsBtn.addEventListener('click', () => {
      try {
        window.localStorage.removeItem(DEFAULTS_STORAGE_KEY);
      } catch {
        // ignore
      }
      resetDefaultsBtn.classList.add('hidden');
      applyStandardDefaults();
      toast('info', 'Defaults reset', 'Marks & Visibility reset to standard defaults.');
    });
  }

  saveNextBtn.addEventListener('click', () => saveQuestion({ addAnother: true }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveQuestion({ addAnother: false });
  });

  if (smartPasteBtn && smartPasteInput) {
    smartPasteBtn.addEventListener('click', () => {
      const raw = smartPasteInput.value.trim();
      if (!raw) {
        toast('warning', 'Nothing to parse', 'Paste a question with options first.');
        return;
      }
      const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const stemLines = [];
      const parsedOpts = [];
      let answerKeys = new Set();

      for (const line of lines) {
        const ansMatch = line.match(/^(?:answer|ans|correct)\s*[:\-]\s*(.+)$/i);
        if (ansMatch) {
          ansMatch[1]
            .toUpperCase()
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .forEach((k) => answerKeys.add(k));
          continue;
        }
        const optMatch = line.match(/^\(?([A-Ha-h])[).:\-]\s+(.+)$/);
        if (optMatch) {
          parsedOpts.push({ key: optMatch[1].toUpperCase(), textHtml: optMatch[2].trim(), isCorrect: false });
          continue;
        }
        if (parsedOpts.length === 0) stemLines.push(line);
      }

      if (stemLines.length) {
        setEditorHtml('qe-stem-editor', '#qe-stem-editor', `<p>${escapeHtml(stemLines.join(' '))}</p>`);
      }
      if (parsedOpts.length >= 2) {
        const nextType = answerKeys.size > 1 ? 'mcq_multi' : 'mcq_single';
        typeSelect.value = nextType;
        syncTypeSections();
        parsedOpts.forEach((o, idx) => {
          o.isCorrect = answerKeys.has(o.key) || (answerKeys.size === 0 && idx === 0);
        });
        renderOptionRows(parsedOpts);
      }
      toast('success', 'Auto-filled', 'Review the prompt and correct option, then save.');
    });
  }

  function renderLivePreview() {
    const stemEl = document.getElementById('qp-stem');
    const ansEl = document.getElementById('qp-answer-area');
    const marksEl = document.getElementById('qp-marks-badge');
    const metaEl = document.getElementById('qp-meta-badges');
    const tagsEl = document.getElementById('qp-tags');
    const explWrap = document.getElementById('qp-expl-wrap');
    const explEl = document.getElementById('qp-expl');
    if (!stemEl || !ansEl) return;

    const qType = document.getElementById('qe-type')?.value || 'mcq_single';
    const diff = document.getElementById('qe-difficulty')?.value || 'medium';
    const marks = document.getElementById('qe-marks')?.value || '1';
    const neg = document.getElementById('qe-neg-marks')?.value || '0';
    const vis = document.getElementById('qe-visibility')?.value || 'private';

    if (marksEl) marksEl.textContent = `+${marks} / -${neg}`;

    const typeLabels = {
      mcq_single: 'Single Choice',
      mcq_multi: 'Multi Select',
      true_false: 'True / False',
      numerical: 'Numerical',
      short_answer: 'Short Answer',
    };
    const visLabels = {
      private: 'Private',
      public: 'Public',
      private_until_exam: 'Private Until Exam',
    };
    const isPyq = Boolean(document.getElementById('qe-is-pyq')?.checked);
    const selPyqExam = document.getElementById('qe-pyq-exam')?.value || '';
    const pyqExam = selPyqExam === 'Other' ? (document.getElementById('qe-pyq-exam-custom')?.value?.trim() || '') : selPyqExam;
    const pyqYear = document.getElementById('qe-pyq-year')?.value || '';
    const pyqSession = document.getElementById('qe-pyq-session')?.value?.trim() || '';
    const pyqBadge = isPyq && (pyqExam || pyqYear || pyqSession)
      ? `<span class="rounded-md bg-amber-50 border border-amber-200/80 px-2 py-0.5 text-[10px] font-semibold text-amber-800">PYQ: ${escapeHtml(`${pyqExam} ${pyqYear} ${pyqSession}`.trim())}</span>`
      : '';
    if (metaEl) {
      metaEl.innerHTML = `
        <span class="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">${escapeHtml(typeLabels[qType] || qType)}</span>
        <span class="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 capitalize">${escapeHtml(diff)}</span>
        <span class="rounded-md bg-indigo-50 border border-indigo-200/70 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">${escapeHtml(visLabels[vis] || vis)}</span>
        ${pyqBadge}
      `;
    }

    if (tagsEl) {
      const chipTexts = Array.from(document.querySelectorAll('#qe-syllabus-tags-chips [data-tag-label], #qe-syllabus-tags-chips span'))
        .map((el) => el.textContent.replace(/×/g, '').trim())
        .filter(Boolean);
      tagsEl.innerHTML = chipTexts
        .slice(0, 6)
        .map((t) => `<span class="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-700">${escapeHtml(t)}</span>`)
        .join('');
    }

    const stemHtml = getEditorHtml('qe-stem-editor', '#qe-stem-editor') || '';
    const stemPlain = stemHtml.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
    stemEl.innerHTML = stemPlain
      ? stemHtml
      : '<span class="text-slate-400 italic">Start typing your question stem to preview...</span>';

    if (qType === 'numerical') {
      const nv = document.getElementById('qe-num-value')?.value || '';
      const tol = document.getElementById('qe-num-tolerance')?.value || '0';
      ansEl.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
          Candidate enters a number…
        </div>
        <p class="text-[11px] font-semibold text-emerald-700">Expected: ${escapeHtml(nv || '—')} ${Number(tol) > 0 ? `(±${escapeHtml(tol)})` : ''}</p>
      `;
    } else if (qType === 'short_answer') {
      const sa = document.getElementById('qe-short-answers')?.value || '';
      ansEl.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
          Candidate types a short answer…
        </div>
        <p class="text-[11px] font-semibold text-emerald-700">Accepted: ${escapeHtml(sa || '—')}</p>
      `;
    } else {
      const rows = Array.from(document.querySelectorAll('#qe-options-list > div'));
      if (rows.length === 0) {
        ansEl.innerHTML = '<p class="text-xs text-slate-400 italic">No options added yet.</p>';
      } else {
        ansEl.innerHTML = rows
          .map((row, idx) => {
            const key = row.querySelector('[data-opt-key]')?.textContent?.trim() || String.fromCharCode(65 + idx);
            const text = row.querySelector('input[type="text"], textarea')?.value || '';
            const isCorrect = Boolean(row.querySelector('input[type="radio"], input[type="checkbox"]')?.checked);
            const cls = isCorrect
              ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900'
              : 'border-slate-200 bg-white text-slate-700';
            return `
              <div class="rounded-xl border px-3 py-2 text-xs flex items-start gap-2 ${cls}">
                <span class="font-bold shrink-0">${escapeHtml(key)}.</span>
                <span class="min-w-0 flex-1 break-words">${text ? escapeHtml(text) : '<span class="text-slate-400 italic">Empty option</span>'}</span>
                ${isCorrect ? '<span class="text-[10px] font-bold text-emerald-700 shrink-0">✓ Correct</span>' : ''}
              </div>
            `;
          })
          .join('');
      }
    }

    const explHtml = getEditorHtml('qe-explanation-editor', '#qe-explanation-editor') || '';
    const explPlain = explHtml.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
    if (explWrap && explEl) {
      explWrap.classList.toggle('hidden', !explPlain);
      explEl.innerHTML = explHtml;
    }
  }

  function syncPyqFields() {
    const isPyq = Boolean(document.getElementById('qe-is-pyq')?.checked);
    const fields = document.getElementById('qe-pyq-fields');
    const customWrap = document.getElementById('qe-pyq-custom-wrap');
    const examVal = document.getElementById('qe-pyq-exam')?.value || '';
    if (fields) fields.classList.toggle('hidden', !isPyq);
    if (customWrap) customWrap.classList.toggle('hidden', !isPyq || examVal !== 'Other');
  }

  document.getElementById('qe-is-pyq')?.addEventListener('change', syncPyqFields);
  document.getElementById('qe-pyq-exam')?.addEventListener('change', syncPyqFields);

  form.addEventListener('input', renderLivePreview);
  form.addEventListener('change', renderLivePreview);
  form.addEventListener('click', () => setTimeout(renderLivePreview, 0));

  const modalObserver = new MutationObserver(() => {
    if (!modal.classList.contains('hidden')) {
      setTimeout(renderLivePreview, 30);
    }
  });
  modalObserver.observe(modal, { attributes: true, attributeFilter: ['class'] });

  modal.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !idInput.value) {
      e.preventDefault();
      saveQuestion({ addAnother: true });
    }
  });

  window.QBEditor = { open: openModal, close: closeModal };
})();
