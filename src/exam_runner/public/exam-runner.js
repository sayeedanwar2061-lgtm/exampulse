/**
 * Full-Screen Distraction-Free CBT Exam Runner
 */
(function () {
  'use strict';

  const root = document.getElementById('er-root');
  if (!root) return;

  let data;
  try {
    data = JSON.parse(root.dataset.payload || '{}');
  } catch {
    return;
  }

  const attemptId = data.attemptId;
  const exam = data.exam || {};
  const questions = data.questions || [];
  if (!questions.length) return;

  const navRules = exam.navigation || {};
  const integrityRules = exam.integrity || {};
  const attemptMeta = {
    tabSwitchCount: data.integrityState?.tabSwitchCount || 0,
  };

  let currentIdx = 0;
  let questionEnteredAt = Date.now();
  let fontScale = 0; // 0 = normal, 1 = large
  let isSubmitting = false;

  // Timer sync (server clock offset)
  const serverOffsetMs = new Date(data.serverNow).getTime() - Date.now();
  const expiresAtMs = data.expiresAt ? new Date(data.expiresAt).getTime() : null;

  const sectionTabsEl = document.getElementById('er-section-tabs');
  const saveStatusEl = document.getElementById('er-save-status');
  const violationPill = document.getElementById('er-violation-pill');
  const violationCountEl = document.getElementById('er-violation-count');
  const timerBox = document.getElementById('er-timer-box');
  const timerText = document.getElementById('er-timer-text');

  const qNumberEl = document.getElementById('er-q-number');
  const qTypeEl = document.getElementById('er-q-type');
  const qMarksEl = document.getElementById('er-q-marks');
  const qPyqEl = document.getElementById('er-q-pyq');
  const stemEl = document.getElementById('er-stem');
  const answerAreaEl = document.getElementById('er-answer-area');

  const markBtn = document.getElementById('er-mark-btn');
  const markLabel = document.getElementById('er-mark-label');
  const clearBtn = document.getElementById('er-clear-btn');
  const prevBtn = document.getElementById('er-prev-btn');
  const skipBtn = document.getElementById('er-skip-btn');
  const markNextBtn = document.getElementById('er-mark-next-btn');
  const saveNextBtn = document.getElementById('er-save-next-btn');
  const submitBtn = document.getElementById('er-submit-btn');

  const paletteDrawer = document.getElementById('er-palette-drawer');
  const paletteGrid = document.getElementById('er-palette-grid');
  const cntAnswered = document.getElementById('er-cnt-answered');
  const cntNotAnswered = document.getElementById('er-cnt-not-answered');
  const cntMarked = document.getElementById('er-cnt-marked');
  const cntUnvisited = document.getElementById('er-cnt-unvisited');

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

  function isAnswered(q) {
    const r = q.response || {};
    if (q.type === 'numerical') return r.numericAnswer !== null && r.numericAnswer !== undefined && r.numericAnswer !== '';
    if (q.type === 'short_answer') return Boolean(String(r.textAnswer || '').trim());
    return Array.isArray(r.selectedOptionKeys) && r.selectedOptionKeys.length > 0;
  }

  function setSavingState(state) {
    if (!saveStatusEl) return;
    if (state === 'saving') {
      saveStatusEl.innerHTML = '<span class="size-1.5 rounded-full bg-amber-400 animate-pulse"></span> Saving...';
    } else if (state === 'pending') {
      saveStatusEl.innerHTML = '<span class="size-1.5 rounded-full bg-amber-500"></span> Sync pending';
    } else {
      saveStatusEl.innerHTML = '<span class="size-1.5 rounded-full bg-emerald-400"></span> Saved';
    }
  }

  async function apiFetchWithRefresh(url, options) {
    let res = await fetch(url, options);
    if (res.status === 401) {
      // Silently refresh expired access_token via refresh_token cookie, then retry once
      await fetch('/exams', { method: 'GET', credentials: 'same-origin' }).catch(() => {});
      res = await fetch(url, options);
    }
    return res;
  }

  const dirtyQuestionIds = new Set();
  let retryTimer = null;

  function scheduleDirtyRetry() {
    if (retryTimer || dirtyQuestionIds.size === 0 || isSubmitting) return;
    retryTimer = setTimeout(async () => {
      retryTimer = null;
      if (dirtyQuestionIds.size === 0 || isSubmitting) return;
      const ids = Array.from(dirtyQuestionIds);
      for (const qId of ids) {
        const q = questions.find((item) => item.id === qId);
        if (q) await persistQuestionState(q);
      }
    }, 3000);
  }

  async function persistQuestionState(q, { keepalive = false } = {}) {
    if (!q || isSubmitting) return;
    clearTimeout(inputSaveTimer);
    const timeDeltaSeconds = Math.max(0, Math.round((Date.now() - questionEnteredAt) / 1000));
    questionEnteredAt = Date.now();
    dirtyQuestionIds.add(q.id);
    setSavingState('saving');
    try {
      const res = await apiFetchWithRefresh(`/api/exams/attempts/${encodeURIComponent(attemptId)}/answer`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        keepalive,
        body: JSON.stringify({
          questionId: q.id,
          selectedOptionKeys: q.response.selectedOptionKeys,
          numericAnswer: q.response.numericAnswer,
          textAnswer: q.response.textAnswer,
          markedForReview: q.response.markedForReview,
          visited: q.response.visited,
          timeDeltaSeconds,
        }),
      });
      if (res.status === 409) {
        const json = await res.json().catch(() => ({}));
        if (json.code === 'TIME_EXPIRED') {
          window.location.href = `/exams/attempts/${encodeURIComponent(attemptId)}/result`;
          return;
        }
      }
      if (res.ok) {
        dirtyQuestionIds.delete(q.id);
        setSavingState(dirtyQuestionIds.size > 0 ? 'pending' : 'saved');
      } else {
        setSavingState('pending');
        scheduleDirtyRetry();
      }
    } catch {
      setSavingState('pending');
      scheduleDirtyRetry();
    }
  }

  window.addEventListener('online', () => {
    if (dirtyQuestionIds.size > 0) scheduleDirtyRetry();
  });

  window.addEventListener('pagehide', () => {
    if (isSubmitting) return;
    const curQ = questions[currentIdx];
    if (curQ) persistQuestionState(curQ, { keepalive: true });
    for (const qId of dirtyQuestionIds) {
      if (curQ && qId === curQ.id) continue;
      const q = questions.find((item) => item.id === qId);
      if (q) persistQuestionState(q, { keepalive: true });
    }
  });

  function renderSectionTabs() {
    const curSecId = questions[currentIdx]?.sectionId;
    sectionTabsEl.innerHTML = (exam.sections || [])
      .map((s) => {
        const active = s.sectionId === curSecId;
        return `
          <button
            type="button"
            data-jump-section="${escapeHtml(s.sectionId)}"
            class="rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition ${
              active ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }"
          >
            ${escapeHtml(s.title)}
          </button>
        `;
      })
      .join('');
  }

  function renderPalette() {
    let ans = 0;
    let notAns = 0;
    let marked = 0;
    let unvisited = 0;

    questions.forEach((q) => {
      const a = isAnswered(q);
      const m = q.response.markedForReview;
      const v = q.response.visited;
      if (m) marked += 1;
      else if (a) ans += 1;
      else if (v) notAns += 1;
      else unvisited += 1;
    });

    cntAnswered.textContent = String(ans);
    cntNotAnswered.textContent = String(notAns);
    cntMarked.textContent = String(marked);
    cntUnvisited.textContent = String(unvisited);

    paletteGrid.innerHTML = (exam.sections || [])
      .map((sec) => {
        const secQs = questions
          .map((q, idx) => ({ q, idx }))
          .filter((item) => item.q.sectionId === sec.sectionId);

        const btns = secQs
          .map(({ q, idx }) => {
            const isCur = idx === currentIdx;
            const a = isAnswered(q);
            const m = q.response.markedForReview;
            const v = q.response.visited;

            let cls = 'bg-slate-200 text-slate-700 hover:bg-slate-300';
            if (m && a) cls = 'bg-indigo-600 text-white ring-2 ring-emerald-400';
            else if (m) cls = 'bg-violet-600 text-white';
            else if (a) cls = 'bg-emerald-600 text-white';
            else if (v) cls = 'bg-rose-500 text-white';

            if (isCur) cls += ' ring-2 ring-offset-2 ring-slate-900';

            return `<button type="button" data-jump-q="${idx}" class="size-9 rounded-xl text-xs font-bold transition ${cls}">${idx + 1}</button>`;
          })
          .join('');

        return `
          <div class="space-y-2">
            <p class="text-[11px] font-bold uppercase tracking-wider text-slate-500">${escapeHtml(sec.title)}</p>
            <div class="grid grid-cols-5 gap-2">${btns}</div>
          </div>
        `;
      })
      .join('');
  }

  function renderCurrentQuestion() {
    const q = questions[currentIdx];
    if (!q) return;
    q.response.visited = true;

    qNumberEl.textContent = `Question ${currentIdx + 1} of ${questions.length}`;
    qTypeEl.textContent = q.type.replace(/_/g, ' ');
    qMarksEl.textContent = `+${q.marks} / -${q.negativeMarks}`;
    if (qPyqEl) {
      if (q.pyq?.isPyq) {
        qPyqEl.textContent = q.pyq.label ? `PYQ · ${q.pyq.label}` : 'PYQ';
        qPyqEl.classList.remove('hidden');
      } else {
        qPyqEl.classList.add('hidden');
      }
    }

    markBtn.classList.toggle('hidden', navRules.markForReview === false);
    markNextBtn.classList.toggle('hidden', navRules.markForReview === false);
    markBtn.classList.toggle('bg-violet-50', q.response.markedForReview);
    markBtn.classList.toggle('border-violet-300', q.response.markedForReview);
    markBtn.classList.toggle('text-violet-700', q.response.markedForReview);
    markLabel.textContent = q.response.markedForReview ? 'Marked' : 'Mark for Review';

    prevBtn.disabled = currentIdx === 0 || navRules.allowBackNavigation === false;
    skipBtn.classList.toggle('hidden', navRules.allowQuestionSkip === false);

    stemEl.innerHTML = q.stemHtml;
    stemEl.classList.toggle('text-lg', fontScale === 1);

    if (q.type === 'mcq_single' || q.type === 'mcq_multi' || q.type === 'true_false') {
      const isMulti = q.type === 'mcq_multi';
      const selected = new Set(q.response.selectedOptionKeys || []);

      answerAreaEl.innerHTML = (q.options || [])
        .map((opt) => {
          const active = selected.has(opt.key);
          return `
            <button
              type="button"
              data-pick-opt="${escapeHtml(opt.key)}"
              class="w-full text-left rounded-2xl border-2 p-4 flex items-start gap-3.5 transition ${
                active
                  ? 'border-indigo-600 bg-indigo-50/70 shadow-2xs'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
              }"
            >
              <span class="flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
              }">
                ${escapeHtml(opt.displayLabel)}
              </span>
              <div class="flex-1 text-sm text-slate-800 pt-0.5">${opt.textHtml}</div>
              ${isMulti ? `<span class="text-[10px] font-semibold text-slate-400 self-center">${active ? 'Selected' : ''}</span>` : ''}
            </button>
          `;
        })
        .join('');
    } else if (q.type === 'numerical') {
      const val = q.response.numericAnswer !== null && q.response.numericAnswer !== undefined ? q.response.numericAnswer : '';
      answerAreaEl.innerHTML = `
        <div class="max-w-sm space-y-2">
          <label class="block text-xs font-semibold text-slate-700">Enter Numeric Answer</label>
          <input type="number" step="any" id="er-num-input" value="${escapeHtml(val)}" placeholder="Type your numeric answer..." class="w-full rounded-xl border-slate-300 text-base font-mono py-3 px-4" />
        </div>
      `;
    } else if (q.type === 'short_answer') {
      answerAreaEl.innerHTML = `
        <div class="max-w-lg space-y-2">
          <label class="block text-xs font-semibold text-slate-700">Enter Your Answer</label>
          <input type="text" id="er-txt-input" value="${escapeHtml(q.response.textAnswer || '')}" placeholder="Type your answer..." class="w-full rounded-xl border-slate-300 text-sm py-3 px-4" />
        </div>
      `;
    }

    renderSectionTabs();
    renderPalette();
    if (window.lucide) window.lucide.createIcons();
  }

  function goToQuestion(nextIdx) {
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    if (nextIdx < currentIdx && navRules.allowBackNavigation === false) return;
    const curQ = questions[currentIdx];
    const nextQ = questions[nextIdx];
    if (navRules.allowSectionSwitch === false && nextQ.sectionId !== curQ.sectionId) {
      return;
    }
    persistQuestionState(curQ);
    currentIdx = nextIdx;
    renderCurrentQuestion();
  }

  // Answer interactions
  answerAreaEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-opt]');
    if (!btn) return;
    const q = questions[currentIdx];
    const key = btn.getAttribute('data-pick-opt');

    if (q.type === 'mcq_multi') {
      const set = new Set(q.response.selectedOptionKeys || []);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      q.response.selectedOptionKeys = Array.from(set);
    } else {
      q.response.selectedOptionKeys = [key];
    }
    renderCurrentQuestion();
    persistQuestionState(q);
  });

  let inputSaveTimer;
  answerAreaEl.addEventListener('input', (e) => {
    const q = questions[currentIdx];
    if (e.target.id === 'er-num-input') {
      q.response.numericAnswer = e.target.value === '' ? null : Number(e.target.value);
    } else if (e.target.id === 'er-txt-input') {
      q.response.textAnswer = e.target.value;
    } else {
      return;
    }
    renderPalette();
    clearTimeout(inputSaveTimer);
    inputSaveTimer = setTimeout(() => persistQuestionState(q), 350);
  });

  clearBtn.addEventListener('click', () => {
    const q = questions[currentIdx];
    q.response.selectedOptionKeys = [];
    q.response.numericAnswer = null;
    q.response.textAnswer = '';
    renderCurrentQuestion();
    persistQuestionState(q);
  });

  markBtn.addEventListener('click', () => {
    const q = questions[currentIdx];
    q.response.markedForReview = !q.response.markedForReview;
    renderCurrentQuestion();
    persistQuestionState(q);
  });

  prevBtn.addEventListener('click', () => goToQuestion(currentIdx - 1));
  skipBtn.addEventListener('click', () => goToQuestion(Math.min(questions.length - 1, currentIdx + 1)));
  saveNextBtn.addEventListener('click', () => {
    if (currentIdx < questions.length - 1) goToQuestion(currentIdx + 1);
    else persistQuestionState(questions[currentIdx]);
  });
  markNextBtn.addEventListener('click', () => {
    const q = questions[currentIdx];
    q.response.markedForReview = true;
    if (currentIdx < questions.length - 1) goToQuestion(currentIdx + 1);
    else {
      persistQuestionState(q);
      renderCurrentQuestion();
    }
  });

  paletteGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-jump-q]');
    if (!btn) return;
    goToQuestion(Number(btn.getAttribute('data-jump-q')));
    paletteDrawer.classList.add('hidden');
  });

  sectionTabsEl.addEventListener('click', (e) => {
    if (navRules.allowSectionSwitch === false) return;
    const btn = e.target.closest('[data-jump-section]');
    if (!btn) return;
    const sid = btn.getAttribute('data-jump-section');
    const idx = questions.findIndex((q) => q.sectionId === sid);
    if (idx !== -1) goToQuestion(idx);
  });

  // Mobile palette drawer
  const mobilePalBtn = document.getElementById('er-palette-mobile-btn');
  const mobilePalClose = document.getElementById('er-palette-close');
  if (mobilePalBtn) {
    mobilePalBtn.addEventListener('click', () => paletteDrawer.classList.remove('hidden'));
  }
  if (mobilePalClose) {
    mobilePalClose.addEventListener('click', () => paletteDrawer.classList.add('hidden'));
  }

  // Font & Fullscreen
  document.getElementById('er-font-btn').addEventListener('click', () => {
    fontScale = fontScale === 0 ? 1 : 0;
    renderCurrentQuestion();
  });
  document.getElementById('er-fullscreen-btn').addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  });

  // Calculator (CSP-safe recursive-descent arithmetic evaluator, no eval/Function)
  function evaluateArithmetic(expr) {
    let pos = 0;
    const s = String(expr || '').replace(/\s+/g, '');
    if (!s) return NaN;

    function parseExpr() {
      let left = parseTerm();
      while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
        const op = s[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parseFactor();
      while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
        const op = s[pos++];
        const right = parseFactor();
        left = op === '*' ? left * right : left / right;
      }
      return left;
    }

    function parseFactor() {
      if (s[pos] === '+') {
        pos++;
        return parseFactor();
      }
      if (s[pos] === '-') {
        pos++;
        return -parseFactor();
      }
      if (s[pos] === '(') {
        pos++;
        const val = parseExpr();
        if (s[pos] !== ')') throw new Error('Unmatched parenthesis');
        pos++;
        return val;
      }
      const start = pos;
      while (pos < s.length && ((s[pos] >= '0' && s[pos] <= '9') || s[pos] === '.')) {
        pos++;
      }
      if (start === pos) throw new Error('Unexpected token');
      const num = Number(s.slice(start, pos));
      if (!Number.isFinite(num)) throw new Error('Invalid number');
      return num;
    }

    const result = parseExpr();
    if (pos !== s.length) throw new Error('Unexpected trailing characters');
    return result;
  }

  const calcToggle = document.getElementById('er-calc-toggle');
  const calcBox = document.getElementById('er-calc-box');
  const calcClose = document.getElementById('er-calc-close');
  const calcDisplay = document.getElementById('er-calc-display');
  let calcExpr = '';
  if (calcToggle && calcBox) {
    calcToggle.addEventListener('click', () => calcBox.classList.toggle('hidden'));
    calcClose.addEventListener('click', () => calcBox.classList.add('hidden'));
    document.getElementById('er-calc-keys').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ck]');
      if (!btn) return;
      const k = btn.getAttribute('data-ck');
      if (k === 'C') {
        calcExpr = '';
        calcDisplay.value = '0';
      } else if (k === '=') {
        try {
          if (/^[0-9+\-*/().\s]+$/.test(calcExpr)) {
            const val = evaluateArithmetic(calcExpr);
            calcExpr = Number.isFinite(val) ? String(val) : '';
            calcDisplay.value = calcExpr || 'Error';
          }
        } catch {
          calcExpr = '';
          calcDisplay.value = 'Error';
        }
      } else {
        calcExpr += k;
        calcDisplay.value = calcExpr;
      }
    });
  }

  // Submit Exam (bulk-syncs all in-memory answers atomically so none are ever lost)
  async function finalizeExam(auto = false) {
    if (isSubmitting) return;
    isSubmitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';

    const allResponses = questions.map((q) => ({
      questionId: q.id,
      selectedOptionKeys: q.response.selectedOptionKeys || [],
      numericAnswer: q.response.numericAnswer ?? null,
      textAnswer: q.response.textAnswer || '',
      markedForReview: Boolean(q.response.markedForReview),
      visited: Boolean(q.response.visited),
    }));

    try {
      const res = await apiFetchWithRefresh(`/api/exams/attempts/${encodeURIComponent(attemptId)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({ auto, responses: allResponses }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data?.redirectTo) {
        window.location.href = json.data.redirectTo;
        return;
      }
      isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit';
      if (window.Swal) {
        window.Swal.fire('Submission Issue', json.message || 'Please click Submit again.', 'warning');
      } else {
        window.alert(json.message || 'Could not submit exam. Please try again.');
      }
    } catch {
      isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit';
      if (window.Swal) {
        window.Swal.fire('Network Error', 'Connection interrupted. Please click Submit again.', 'error');
      } else {
        window.alert('Network error. Please click Submit again.');
      }
    }
  }

  submitBtn.addEventListener('click', async () => {
    const answered = questions.filter(isAnswered).length;
    const unattempted = questions.length - answered;
    if (window.Swal) {
      const res = await window.Swal.fire({
        title: 'Submit Exam?',
        html: `<p class="text-sm text-slate-600">Answered: <strong>${answered}</strong> · Unattempted: <strong>${unattempted}</strong></p>`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Yes, Submit Now',
        confirmButtonColor: '#059669',
      });
      if (res.isConfirmed) finalizeExam(false);
    } else if (window.confirm(`Submit exam? Answered: ${answered}, Unattempted: ${unattempted}`)) {
      finalizeExam(false);
    }
  });

  // Live Countdown Timer
  function tickTimer() {
    if (!expiresAtMs) {
      timerText.textContent = 'Untimed';
      return;
    }
    const nowMs = Date.now() + serverOffsetMs;
    const remSec = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
    const h = Math.floor(remSec / 3600);
    const m = Math.floor((remSec % 3600) / 60);
    const s = remSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    timerText.textContent = h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;

    if (remSec <= 60) {
      timerBox.className = 'flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 font-mono text-xs sm:text-sm font-bold tabular-nums text-white animate-pulse';
    } else if (remSec <= 300) {
      timerBox.className = 'flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 font-mono text-xs sm:text-sm font-bold tabular-nums text-slate-950';
    }

    if (remSec <= 0 && !isSubmitting) {
      finalizeExam(true);
    }
  }
  tickTimer();
  setInterval(tickTimer, 1000);

  // Integrity Rules
  if (integrityRules.disableCopyPaste) {
    stemEl.addEventListener('copy', (e) => e.preventDefault());
    stemEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function syncViolationUI() {
    if (integrityRules.tabSwitchLimit > 0 || attemptMeta.tabSwitchCount > 0) {
      violationPill.classList.remove('hidden');
      violationCountEl.textContent = `${attemptMeta.tabSwitchCount}${integrityRules.tabSwitchLimit > 0 ? `/${integrityRules.tabSwitchLimit}` : ''}`;
    }
  }
  syncViolationUI();

  if (integrityRules.tabSwitchLimit > 0) {
    document.addEventListener('visibilitychange', async () => {
      if (!document.hidden || isSubmitting) return;
      try {
        const res = await fetch(`/api/exams/attempts/${encodeURIComponent(attemptId)}/violation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
          body: JSON.stringify({ type: 'tab_switch' }),
        });
        const json = await res.json();
        if (json.data?.autoSubmitted) {
          window.location.href = json.data.redirectTo;
          return;
        }
        attemptMeta.tabSwitchCount = json.data?.tabSwitchCount || attemptMeta.tabSwitchCount + 1;
        syncViolationUI();
      } catch {
        // ignore
      }
    });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'ArrowRight') goToQuestion(currentIdx + 1);
    else if (e.key === 'ArrowLeft') goToQuestion(currentIdx - 1);
    else if (/^[1-8]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const q = questions[currentIdx];
      if (q?.options?.[idx]) {
        const btn = answerAreaEl.querySelector(`[data-pick-opt="${q.options[idx].key}"]`);
        if (btn) btn.click();
      }
    }
  });

  renderCurrentQuestion();
})();
