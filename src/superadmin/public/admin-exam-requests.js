/**
 * Super Admin — Approve / Reject Organization Exam Requests (zero-reload, Swal loaders).
 */
(function () {
  'use strict';

  if (!window.AuthPortal) return;
  const { apiRequest, toast, softRefresh } = window.AuthPortal;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bindEvents() {
    document.querySelectorAll('[data-approve-req]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.approveReq;
        const result = await window.Swal.fire({
          title: `Approve "${btn.dataset.reqName}"?`,
          html: `
            <div class="text-left space-y-3 mt-1">
              <label class="flex items-center gap-2 text-xs font-medium text-slate-800">
                <input id="swal-req-create" type="checkbox" checked class="rounded border-slate-300 text-slate-900" />
                Auto-create Exam &amp; starter syllabus template
              </label>
              <div>
                <label class="block text-xs font-medium text-slate-700 mb-1">Exam name</label>
                <input id="swal-req-name" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value="${esc(btn.dataset.reqName)}" />
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input id="swal-req-code" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono uppercase" value="${esc(btn.dataset.reqCode)}" />
                </div>
                <div>
                  <label class="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input id="swal-req-cat" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" value="${esc(btn.dataset.reqCategory)}" />
                </div>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700 mb-1">Review note (optional)</label>
                <textarea id="swal-req-note" rows="2" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" placeholder="Message visible to the requesting organization..."></textarea>
              </div>
            </div>
          `,
          showCancelButton: true,
          confirmButtonText: 'Approve Request',
          confirmButtonColor: '#059669',
          cancelButtonColor: '#64748b',
          showLoaderOnConfirm: true,
          allowOutsideClick: () => !window.Swal.isLoading(),
          preConfirm: async () => {
            const res = await apiRequest(`/api/superadmin/exam-requests/${encodeURIComponent(id)}/approve`, {
              method: 'POST',
              body: {
                createGlobalExam: Boolean(document.getElementById('swal-req-create').checked),
                name: (document.getElementById('swal-req-name').value || '').trim(),
                code: (document.getElementById('swal-req-code').value || '').trim(),
                category: (document.getElementById('swal-req-cat').value || '').trim(),
                description: btn.dataset.reqDescription || '',
                reviewNote: (document.getElementById('swal-req-note').value || '').trim(),
              },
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
      };
    });

    document.querySelectorAll('[data-reject-req]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.rejectReq;
        const result = await window.Swal.fire({
          title: `Reject "${btn.dataset.reqName}"?`,
          input: 'textarea',
          inputLabel: 'Reason (shown to the organization)',
          inputPlaceholder: 'e.g. Duplicate of an existing exam or out of scope...',
          showCancelButton: true,
          confirmButtonText: 'Reject Request',
          confirmButtonColor: '#e11d48',
          cancelButtonColor: '#64748b',
          showLoaderOnConfirm: true,
          allowOutsideClick: () => !window.Swal.isLoading(),
          inputValidator: (v) => (!v || v.trim().length < 3 ? 'Enter at least 3 characters.' : null),
          preConfirm: async (reviewNote) => {
            const res = await apiRequest(`/api/superadmin/exam-requests/${encodeURIComponent(id)}/reject`, {
              method: 'POST',
              body: { reviewNote: reviewNote.trim() },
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
      };
    });
  }

  bindEvents();
})();
