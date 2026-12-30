/**
 * Compact Certificate Modal Loader & High-Resolution PNG Image Downloader
 */
(function () {
  'use strict';

  const modal = document.getElementById('cert-modal');
  const codeEl = document.getElementById('cert-modal-code');
  const bodyEl = document.getElementById('cert-modal-body');
  const closeBtn = document.getElementById('cert-modal-close');
  const downloadBtn = document.getElementById('cert-modal-download');
  const downloadLabel = document.getElementById('cert-modal-dl-label');

  let activeCert = null;
  let activeQrSvg = '';
  let activePreviewUrl = '';
  let activePngBlob = null;

  function clearActivePreview() {
    if (activePreviewUrl) {
      URL.revokeObjectURL(activePreviewUrl);
      activePreviewUrl = '';
    }
    activePngBlob = null;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const THEMES = {
    navy_gold: {
      outer: 'border-[#162044]',
      inner: 'border-[#c89d46]',
      header: 'bg-gradient-to-r from-[#0f172a] via-[#1b2754] to-[#1e1b4b]',
      pill: 'bg-[#fef9ec] text-[#946716] border-[#e8cf8a]',
      ribbon: 'bg-[#0f172a] text-[#f5d588] border-[#c89d46]',
      accent: 'text-[#b58428]',
      sealOuter: '#162044',
      sealInner: '#c89d46',
      gradStart: '#0f172a',
      gradMid: '#1b2754',
      gradEnd: '#1e1b4b',
      gold: '#c89d46',
      pillHexBg: '#fef9ec',
      pillHexText: '#946716',
    },
    emerald_slate: {
      outer: 'border-[#064e3b]',
      inner: 'border-[#c8a04b]',
      header: 'bg-gradient-to-r from-[#022c22] via-[#064e3b] to-[#0f172a]',
      pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      ribbon: 'bg-[#064e3b] text-emerald-100 border-[#c8a04b]',
      accent: 'text-[#047857]',
      sealOuter: '#064e3b',
      sealInner: '#c8a04b',
      gradStart: '#022c22',
      gradMid: '#064e3b',
      gradEnd: '#0f172a',
      gold: '#c8a04b',
      pillHexBg: '#ecfdf5',
      pillHexText: '#065f46',
    },
    royal_indigo: {
      outer: 'border-[#1e1b4b]',
      inner: 'border-[#818cf8]',
      header: 'bg-gradient-to-r from-[#1e1b4b] via-[#312e81] to-[#1e293b]',
      pill: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      ribbon: 'bg-[#1e1b4b] text-indigo-100 border-[#818cf8]',
      accent: 'text-[#4338ca]',
      sealOuter: '#312e81',
      sealInner: '#fbbf24',
      gradStart: '#1e1b4b',
      gradMid: '#312e81',
      gradEnd: '#1e293b',
      gold: '#818cf8',
      pillHexBg: '#eef2ff',
      pillHexText: '#3730a3',
    },
  };

  function renderCompactCertificate(c, qrSvg) {
    const th = THEMES[c.theme] || THEMES.navy_gold;
    const totalSec = Math.max(0, Number(c.timeSpentSeconds || 0));
    const durMins = Math.floor(totalSec / 60);
    const durSecs = totalSec % 60;
    const issuedDate = c.issuedAt
      ? new Date(c.issuedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      : '—';
    const examDate = c.examSubmittedAt
      ? new Date(c.examSubmittedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      : issuedDate;

    const sectionsHtml =
      Array.isArray(c.sectionBreakdown) && c.sectionBreakdown.length > 0
        ? `
          <div class="pt-1">
            <p class="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Sections</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              ${c.sectionBreakdown
                .map(
                  (s) => `
                  <div class="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span class="font-semibold text-slate-800 truncate">${esc(s.title)}</span>
                    <span class="shrink-0 font-bold text-slate-900 tabular-nums">${s.obtained}/${s.total} <span class="text-slate-400 font-medium">(${s.correct}/${s.totalQuestions}✓)</span></span>
                  </div>
                `
                )
                .join('')}
            </div>
          </div>
        `
        : '';

    const revokedBanner =
      c.status === 'revoked'
        ? `<div class="mb-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] text-rose-800"><strong>Revoked:</strong> ${esc(c.revokeReason || 'Revoked by issuing organization')}</div>`
        : '';

    return `
      ${revokedBanner}
      <article id="cert-modal-sheet" class="cert-sheet rounded-2xl bg-[#fffdf9] shadow-lg border-4 ${th.outer} p-2 relative overflow-hidden">
        <div class="relative border-2 ${th.inner} rounded-xl px-4 py-4 sm:px-6 sm:py-5 bg-white/85 space-y-4">
          <header class="${th.header} rounded-xl px-4 py-3 text-white flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25 font-bold text-xs">
                ${esc(String(c.organizationName || 'EP').slice(0, 2).toUpperCase())}
              </span>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <p class="text-xs sm:text-sm font-bold truncate">${esc(c.organizationName)}</p>
                  ${c.isOrgVerified ? '<span class="inline-flex size-3.5 items-center justify-center rounded-full bg-sky-500 text-white text-[9px] font-bold">✓</span>' : ''}
                </div>
                <p class="text-[9px] uppercase tracking-[0.18em] text-slate-300 font-semibold">Official Credential</p>
              </div>
            </div>
            <div class="text-right">
              <span class="rounded bg-white/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-200 ring-1 ring-white/20">${esc(c.certificateCode)}</span>
              <p class="text-[10px] text-slate-300 mt-0.5">${esc(issuedDate)}</p>
            </div>
          </header>

          <div class="text-center space-y-2">
            <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[10px] font-bold uppercase tracking-[0.16em] ${th.pill}">
              ${c.passed ? 'Qualified Credential' : 'Participation Credential'}
            </span>
            <h1 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 uppercase font-serif">${esc(c.certificateTitle)}</h1>
            <p class="text-[11px] text-slate-500 italic">This credential is proudly presented to</p>
            <h2 class="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 font-serif">${esc(c.candidateName)}</h2>
            <div>
              <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider ${th.ribbon}">
                Grade: ${esc(c.gradeLabel)} &middot; ${c.passed ? 'PASSED' : 'COMPLETED'}
              </span>
            </div>
            <p class="max-w-xl mx-auto text-xs text-slate-600 leading-relaxed pt-0.5">
              for completing <strong class="text-slate-900">${esc(c.examTitle)}</strong>
              ${c.syllabusTitle ? `(${esc(c.syllabusTitle)})` : ''}
              conducted by <strong class="text-slate-900">${esc(c.organizationName)}</strong> on <strong class="text-slate-900">${esc(examDate)}</strong>.
            </p>
          </div>

          <div class="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              <div class="rounded-lg border border-slate-200/80 bg-white px-2 py-1.5">
                <p class="text-[9px] font-semibold uppercase text-slate-400">Score</p>
                <p class="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">${c.scoreObtained}/${c.scoreTotal}</p>
              </div>
              <div class="rounded-lg border border-slate-200/80 bg-white px-2 py-1.5">
                <p class="text-[9px] font-semibold uppercase text-slate-400">Percent</p>
                <p class="text-xs sm:text-sm font-bold ${c.passed ? 'text-emerald-600' : 'text-slate-800'} tabular-nums">${c.percentage}%</p>
              </div>
              <div class="rounded-lg border border-slate-200/80 bg-white px-2 py-1.5">
                <p class="text-[9px] font-semibold uppercase text-slate-400">Rank</p>
                <p class="text-xs sm:text-sm font-bold ${th.accent} tabular-nums">${c.rank ? `#${c.rank}` : '—'}</p>
              </div>
              <div class="rounded-lg border border-slate-200/80 bg-white px-2 py-1.5">
                <p class="text-[9px] font-semibold uppercase text-slate-400">Accuracy</p>
                <p class="text-[11px] font-bold tabular-nums"><span class="text-emerald-600">${c.correctCount}✓</span> <span class="text-rose-600">${c.incorrectCount}✗</span> <span class="text-slate-400">${c.unattemptedCount}–</span></p>
              </div>
              <div class="col-span-2 sm:col-span-1 rounded-lg border border-slate-200/80 bg-white px-2 py-1.5">
                <p class="text-[9px] font-semibold uppercase text-slate-400">Time</p>
                <p class="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">${durMins}m ${durSecs}s</p>
              </div>
            </div>
            ${sectionsHtml}
          </div>

          <footer class="pt-1 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100">
            <div class="space-y-0.5">
              <p class="text-sm font-serif italic font-semibold text-slate-900">${esc(c.signatoryName || c.organizationName)}</p>
              <div class="h-px w-36 bg-slate-300"></div>
              <p class="text-[10px] font-bold uppercase tracking-wider text-slate-600">${esc(c.signatoryTitle || 'Controller of Examinations')}</p>
            </div>

            <svg viewBox="0 0 120 120" class="size-16 shrink-0">
              <circle cx="60" cy="60" r="54" fill="${th.sealOuter}" stroke="${th.sealInner}" stroke-width="3"/>
              <circle cx="60" cy="60" r="46" fill="none" stroke="${th.sealInner}" stroke-width="1.2" stroke-dasharray="3 2.5"/>
              <path d="M60 33 L66 49 L83 49 L69 59 L74 75 L60 65 L46 75 L51 59 L37 49 L54 49 Z" fill="${th.sealInner}"/>
              <text x="60" y="94" text-anchor="middle" fill="#ffffff" font-size="8" font-weight="700" letter-spacing="1.4">VERIFIED</text>
            </svg>

            <div class="flex items-center gap-2">
              <div class="text-right">
                <p class="text-[9px] font-bold uppercase tracking-wider text-slate-400">Verify</p>
                <p class="font-mono text-[10px] font-bold text-slate-800">${esc(c.certificateCode)}</p>
              </div>
              <div class="size-14 shrink-0 rounded-lg border border-slate-200 bg-white p-1 text-slate-900">
                ${qrSvg || ''}
              </div>
            </div>
          </footer>
        </div>
      </article>
    `;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function buildCertificateCanvas(c, qrSvg) {
    const W = 2400;
    const H = 1700;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const th = THEMES[c.theme] || THEMES.navy_gold;

    // Warm ivory background
    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(0, 0, W, H);

    // Outer frame
    ctx.strokeStyle = th.sealOuter;
    ctx.lineWidth = 14;
    roundRect(ctx, 42, 42, W - 84, H - 84, 34);
    ctx.stroke();

    // Inner gold/accent frame
    ctx.strokeStyle = th.gold;
    ctx.lineWidth = 5;
    roundRect(ctx, 76, 76, W - 152, H - 152, 24);
    ctx.stroke();

    // Corner star/diamond accents
    [
      [110, 110],
      [W - 110, 110],
      [110, H - 110],
      [W - 110, H - 110],
    ].forEach(([cx, cy]) => {
      ctx.fillStyle = th.gold;
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Subtle geometric watermark
    ctx.save();
    ctx.translate(W / 2, H / 2 + 40);
    ctx.globalAlpha = 0.04;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, 340, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 260, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Header gradient banner
    const hGrad = ctx.createLinearGradient(120, 120, W - 120, 280);
    hGrad.addColorStop(0, th.gradStart);
    hGrad.addColorStop(0.55, th.gradMid);
    hGrad.addColorStop(1, th.gradEnd);
    ctx.fillStyle = hGrad;
    roundRect(ctx, 126, 122, W - 252, 168, 24);
    ctx.fill();

    // Org Monogram badge
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(ctx, 164, 156, 100, 100, 20);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 40px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(c.organizationName || 'EP').slice(0, 2).toUpperCase(), 214, 208);

    // Org Name & Tagline
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 40px Inter, system-ui, sans-serif';
    ctx.fillText(String(c.organizationName || 'ExamPulse Institute'), 292, 192, W - 820);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.fillText('OFFICIAL EXAMPULSE ASSESSMENT CREDENTIAL', 292, 234);

    // Credential ID & Issue Date (right side of header)
    const issuedDate = c.issuedAt
      ? new Date(c.issuedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
      : '—';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 32px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(String(c.certificateCode || ''), W - 166, 190);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 24px Inter, system-ui, sans-serif';
    ctx.fillText(`Issued: ${issuedDate}`, W - 166, 234);

    // Credential Pill
    ctx.textAlign = 'center';
    const badgeLabel = c.passed ? 'QUALIFIED CREDENTIAL' : 'PARTICIPATION CREDENTIAL';
    ctx.fillStyle = th.pillHexBg;
    roundRect(ctx, W / 2 - 220, 336, 440, 50, 25);
    ctx.fill();
    ctx.strokeStyle = th.gold;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = th.pillHexText;
    ctx.font = '700 21px Inter, system-ui, sans-serif';
    ctx.fillText(badgeLabel, W / 2, 362);

    // Certificate Title
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 66px Georgia, serif';
    ctx.fillText(String(c.certificateTitle || 'CERTIFICATE OF ACHIEVEMENT').toUpperCase(), W / 2, 448, 1900);

    // Ornamental Divider
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 240, 498);
    ctx.lineTo(W / 2 - 28, 498);
    ctx.moveTo(W / 2 + 28, 498);
    ctx.lineTo(W / 2 + 240, 498);
    ctx.stroke();
    ctx.fillStyle = th.gold;
    ctx.save();
    ctx.translate(W / 2, 498);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-10, -10, 20, 20);
    ctx.restore();

    // Presentation line + Recipient Name
    ctx.fillStyle = '#64748b';
    ctx.font = 'italic 30px Georgia, serif';
    ctx.fillText('This credential is proudly presented to', W / 2, 558);

    ctx.fillStyle = '#020617';
    ctx.font = '700 92px Georgia, serif';
    ctx.fillText(String(c.candidateName || 'Candidate'), W / 2, 648, 1900);

    // Grade Ribbon
    const ribbonText = `GRADE: ${String(c.gradeLabel || 'Qualified').toUpperCase()}  ·  ${c.passed ? 'PASSED' : 'COMPLETED'}`;
    ctx.fillStyle = th.sealOuter;
    roundRect(ctx, W / 2 - 300, 704, 600, 52, 26);
    ctx.fill();
    ctx.strokeStyle = th.gold;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText(ribbonText, W / 2, 731);

    // Citation paragraph
    const examDate = c.examSubmittedAt
      ? new Date(c.examSubmittedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      : issuedDate;
    const citation = `for successfully completing ${c.examTitle}${c.syllabusTitle ? ` (${c.syllabusTitle})` : ''} conducted by ${c.organizationName} on ${examDate}.`;
    ctx.fillStyle = '#334155';
    ctx.font = '500 30px Inter, system-ui, sans-serif';
    const citeLines = wrapLines(ctx, citation, 1820);
    citeLines.slice(0, 2).forEach((ln, idx) => {
      ctx.fillText(ln, W / 2, 810 + idx * 42);
    });

    // Transcript Card
    const hasSecs = Array.isArray(c.sectionBreakdown) && c.sectionBreakdown.length > 0;
    const boxY = hasSecs ? 892 : 914;
    const boxH = hasSecs ? 394 : 264;
    ctx.fillStyle = '#f8fafc';
    roundRect(ctx, 160, boxY, W - 320, boxH, 26);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText('OFFICIAL SCORE TRANSCRIPT', 204, boxY + 42);
    ctx.textAlign = 'right';
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.fillText(`TYPE: ${String(c.examType || 'scheduled').toUpperCase()}   ·   PASSING: ${c.passingPercentage}%`, W - 204, boxY + 42);

    const totalSec = Math.max(0, Number(c.timeSpentSeconds || 0));
    const durStr = `${Math.floor(totalSec / 60)}m ${totalSec % 60}s`;
    const metrics = [
      { label: 'SCORE', val: `${c.scoreObtained} / ${c.scoreTotal}`, color: '#0f172a' },
      { label: 'PERCENTAGE', val: `${c.percentage}%`, color: c.passed ? '#059669' : '#0f172a' },
      { label: 'RANK & %ILE', val: c.rank ? `#${c.rank} (${c.percentile ?? 100}%)` : '—', color: th.sealOuter },
      { label: 'ACCURACY', val: `${c.correctCount}✓  ${c.incorrectCount}✗  ${c.unattemptedCount}–`, color: '#0f172a' },
      { label: 'TIME TAKEN', val: durStr, color: '#0f172a' },
    ];
    const mGap = 24;
    const mW = (W - 408 - mGap * 4) / 5;
    metrics.forEach((m, i) => {
      const mx = 204 + i * (mW + mGap);
      const my = boxY + 74;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, mx, my, mW, 136, 18);
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 20px Inter, system-ui, sans-serif';
      ctx.fillText(m.label, mx + mW / 2, my + 42);
      ctx.fillStyle = m.color;
      ctx.font = '700 34px Inter, system-ui, sans-serif';
      ctx.fillText(m.val, mx + mW / 2, my + 94);
    });

    if (hasSecs) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = '700 20px Inter, system-ui, sans-serif';
      ctx.fillText('SECTION-WISE BREAKDOWN', 204, boxY + 254);
      const secs = c.sectionBreakdown.slice(0, 3);
      const sGap = 24;
      const sW = (W - 408 - sGap * (secs.length - 1)) / secs.length;
      secs.forEach((s, i) => {
        const sx = 204 + i * (sW + sGap);
        const sy = boxY + 278;
        ctx.fillStyle = '#ffffff';
        roundRect(ctx, sx, sy, sW, 80, 16);
        ctx.fill();
        ctx.strokeStyle = '#e2e8f0';
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1e293b';
        ctx.font = '700 24px Inter, system-ui, sans-serif';
        ctx.fillText(String(s.title).slice(0, 24), sx + 22, sy + 42);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 24px Inter, system-ui, sans-serif';
        ctx.fillText(`${s.obtained}/${s.total} (${s.correct}/${s.totalQuestions}✓)`, sx + sW - 22, sy + 42);
      });
    }

    // Bottom Footer: Signatory, Official Seal, QR Matrix
    const footY = 1435;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'italic 700 42px Georgia, serif';
    ctx.fillText(String(c.signatoryName || c.organizationName), 170, footY - 22, 460);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(170, footY + 12);
    ctx.lineTo(590, footY + 12);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText(String(c.signatoryTitle || 'Controller of Examinations').toUpperCase(), 170, footY + 46, 460);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    ctx.fillText(String(c.organizationName || ''), 170, footY + 80, 460);

    // Center Official Seal
    const sealX = W / 2;
    const sealY = footY + 16;
    ctx.fillStyle = th.sealOuter;
    ctx.beginPath();
    ctx.arc(sealX, sealY, 102, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = th.sealInner;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sealX, sealY, 84, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = th.sealInner;
    ctx.beginPath();
    for (let k = 0; k < 5; k += 1) {
      const a1 = ((k * 72 - 90) * Math.PI) / 180;
      const a2 = (((k * 72 + 36) - 90) * Math.PI) / 180;
      const r1 = 36;
      const r2 = 15;
      if (k === 0) ctx.moveTo(sealX + Math.cos(a1) * r1, sealY - 8 + Math.sin(a1) * r1);
      else ctx.lineTo(sealX + Math.cos(a1) * r1, sealY - 8 + Math.sin(a1) * r1);
      ctx.lineTo(sealX + Math.cos(a2) * r2, sealY - 8 + Math.sin(a2) * r2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.fillText('VERIFIED', sealX, sealY + 54);

    // Right QR Matrix + Code
    const qrBoxSize = 172;
    const qrX = W - 170 - qrBoxSize;
    const qrY = footY - 72;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 16);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (qrSvg) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(qrSvg, 'image/svg+xml');
      const rects = doc.querySelectorAll('g rect');
      const pad = 12;
      const cell = (qrBoxSize - pad * 2) / 23;
      ctx.fillStyle = '#0f172a';
      rects.forEach((r) => {
        const rx = Number(r.getAttribute('x') || 0);
        const ry = Number(r.getAttribute('y') || 0);
        ctx.fillRect(qrX + pad + rx * cell, qrY + pad + ry * cell, cell + 0.4, cell + 0.4);
      });
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    ctx.fillText('VERIFY ONLINE', qrX - 24, footY - 26);
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 28px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(String(c.certificateCode || ''), qrX - 24, footY + 12);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    ctx.fillText(`/verify/${c.certificateCode}`, qrX - 24, footY + 46);

    return canvas;
  }

  function triggerBlobDownload(blob, code) {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ExamPulse-Certificate-${code || 'credential'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadHighResCertificatePng(c, qrSvg) {
    const canvas = buildCertificateCanvas(c, qrSvg);
    canvas.toBlob((blob) => triggerBlobDownload(blob, c.certificateCode), 'image/png', 1.0);
  }

  window.epDownloadCertificatePng = downloadHighResCertificatePng;

  async function openCertificateModal(attemptId) {
    if (!attemptId) return;
    clearActivePreview();
    activeCert = null;
    activeQrSvg = '';
    if (downloadBtn) downloadBtn.disabled = true;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.classList.add('overflow-hidden');
    if (codeEl) codeEl.textContent = 'Generating 2400×1700 preview...';
    bodyEl.innerHTML = '<div class="py-12 text-center text-xs text-slate-500">Rendering HD certificate preview...</div>';

    try {
      const res = await fetch(`/api/certificates/${encodeURIComponent(attemptId)}`);
      const json = await res.json();
      if (!res.ok || !json.data) {
        throw new Error(json.message || 'Could not load certificate.');
      }
      const { certificate, qrSvg } = json.data;
      activeCert = certificate;
      activeQrSvg = qrSvg || '';

      const canvas = buildCertificateCanvas(certificate, activeQrSvg);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            bodyEl.innerHTML = renderCompactCertificate(certificate, qrSvg);
            return;
          }
          activePngBlob = blob;
          activePreviewUrl = URL.createObjectURL(blob);
          const revokedNotice =
            certificate.status === 'revoked'
              ? `<div class="mb-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] text-rose-800"><strong>Revoked:</strong> ${esc(certificate.revokeReason || 'Revoked by issuing organization')}</div>`
              : '';
          bodyEl.innerHTML = `
            ${revokedNotice}
            <div class="mx-auto w-full">
              <img
                src="${activePreviewUrl}"
                alt="${esc(certificate.certificateTitle)} — ${esc(certificate.candidateName)}"
                class="w-full h-auto block rounded-xl shadow-lg border border-slate-200 bg-[#fffdf9]"
              />
            </div>
          `;
          if (codeEl) {
            codeEl.textContent = `${certificate.certificateCode} · 2400×1700 HD · ${certificate.status === 'revoked' ? 'Revoked' : 'Verified'}`;
          }
          if (downloadBtn) downloadBtn.disabled = false;
        },
        'image/png',
        1.0
      );
      if (window.lucide) window.lucide.createIcons();
    } catch (err) {
      if (codeEl) codeEl.textContent = 'Unavailable';
      bodyEl.innerHTML = `<div class="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-xs text-rose-700">${esc(err.message || 'Could not load certificate.')}</div>`;
    }
  }

  function closeModal() {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.body.classList.remove('overflow-hidden');
    clearActivePreview();
  }

  if (modal) {
    closeBtn?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    });

    downloadBtn?.addEventListener('click', () => {
      if (!activeCert) return;
      if (downloadLabel) downloadLabel.textContent = 'Downloading HD Image...';
      try {
        if (activePngBlob) {
          triggerBlobDownload(activePngBlob, activeCert.certificateCode);
        } else {
          downloadHighResCertificatePng(activeCert, activeQrSvg);
        }
        setTimeout(() => {
          if (downloadLabel) downloadLabel.textContent = 'Download Certificate (HD Image)';
        }, 1200);
      } catch {
        if (downloadLabel) downloadLabel.textContent = 'Download Certificate (HD Image)';
      }
    });

    document.addEventListener('click', (e) => {
      const trigger = e.target.closest('[data-open-cert-modal]');
      if (!trigger) return;
      e.preventDefault();
      openCertificateModal(trigger.getAttribute('data-open-cert-modal'));
    });
  }
})();
