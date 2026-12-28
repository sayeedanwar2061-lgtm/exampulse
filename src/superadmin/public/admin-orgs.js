/**
 * Super Admin organization actions (zero-reload, Swal loaders & inline spinners).
 */
document.addEventListener('DOMContentLoaded', () => {
  const { apiRequest, toast, setButtonLoading, softRefresh } = window.AuthPortal;

  async function confirmWithNoteAndRun({
    title,
    text,
    placeholder,
    required = false,
    confirmText,
    confirmColor = '#0f172a',
    url,
    buildBody,
  }) {
    const result = await window.Swal.fire({
      title,
      text,
      input: 'textarea',
      inputPlaceholder: placeholder,
      showCancelButton: true,
      confirmButtonText: confirmText,
      confirmButtonColor: confirmColor,
      cancelButtonText: 'Cancel',
      reverseButtons: true,
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !window.Swal.isLoading(),
      inputValidator: (val) => {
        if (required && (!val || val.trim().length < 3)) {
          return 'Please enter a brief reason (minimum 3 characters).';
        }
        return undefined;
      },
      customClass: {
        popup: 'border border-slate-200 shadow-2xl',
        confirmButton: 'rounded-lg px-4 py-2 text-sm font-medium',
        cancelButton: 'rounded-lg px-4 py-2 text-sm font-medium',
      },
      preConfirm: async (val) => {
        const res = await apiRequest(url, {
          method: 'POST',
          body: buildBody(String(val || '').trim()),
        });
        if (!res.ok) {
          window.Swal.showValidationMessage(res.message);
          return false;
        }
        return res;
      },
    });

    if (!result.isConfirmed || !result.value) return;
    toast('success', 'Updated', result.value.message);
    await softRefresh(bindEvents);
  }

  function bindEvents() {
    document.querySelectorAll('[data-org-action]').forEach((btn) => {
      btn.onclick = async () => {
        const action = btn.dataset.orgAction;
        const orgId = btn.dataset.orgId;
        const orgName = btn.dataset.orgName || 'this organization';

        if (action === 'approve') {
          await confirmWithNoteAndRun({
            title: `Approve ${orgName}?`,
            text: 'They will gain full approved organization status and receive an email notification.',
            placeholder: 'Optional approval note...',
            confirmText: 'Approve',
            confirmColor: '#059669',
            url: `/api/superadmin/organizations/${orgId}/approve`,
            buildBody: (note) => ({ note }),
          });
        } else if (action === 'reject') {
          await confirmWithNoteAndRun({
            title: `Reject ${orgName}?`,
            text: 'Provide a clear reason so the institution understands what to update.',
            placeholder: 'e.g. Official domain could not be verified...',
            required: true,
            confirmText: 'Reject organization',
            confirmColor: '#e11d48',
            url: `/api/superadmin/organizations/${orgId}/reject`,
            buildBody: (reason) => ({ reason }),
          });
        } else if (action === 'suspend') {
          await confirmWithNoteAndRun({
            title: `Suspend ${orgName}?`,
            text: 'All active sessions will be terminated immediately and sign-in will be blocked.',
            placeholder: 'e.g. Policy violation or pending compliance check...',
            required: true,
            confirmText: 'Suspend',
            confirmColor: '#e11d48',
            url: `/api/superadmin/organizations/${orgId}/suspend`,
            buildBody: (reason) => ({ reason }),
          });
        } else if (action === 'reactivate') {
          await confirmWithNoteAndRun({
            title: `Reactivate ${orgName}?`,
            text: 'Their approved status and login access will be restored.',
            placeholder: 'Optional note...',
            confirmText: 'Reactivate',
            confirmColor: '#0f172a',
            url: `/api/superadmin/organizations/${orgId}/reactivate`,
            buildBody: (note) => ({ note }),
          });
        } else if (action === 'blue-tick') {
          const nextVerified = btn.dataset.nextVerified === 'true';
          const isApproved = btn.dataset.approved === 'true';
          if (nextVerified && !isApproved) {
            toast('error', 'Approve first', 'Only approved organizations can receive Blue Tick Verification.');
            return;
          }
          await confirmWithNoteAndRun({
            title: nextVerified ? `Grant Blue Tick to ${orgName}?` : `Revoke Blue Tick from ${orgName}?`,
            text: nextVerified
              ? 'The official blue verified badge will appear on their organization profile.'
              : 'The blue verified badge will be removed immediately.',
            placeholder: nextVerified ? 'Optional verification note (e.g. Verified .edu domain)...' : 'Optional reason for removal...',
            confirmText: nextVerified ? 'Grant Blue Tick' : 'Revoke Blue Tick',
            confirmColor: nextVerified ? '#0284c7' : '#e11d48',
            url: `/api/superadmin/organizations/${orgId}/blue-tick`,
            buildBody: (note) => ({ verified: nextVerified, note }),
          });
        }
      };
    });

    const notesForm = document.getElementById('admin-notes-form');
    if (notesForm) {
      notesForm.onsubmit = async (e) => {
        e.preventDefault();
        const orgId = notesForm.dataset.orgId;
        const btn = notesForm.querySelector('button[type="submit"]');
        setButtonLoading(btn, true, 'Saving...');

        const result = await apiRequest(`/api/superadmin/organizations/${orgId}/notes`, {
          method: 'PATCH',
          body: { adminNotes: notesForm.adminNotes.value },
        });

        setButtonLoading(btn, false);
        if (!result.ok) {
          toast('error', 'Could not save notes', result.message);
          return;
        }
        toast('success', result.message);
      };
    }
  }

  bindEvents();
});
