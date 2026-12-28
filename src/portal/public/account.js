/**
 * Account Security & Session management page interactions.
 */
document.addEventListener('DOMContentLoaded', () => {
  const {
    apiRequest,
    toast,
    confirmModal,
    setButtonLoading,
    withButtonBusy,
    clearFieldErrors,
    showFieldError,
    showFieldErrors,
  } = window.AuthPortal;

  // Revoke single session
  document.querySelectorAll('[data-revoke-session]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sessionId = btn.dataset.revokeSession;
      const isCurrent = btn.dataset.isCurrent === 'true';

      const confirmed = await confirmModal({
        title: isCurrent ? 'Sign out of this device?' : 'Revoke this session?',
        text: isCurrent
          ? 'You will be redirected to the login page.'
          : 'This browser will be signed out immediately and will need to sign in again.',
        confirmButtonText: isCurrent ? 'Sign out' : 'Revoke access',
        danger: true,
      });

      if (!confirmed) return;

      await withButtonBusy(btn, isCurrent ? 'Signing out...' : 'Revoking...', async () => {
        const result = await apiRequest(`/api/account/sessions/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
        });
        if (!result.ok) {
          toast('error', 'Action failed', result.message);
          return;
        }
        if (result.raw?.redirectTo) {
          window.location.href = result.raw.redirectTo;
          return;
        }
        const row = document.querySelector(`[data-session-row="${sessionId}"]`);
        if (row) row.remove();
        toast('success', result.message);
        if (document.querySelectorAll('[data-session-row]').length <= 1) {
          const revokeOthersBtn = document.getElementById('revoke-others-btn');
          if (revokeOthersBtn) revokeOthersBtn.classList.add('hidden');
        }
      });
    });
  });

  // Revoke all other sessions
  const revokeOthersBtn = document.getElementById('revoke-others-btn');
  if (revokeOthersBtn) {
    revokeOthersBtn.addEventListener('click', async () => {
      const confirmed = await confirmModal({
        title: 'Sign out all other devices?',
        text: 'Only your current browser session will remain signed in.',
        confirmButtonText: 'Sign out others',
        danger: true,
      });
      if (!confirmed) return;

      await withButtonBusy(revokeOthersBtn, 'Signing out...', async () => {
        const result = await apiRequest('/api/account/sessions/revoke-others', { method: 'POST' });
        if (!result.ok) {
          toast('error', 'Action failed', result.message);
          return;
        }
        document.querySelectorAll('[data-revoke-session][data-is-current="false"]').forEach((btn) => {
          const row = btn.closest('[data-session-row]');
          if (row) row.remove();
        });
        revokeOthersBtn.classList.add('hidden');
        toast('success', result.message);
      });
    });
  }

  // Change password form
  const form = document.getElementById('change-password-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(form);

      const payload = {
        currentPassword: form.currentPassword.value,
        newPassword: form.newPassword.value,
        confirmPassword: form.confirmPassword.value,
      };

      if (payload.newPassword !== payload.confirmPassword) {
        showFieldError(form, 'confirmPassword', 'New passwords do not match.');
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      setButtonLoading(submitBtn, true, 'Updating...');
      const result = await apiRequest('/api/account/change-password', { body: payload });
      setButtonLoading(submitBtn, false);

      if (!result.ok) {
        if (!showFieldErrors(form, result.fieldErrors)) {
          showFieldError(form, 'currentPassword', result.message);
        }
        return;
      }

      form.reset();
      const meter = document.getElementById('new-password-strength');
      if (meter) meter.classList.add('hidden');
      document.querySelectorAll('[data-revoke-session][data-is-current="false"]').forEach((btn) => {
        const row = btn.closest('[data-session-row]');
        if (row) row.remove();
      });
      if (revokeOthersBtn) revokeOthersBtn.classList.add('hidden');
      toast('success', 'Password updated', result.message);
    });
  }
});
