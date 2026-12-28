/**
 * Super Admin — Exam management actions (zero-reload, Swal loaders & inline spinners).
 */
(function () {
  'use strict';

  if (!window.AuthPortal) return;
  const { apiRequest, toast, withButtonBusy, softRefresh } = window.AuthPortal;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function openExamModal(existing = null) {
    const isEdit = Boolean(existing);
    const result = await window.Swal.fire({
      title: isEdit ? 'Edit Exam' : 'Create Exam',
      html: `
        <div class="text-left space-y-3 mt-1">
          <div>
            <label class="block text-xs font-medium text-slate-700 mb-1">Exam name <span class="text-rose-500">*</span></label>
            <input id="swal-exam-name" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" maxlength="120" placeholder="e.g. NEET UG, JEE Main, GATE CS" value="${esc(isEdit ? existing.name : '')}" />
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Short code</label>
              <input id="swal-exam-code" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono uppercase" maxlength="30" placeholder="NEET-UG" value="${esc(isEdit ? existing.code : '')}" />
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Category <span class="text-slate-400">(free text)</span></label>
              <input id="swal-exam-category" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" maxlength="80" placeholder="Medical, IT, Engineering..." value="${esc(isEdit ? existing.category : '')}" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea id="swal-exam-desc" rows="3" maxlength="1000" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" placeholder="Brief summary of this exam...">${esc(isEdit ? existing.description : '')}</textarea>
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: isEdit ? 'Save changes' : 'Create exam',
      confirmButtonColor: '#0f172a',
      cancelButtonColor: '#64748b',
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !window.Swal.isLoading(),
      preConfirm: async () => {
        const name = (document.getElementById('swal-exam-name').value || '').trim();
        if (name.length < 2) {
          window.Swal.showValidationMessage('Exam name must be at least 2 characters.');
          return false;
        }
        const res = await apiRequest(
          isEdit ? `/api/superadmin/exams/${encodeURIComponent(existing.id)}` : '/api/superadmin/exams',
          {
            method: isEdit ? 'PATCH' : 'POST',
            body: {
              name,
              code: (document.getElementById('swal-exam-code').value || '').trim(),
              category: (document.getElementById('swal-exam-category').value || '').trim(),
              description: (document.getElementById('swal-exam-desc').value || '').trim(),
            },
          }
        );
        if (!res.ok) {
          window.Swal.showValidationMessage(res.message);
          return false;
        }
        return res;
      },
    });

    if (!result.isConfirmed || !result.value) return;
    toast('success', result.value.message);
    await softRefresh(bindEvents);
  }

  async function openStatusModal(btn, examId, name, currentStatus) {
    let deps = { warnings: [] };
    await withButtonBusy(btn, '', async () => {
      const depsRes = await apiRequest(`/api/superadmin/exams/${encodeURIComponent(examId)}/dependencies`, {
        method: 'GET',
      });
      if (depsRes.ok) deps = depsRes.data;
    });

    const result = await window.Swal.fire({
      title: `Status for "${name}"`,
      html: `
        <div class="text-left space-y-3 mt-1">
          ${
            deps.warnings && deps.warnings.length
              ? `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">${esc(deps.warnings[0])}</div>`
              : ''
          }
          <select id="swal-exam-status" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="active" ${currentStatus === 'active' ? 'selected' : ''}>Active — Visible for orgs to import</option>
            <option value="inactive" ${currentStatus === 'inactive' ? 'selected' : ''}>Inactive — Hidden from new imports</option>
            <option value="archived" ${currentStatus === 'archived' ? 'selected' : ''}>Archived — Kept read-only for history</option>
          </select>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Update status',
      confirmButtonColor: '#0f172a',
      cancelButtonColor: '#64748b',
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !window.Swal.isLoading(),
      preConfirm: async () => {
        const status = document.getElementById('swal-exam-status').value;
        if (!status || status === currentStatus) return null;
        const res = await apiRequest(`/api/superadmin/exams/${encodeURIComponent(examId)}/status`, {
          method: 'PATCH',
          body: { status },
        });
        if (!res.ok) {
          window.Swal.showValidationMessage(res.message);
          return false;
        }
        return res;
      },
    });

    if (!result.isConfirmed || !result.value) return;
    toast('success', result.value.message);
    await softRefresh(bindEvents);
  }

  function bindEvents() {
    const createBtn = document.getElementById('btn-create-exam');
    if (createBtn) createBtn.onclick = () => openExamModal(null);

    document.querySelectorAll('[data-edit-exam]').forEach((btn) => {
      btn.onclick = () =>
        openExamModal({
          id: btn.dataset.editExam,
          name: btn.dataset.examName,
          code: btn.dataset.examCode,
          category: btn.dataset.examCategory,
          description: btn.dataset.examDescription,
        });
    });

    document.querySelectorAll('[data-status-exam]').forEach((btn) => {
      btn.onclick = () =>
        openStatusModal(btn, btn.dataset.statusExam, btn.dataset.examName, btn.dataset.currentStatus);
    });
  }

  bindEvents();
})();
