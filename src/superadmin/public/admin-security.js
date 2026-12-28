/**
 * Super Admin Security: Change password after OTP verification + zero-reload session revocation.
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

  const s1 = document.getElementById('chpw-step-1');
  const s2 = document.getElementById('chpw-step-2');
  const s3 = document.getElementById('chpw-step-3');
  const sendBtn = document.getElementById('chpw-send-otp-btn');
  const form = document.getElementById('admin-chpw-form');
  const revokeOthersBtn = document.getElementById('admin-revoke-others-btn');

  const showStep = (n) => {
    s1?.classList.toggle('hidden', n !== 1);
    s2?.classList.toggle('hidden', n !== 2);
    s3?.classList.toggle('hidden', n !== 3);
  };

  function pruneOtherSessionRows() {
    document.querySelectorAll('[data-revoke-admin-session][data-is-current="false"]').forEach((btn) => {
      btn.closest('[data-admin-session-row]')?.remove();
    });
    if (revokeOthersBtn) revokeOthersBtn.classList.add('hidden');
  }

  if (sendBtn && form) {
    const otpWidget = window.AuthOtp.createOtpWidget('admin-chpw-otp-widget', {
      async onVerify(code) {
        const res = await apiRequest('/api/superadmin/security/change-password/verify-otp', {
          body: { otp: code },
        });
        if (!res.ok) return { ok: false, error: res.message };
        toast('success', 'OTP verified');
        showStep(3);
        return { ok: true };
      },
      async onResend() {
        const res = await apiRequest('/api/superadmin/security/change-password/send-otp', { body: {} });
        if (!res.ok) {
          toast('error', 'Resend failed', res.message);
          return { ok: false };
        }
        return { ok: true, ...res.data };
      },
      onChangeEmail() {
        showStep(1);
      },
    });

    sendBtn.addEventListener('click', async () => {
      setButtonLoading(sendBtn, true, 'Sending OTP...');
      const res = await apiRequest('/api/superadmin/security/change-password/send-otp', { body: {} });
      setButtonLoading(sendBtn, false);
      if (!res.ok) {
        toast('error', 'Could not send OTP', res.message);
        return;
      }
      showStep(2);
      otpWidget.open({
        maskedEmail: res.data?.maskedEmail || 'your email',
        expiresInSeconds: res.data?.expiresInSeconds,
        resendCooldownSeconds: res.data?.resendCooldownSeconds,
        devOtp: res.data?.devOtp,
      });
      toast('success', 'Verification code sent');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(form);
      const payload = {
        password: form.password.value,
        confirmPassword: form.confirmPassword.value,
      };
      if (payload.password !== payload.confirmPassword) {
        showFieldError(form, 'confirmPassword', 'Passwords do not match.');
        return;
      }
      const btn = form.querySelector('button[type="submit"]');
      setButtonLoading(btn, true, 'Saving...');
      const res = await apiRequest('/api/superadmin/security/change-password/complete', { body: payload });
      setButtonLoading(btn, false);
      if (!res.ok) {
        if (!showFieldErrors(form, res.fieldErrors)) toast('error', 'Update failed', res.message);
        return;
      }
      form.reset();
      showStep(1);
      pruneOtherSessionRows();
      toast('success', 'Password updated', res.message);
    });
  }

  // Revoke single admin session
  document.querySelectorAll('[data-revoke-admin-session]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.revokeAdminSession;
      const isCurrent = btn.dataset.isCurrent === 'true';
      const ok = await confirmModal({
        title: isCurrent ? 'Sign out of this device?' : 'Revoke this admin session?',
        text: isCurrent ? 'You will be redirected to Super Admin login.' : 'This session will be ended immediately.',
        confirmButtonText: isCurrent ? 'Sign out' : 'Revoke',
        danger: true,
      });
      if (!ok) return;

      await withButtonBusy(btn, isCurrent ? 'Signing out...' : 'Revoking...', async () => {
        const res = await apiRequest(`/api/superadmin/security/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok) {
          toast('error', 'Failed', res.message);
          return;
        }
        if (res.raw?.redirectTo) {
          window.location.href = res.raw.redirectTo;
          return;
        }
        document.querySelector(`[data-admin-session-row="${id}"]`)?.remove();
        if (document.querySelectorAll('[data-admin-session-row]').length <= 1 && revokeOthersBtn) {
          revokeOthersBtn.classList.add('hidden');
        }
        toast('success', res.message);
      });
    });
  });

  // Revoke all other sessions
  if (revokeOthersBtn) {
    revokeOthersBtn.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Sign out all other admin devices?',
        text: 'Only your current session will stay signed in.',
        confirmButtonText: 'Sign out others',
        danger: true,
      });
      if (!ok) return;
      await withButtonBusy(revokeOthersBtn, 'Signing out...', async () => {
        const res = await apiRequest('/api/superadmin/security/sessions/revoke-others', { method: 'POST' });
        if (!res.ok) {
          toast('error', 'Failed', res.message);
          return;
        }
        pruneOtherSessionRows();
        toast('success', res.message);
      });
    });
  }
});
