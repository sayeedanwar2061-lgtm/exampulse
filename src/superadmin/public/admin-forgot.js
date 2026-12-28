/**
 * Super Admin Forgot Password (Email -> OTP -> New Password).
 */
document.addEventListener('DOMContentLoaded', () => {
  const { apiRequest, toast, setButtonLoading, clearFieldErrors, showFieldError, showFieldErrors, setStepper } = window.AuthPortal;

  const s1 = document.getElementById('admin-forgot-step-1');
  const s2 = document.getElementById('admin-forgot-step-2');
  const s3 = document.getElementById('admin-forgot-step-3');
  const emailForm = document.getElementById('admin-forgot-email-form');
  const resetForm = document.getElementById('admin-forgot-reset-form');
  if (!emailForm || !resetForm) return;

  let currentEmail = '';
  const showStep = (n) => {
    s1.classList.toggle('hidden', n !== 1);
    s2.classList.toggle('hidden', n !== 2);
    s3.classList.toggle('hidden', n !== 3);
    setStepper('admin-forgot-stepper', n);
  };

  const otpWidget = window.AuthOtp.createOtpWidget('admin-forgot-otp-widget', {
    async onVerify(code) {
      const res = await apiRequest('/api/superadmin/auth/forgot-password/verify-otp', {
        body: { email: currentEmail, otp: code },
      });
      if (!res.ok) return { ok: false, error: res.message };
      toast('success', 'Code verified');
      showStep(3);
      return { ok: true };
    },
    async onResend() {
      const res = await apiRequest('/api/superadmin/auth/forgot-password/send-otp', {
        body: { email: currentEmail },
      });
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

  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(emailForm);
    const btn = emailForm.querySelector('button[type="submit"]');
    const email = emailForm.email.value.trim();

    setButtonLoading(btn, true, 'Sending...');
    const res = await apiRequest('/api/superadmin/auth/forgot-password/send-otp', { body: { email } });
    setButtonLoading(btn, false);

    if (!res.ok) {
      if (!showFieldErrors(emailForm, res.fieldErrors)) showFieldError(emailForm, 'email', res.message);
      return;
    }

    currentEmail = res.data?.email || email;
    showStep(2);
    otpWidget.open({
      maskedEmail: res.data?.maskedEmail || currentEmail,
      expiresInSeconds: res.data?.expiresInSeconds,
      resendCooldownSeconds: res.data?.resendCooldownSeconds,
      devOtp: res.data?.devOtp,
    });
  });

  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(resetForm);
    const payload = {
      password: resetForm.password.value,
      confirmPassword: resetForm.confirmPassword.value,
    };
    if (payload.password !== payload.confirmPassword) {
      showFieldError(resetForm, 'confirmPassword', 'Passwords do not match.');
      return;
    }
    const btn = resetForm.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Updating...');
    const res = await apiRequest('/api/superadmin/auth/forgot-password/reset', { body: payload });

    if (!res.ok) {
      setButtonLoading(btn, false);
      if (!showFieldErrors(resetForm, res.fieldErrors)) toast('error', 'Reset failed', res.message);
      return;
    }

    setButtonLoading(btn, true, 'Redirecting...');
    window.location.href = res.raw?.redirectTo || '/superadmin/login?reset=success';
  });
});
