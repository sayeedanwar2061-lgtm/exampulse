/**
 * Owner-only Team Access management (zero-reload & button spinners).
 */
document.addEventListener('DOMContentLoaded', () => {
  const {
    apiRequest,
    toast,
    confirmModal,
    setButtonLoading,
    withButtonBusy,
    softRefresh,
    clearFieldErrors,
    showFieldError,
    showFieldErrors,
  } = window.AuthPortal;

  function bindEvents() {
    const inviteForm = document.getElementById('invite-admin-form');
    if (inviteForm) {
      inviteForm.onsubmit = async (e) => {
        e.preventDefault();
        clearFieldErrors(inviteForm);
        const email = inviteForm.email.value.trim();
        const name = inviteForm.name.value.trim();
        if (!email) {
          showFieldError(inviteForm, 'email', 'Enter an email address.');
          return;
        }
        const btn = inviteForm.querySelector('button[type="submit"]');
        setButtonLoading(btn, true, 'Granting...');
        const res = await apiRequest('/api/superadmin/admins', {
          method: 'POST',
          body: { email, name },
        });
        setButtonLoading(btn, false);
        if (!res.ok) {
          if (!showFieldErrors(inviteForm, res.fieldErrors)) showFieldError(inviteForm, 'email', res.message);
          return;
        }
        inviteForm.reset();
        toast('success', 'Access granted', res.message);
        await softRefresh(bindEvents);
      };
    }

    document.querySelectorAll('[data-admin-toggle]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.adminToggle;
        const active = btn.dataset.nextActive === 'true';
        const email = btn.dataset.adminEmail;
        const ok = await confirmModal({
          title: active ? `Enable access for ${email}?` : `Disable access for ${email}?`,
          text: active
            ? 'They will be able to sign in again.'
            : 'All their active admin sessions will be revoked immediately.',
          confirmButtonText: active ? 'Enable' : 'Disable',
          danger: !active,
        });
        if (!ok) return;

        await withButtonBusy(btn, active ? 'Enabling...' : 'Disabling...', async () => {
          const res = await apiRequest(`/api/superadmin/admins/${encodeURIComponent(id)}/status`, {
            method: 'PATCH',
            body: { active },
          });
          if (!res.ok) {
            toast('error', 'Failed', res.message);
            return;
          }
          toast('success', res.message);
          await softRefresh(bindEvents);
        });
      };
    });

    document.querySelectorAll('[data-admin-remove]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.adminRemove;
        const email = btn.dataset.adminEmail;
        const ok = await confirmModal({
          title: `Remove ${email}?`,
          text: 'They will immediately lose Super Admin access and be removed from the allowlist.',
          confirmButtonText: 'Remove access',
          danger: true,
        });
        if (!ok) return;

        await withButtonBusy(btn, 'Removing...', async () => {
          const res = await apiRequest(`/api/superadmin/admins/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            toast('error', 'Failed', res.message);
            return;
          }
          toast('success', res.message);
          await softRefresh(bindEvents);
        });
      };
    });
  }

  bindEvents();
});
