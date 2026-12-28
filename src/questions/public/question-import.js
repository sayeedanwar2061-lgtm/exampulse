/**
 * Bulk CSV / JSON Import Modal (Preview + Duplicate Detection + Commit)
 */
(function () {
  'use strict';

  const modal = document.getElementById('qb-import-modal');
  if (!modal) return;

  const fileInput = document.getElementById('qi-file');
  const statusSelect = document.getElementById('qi-default-status');
  const visSelect = document.getElementById('qi-default-visibility');
  const setInput = document.getElementById('qi-question-set');
  const sylSelect = document.getElementById('qi-syllabus');

  const previewBox = document.getElementById('qi-preview-box');
  const previewSummary = document.getElementById('qi-preview-summary');
  const previewRows = document.getElementById('qi-preview-rows');
  const previewBtn = document.getElementById('qi-preview-btn');
  const commitBtn = document.getElementById('qi-commit-btn');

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

  function buildFormData() {
    const file = fileInput.files && fileInput.files[0];
    if (!file) {
      toast('warning', 'No file selected', 'Choose a .csv or .json file first.');
      return null;
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('defaultStatus', statusSelect.value);
    fd.append('defaultVisibility', visSelect.value);
    fd.append('questionSet', setInput ? setInput.value.trim() : '');
    fd.append('syllabus', sylSelect.value || '');
    return fd;
  }

  function badgeForStatus(st) {
    if (st === 'ready') return '<span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Ready</span>';
    return '<span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">Error</span>';
  }

  async function runPreview() {
    const fd = buildFormData();
    if (!fd) return;
    previewBtn.disabled = true;
    previewBtn.textContent = 'Analyzing...';

    try {
      const res = await fetch('/api/org/questions/import/preview', {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken() },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Preview failed', json.message || 'Unable to parse file.');
        return;
      }

      const s = json.data.summary;
      previewSummary.innerHTML = `
        <div class="rounded-xl bg-slate-50 p-2 border border-slate-200"><p class="text-[10px] text-slate-500">Total</p><p class="text-sm font-bold text-slate-900">${s.totalRows}</p></div>
        <div class="rounded-xl bg-emerald-50 p-2 border border-emerald-200"><p class="text-[10px] text-emerald-700">Ready</p><p class="text-sm font-bold text-emerald-700">${s.readyCount}</p></div>
        <div class="rounded-xl bg-slate-100 p-2 border border-slate-200"><p class="text-[10px] text-slate-600">Errors</p><p class="text-sm font-bold text-slate-800">${s.errorCount}</p></div>
      `;

      previewRows.innerHTML = (json.data.rows || [])
        .map(
          (r) => `
        <tr>
          <td class="px-3 py-2 font-mono text-slate-500">${r.row}</td>
          <td class="px-3 py-2 font-medium text-slate-700">${escapeHtml(r.type)}</td>
          <td class="px-3 py-2">${badgeForStatus(r.status)}</td>
          <td class="px-3 py-2 text-slate-600">
            <div class="truncate max-w-md">${escapeHtml(r.snippet || r.reason)}</div>
            ${r.status !== 'ready' ? `<div class="text-[10px] text-rose-600">${escapeHtml(r.reason)}</div>` : ''}
          </td>
        </tr>
      `
        )
        .join('');

      previewBox.classList.remove('hidden');
      commitBtn.classList.toggle('hidden', s.readyCount === 0);
    } catch {
      toast('error', 'Network error', 'Failed to preview import.');
    } finally {
      previewBtn.disabled = false;
      previewBtn.textContent = 'Preview File';
    }
  }

  async function runCommit() {
    const fd = buildFormData();
    if (!fd) return;
    commitBtn.disabled = true;
    commitBtn.textContent = 'Importing...';

    try {
      const res = await fetch('/api/org/questions/import/commit', {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken() },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', 'Import failed', json.message || 'Unable to import.');
        return;
      }
      toast('success', 'Import complete', json.message);
      closeModal();
      window.dispatchEvent(new CustomEvent('qb:reload'));
    } catch {
      toast('error', 'Network error', 'Failed to commit import.');
    } finally {
      commitBtn.disabled = false;
      commitBtn.textContent = 'Commit Import';
    }
  }

  function openModal() {
    fileInput.value = '';
    previewBox.classList.add('hidden');
    commitBtn.classList.add('hidden');
    modal.classList.remove('hidden');
  }

  function closeModal() {
    modal.classList.add('hidden');
  }

  modal.querySelectorAll('[data-close-import]').forEach((el) => el.addEventListener('click', closeModal));
  previewBtn.addEventListener('click', runPreview);
  commitBtn.addEventListener('click', runCommit);

  window.QBImport = { open: openModal, close: closeModal };
})();
