/**
 * AI Question Generator (Prompt Builder + Safe AI Response Preview & Importer)
 */
(function () {
  'use strict';

  const modal = document.getElementById('qb-ai-modal');
  if (!modal) return;

  const syllabusSelect = document.getElementById('qa-syllabus');
  const difficultySelect = document.getElementById('qa-difficulty');
  const questionSetInput = document.getElementById('qa-question-set');
  const chaptersWrap = document.getElementById('qa-chapters-wrap');
  const chaptersTree = document.getElementById('qa-chapters-tree');
  const generalCountWrap = document.getElementById('qa-general-count-wrap');
  const generalCountInput = document.getElementById('qa-general-count');
  const generalTopicInput = document.getElementById('qa-general-topic');
  const totalCountEl = document.getElementById('qa-total-count');

  const marksInput = document.getElementById('qa-marks');
  const negMarksInput = document.getElementById('qa-negative-marks');
  const statusSelect = document.getElementById('qa-status');
  const visSelect = document.getElementById('qa-visibility');
  const rulesInput = document.getElementById('qa-rules');

  const promptOutput = document.getElementById('qa-prompt-output');
  const copyPromptBtn = document.getElementById('qa-copy-prompt-btn');
  const responseInput = document.getElementById('qa-response-input');
  const previewBtn = document.getElementById('qa-preview-btn');
  const commitBtn = document.getElementById('qa-commit-btn');
  const previewBox = document.getElementById('qa-preview-box');
  const previewSummary = document.getElementById('qa-preview-summary');
  const previewRows = document.getElementById('qa-preview-rows');
  const selectAllChk = document.getElementById('qa-select-all');

  let syllabiCache = [];
  let chapterCounts = new Map(); // nodeId -> count

  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function toast(icon, title, text) {
    if (window.AuthPortal && typeof window.AuthPortal.toast === 'function') {
      window.AuthPortal.toast(icon, title, text);
    } else {
      window.alert(text ? `${title}: ${text}` : title);
    }
  }

  function getSelectedTypes() {
    return Array.from(modal.querySelectorAll('.qa-type-chk:checked')).map((c) => c.value);
  }

  function buildPrompt() {
    const sylId = syllabusSelect.value;
    const syl = syllabiCache.find((s) => s.id === sylId);
    const types = getSelectedTypes();
    const effectiveTypes = types.length ? types : ['mcq_single'];
    const diff = difficultySelect.value;
    const marks = Number(marksInput.value || 1);
    const neg = Number(negMarksInput.value || 0);
    const rules = rulesInput.value.trim();

    let chapterLines = [];
    let total = 0;

    if (syl && syl.nodes.length) {
      for (const n of syl.nodes) {
        const cnt = Number(chapterCounts.get(n.id) || 0);
        if (cnt > 0) {
          total += cnt;
          chapterLines.push(`- Chapter/Topic: "${n.title}" | syllabusNodeId: "${n.nodeId}" | Count: ${cnt}`);
        }
      }
      if (!chapterLines.length) {
        total = Number(generalCountInput.value || 5);
        chapterLines.push(`- Syllabus: "${syl.title}" | Count: ${total}`);
      }
    } else {
      total = Number(generalCountInput.value || 5);
      const topic = generalTopicInput.value.trim() || 'General';
      chapterLines.push(`- Topic: "${topic}" | Count: ${total}`);
    }

    totalCountEl.textContent = String(total);

    const prompt = [
      `You are an expert exam question author. Generate EXACTLY ${total} high-quality exam questions.`,
      '',
      '=== SYLLABUS & CHAPTER DISTRIBUTION ===',
      syl ? `Syllabus: ${syl.title}` : 'Syllabus: General',
      ...chapterLines,
      '',
      '=== GENERATION RULES ===',
      `1. Allowed question types: ${effectiveTypes.join(', ')}.`,
      `2. Difficulty: ${diff === 'mixed' ? 'Balanced mix of easy, medium, and hard' : diff}.`,
      `3. Default marks: ${marks}, negativeMarks: ${neg}.`,
      '4. Output ONLY valid JSON (inside a single ```json ... ``` block) with NO extra commentary.',
      '5. For "mcq_single": provide 4 options (keys A, B, C, D) and EXACTLY 1 option with "isCorrect": true.',
      '6. For "mcq_multi": provide 4 options and at least 1 option with "isCorrect": true.',
      '7. For "true_false": provide 2 options ("True" and "False") with 1 "isCorrect": true.',
      '8. For "numerical": set "options": [] and "correctAnswer": { "numericValue": <number>, "numericTolerance": <number> }.',
      '9. For "short_answer": set "options": [] and "correctAnswer": { "textAnswers": ["ans1", "ans2"], "caseSensitive": false }.',
      '10. Copy the exact "syllabusNodeId" and "chapterTitle" from the chapter distribution list above into each question.',
      '11. Never use unescaped double quotes (") inside HTML strings; use single quotes or &quot; instead.',
      '12. PYQ Format: If a question is a Previous Year Question (PYQ), set "pyq": { "isPyq": true, "examName": "<Exam Name e.g. NEET UG>", "year": <YYYY>, "session": "<Shift/Phase or empty>" }; otherwise set "pyq": { "isPyq": false, "examName": "", "year": null, "session": "" }.',
      rules ? `13. Custom rules: ${rules}` : '',
      '',
      '=== REQUIRED JSON FORMAT ===',
      '```json',
      JSON.stringify(
        {
          questions: [
            {
              syllabusNodeId: '<exact syllabusNodeId from above or empty string>',
              chapterTitle: '<exact chapter title from above>',
              type: effectiveTypes[0],
              difficulty: diff === 'mixed' ? 'medium' : diff,
              stemHtml: '<p>Question text here...</p>',
              options: [
                { key: 'A', textHtml: 'Option 1', isCorrect: true },
                { key: 'B', textHtml: 'Option 2', isCorrect: false },
                { key: 'C', textHtml: 'Option 3', isCorrect: false },
                { key: 'D', textHtml: 'Option 4', isCorrect: false },
              ],
              correctAnswer: {},
              explanationHtml: '<p>Step-by-step explanation...</p>',
              marks,
              negativeMarks: neg,
              tags: ['topic-tag'],
              pyq: {
                isPyq: false,
                examName: '',
                year: null,
                session: '',
              },
            },
          ],
        },
        null,
        2
      ),
      '```',
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    promptOutput.value = prompt;
  }

  function renderChaptersTree() {
    const sylId = syllabusSelect.value;
    const syl = syllabiCache.find((s) => s.id === sylId);
    const hasNodes = Boolean(syl && syl.nodes.length > 0);
    chaptersWrap.classList.toggle('hidden', !hasNodes);
    generalCountWrap.classList.toggle('hidden', hasNodes);

    if (!hasNodes) {
      chaptersTree.innerHTML = '';
      buildPrompt();
      return;
    }

    chaptersTree.innerHTML = syl.nodes
      .map((n) => {
        const cnt = chapterCounts.get(n.id) || 0;
        const padLeft = 12 + Math.min(n.depth || 0, 6) * 18;
        const branch = n.depth > 0 ? '<span class="text-slate-300 select-none">└─</span>' : '';
        return `
          <div style="padding-left: ${padLeft}px" class="flex items-center gap-2 pr-3 py-1.5 text-xs hover:bg-white">
            ${branch}
            <span class="flex-1 font-medium text-slate-800 truncate">${escapeHtml(n.title)}</span>
            <input
              type="number"
              min="0"
              max="50"
              data-qa-node-count="${escapeHtml(n.id)}"
              value="${cnt}"
              class="w-16 rounded-lg border-slate-200 py-1 px-2 text-xs text-center"
              title="Number of questions from ${escapeHtml(n.title)}"
            />
          </div>
        `;
      })
      .join('');

    buildPrompt();
  }

  async function runPreview() {
    const rawResponse = responseInput.value.trim();
    if (!rawResponse) {
      toast('warning', 'Response empty', 'Paste the JSON response from your AI first.');
      return;
    }
    previewBtn.disabled = true;
    previewBtn.textContent = 'Validating...';

    try {
      const res = await fetch('/api/org/questions/ai/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({
          rawResponse,
          syllabus: syllabusSelect.value || null,
          defaultStatus: statusSelect.value,
          defaultMarks: Number(marksInput.value || 1),
          defaultNegativeMarks: Number(negMarksInput.value || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Invalid AI Response', json.message || 'Check the JSON format.');
        return;
      }

      const s = json.data.summary;
      previewSummary.innerHTML = `
        <div class="rounded-xl bg-slate-50 p-2 border border-slate-200"><p class="text-[10px] text-slate-500">Total</p><p class="text-sm font-bold text-slate-900">${s.total}</p></div>
        <div class="rounded-xl bg-emerald-50 p-2 border border-emerald-200"><p class="text-[10px] text-emerald-700">Ready</p><p class="text-sm font-bold text-emerald-700">${s.readyCount}</p></div>
        <div class="rounded-xl bg-rose-50 p-2 border border-rose-200"><p class="text-[10px] text-rose-700">Errors</p><p class="text-sm font-bold text-rose-700">${s.errorCount}</p></div>
      `;

      previewRows.innerHTML = (json.data.rows || [])
        .map((r) => {
          const isReady = r.status === 'ready';
          const badge = isReady
            ? '<span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Ready</span>'
            : '<span class="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">Error</span>';
          const tagsHtml = (r.syllabusTags || [])
            .map((t) => `<span class="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-700">${escapeHtml(t)}</span>`)
            .join(' ');
          const pyqBadge =
            r.pyq?.isPyq
              ? `<span class="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800 ring-1 ring-orange-200">PYQ${
                  r.pyq.examName || r.pyq.year || r.pyq.session
                    ? ` · ${escapeHtml([r.pyq.examName, r.pyq.year, r.pyq.session].filter(Boolean).join(' '))}`
                    : ''
                }</span>`
              : '';
          return `
            <tr>
              <td class="px-3 py-2">
                ${isReady ? `<input type="checkbox" class="qa-row-chk rounded border-slate-300 text-slate-900" value="${r.index}" checked />` : ''}
              </td>
              <td class="px-3 py-2 font-mono text-slate-500">${r.index}</td>
              <td class="px-3 py-2 font-medium text-slate-700">${escapeHtml(r.type)}</td>
              <td class="px-3 py-2">${badge}</td>
              <td class="px-3 py-2 text-slate-700 space-y-1">
                <div class="truncate max-w-md">${escapeHtml(r.snippet || r.reason)}</div>
                ${pyqBadge || tagsHtml ? `<div class="flex flex-wrap gap-1">${pyqBadge}${tagsHtml}</div>` : ''}
                ${!isReady ? `<div class="text-[10px] text-rose-600">${escapeHtml(r.reason)}</div>` : ''}
              </td>
            </tr>
          `;
        })
        .join('');

      previewBox.classList.remove('hidden');
      commitBtn.classList.toggle('hidden', s.readyCount === 0);
      if (selectAllChk) selectAllChk.checked = true;
    } catch {
      toast('error', 'Network error', 'Failed to validate AI response.');
    } finally {
      previewBtn.disabled = false;
      previewBtn.textContent = 'Validate & Preview';
    }
  }

  async function runCommit() {
    const selectedIndices = Array.from(previewRows.querySelectorAll('.qa-row-chk:checked')).map((c) =>
      Number(c.value)
    );
    if (!selectedIndices.length) {
      toast('warning', 'None selected', 'Select at least one valid question to import.');
      return;
    }

    commitBtn.disabled = true;
    commitBtn.textContent = 'Importing...';

    try {
      const res = await fetch('/api/org/questions/ai/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({
          rawResponse: responseInput.value.trim(),
          syllabus: syllabusSelect.value || null,
          defaultStatus: statusSelect.value,
          defaultMarks: Number(marksInput.value || 1),
          defaultNegativeMarks: Number(negMarksInput.value || 0),
          questionSet: questionSetInput.value.trim(),
          sharing: {
            visibility: visSelect.value,
            allowClone: true,
            publicAfter: null,
          },
          selectedIndices,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Import failed', json.message || 'Unable to import AI questions.');
        return;
      }

      toast('success', 'Imported', json.message);
      closeModal();
      window.dispatchEvent(new CustomEvent('qb:reload'));
    } catch {
      toast('error', 'Network error', 'Failed to import AI questions.');
    } finally {
      commitBtn.disabled = false;
      commitBtn.textContent = 'Import Selected Questions';
    }
  }

  function openModal(syllabi = []) {
    syllabiCache = syllabi;
    chapterCounts.clear();
    responseInput.value = '';
    previewBox.classList.add('hidden');
    commitBtn.classList.add('hidden');
    renderChaptersTree();
    modal.classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
  }

  function closeModal() {
    modal.classList.add('hidden');
  }

  modal.querySelectorAll('[data-close-ai]').forEach((el) => el.addEventListener('click', closeModal));
  syllabusSelect.addEventListener('change', () => {
    chapterCounts.clear();
    renderChaptersTree();
  });
  chaptersTree.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-qa-node-count]');
    if (!inp) return;
    chapterCounts.set(inp.getAttribute('data-qa-node-count'), Math.max(0, Number(inp.value || 0)));
    buildPrompt();
  });

  [difficultySelect, generalCountInput, generalTopicInput, marksInput, negMarksInput, rulesInput].forEach((el) => {
    if (el) el.addEventListener('input', buildPrompt);
  });
  modal.querySelectorAll('.qa-type-chk').forEach((chk) => chk.addEventListener('change', buildPrompt));

  copyPromptBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(promptOutput.value);
      toast('success', 'Prompt copied', 'Paste it into ChatGPT, Gemini, or Claude.');
    } catch {
      promptOutput.select();
      document.execCommand('copy');
      toast('success', 'Prompt copied', 'Paste it into your AI.');
    }
  });

  if (selectAllChk) {
    selectAllChk.addEventListener('change', () => {
      previewRows.querySelectorAll('.qa-row-chk').forEach((c) => (c.checked = selectAllChk.checked));
    });
  }

  previewBtn.addEventListener('click', runPreview);
  commitBtn.addEventListener('click', runCommit);

  window.QBAI = { open: openModal, close: closeModal };
})();
