/**
 * Super Admin Email OTP Registration (allowlisted emails only).
 */
document.addEventListener('DOMContentLoaded', () => {
  const { apiRequest, toast, setButtonLoading, clearFieldErrors, showFieldError, showFieldErrors, setStepper } = window.AuthPortal;

  const s1 = document.getElementById('admin-reg-step-1');
  const s2 = document.getElementById('admin-reg-step-2');
  const s3 = document.getElementById('admin-reg-step-3');
  const emailForm = document.getElementById('admin-reg-email-form');
  const completeForm = document.getElementById('admin-reg-complete-form');
  if (!emailForm || !completeForm) return;

  let currentEmail = '';
  const showStep = (n) => {
    s1.classList.toggle('hidden', n !== 1);
    s2.classList.toggle('hidden', n !== 2);
    s3.classList.toggle('hidden', n !== 3);
    setStepper('admin-reg-stepper', n);
  };

  const otpWidget = window.AuthOtp.createOtpWidget('admin-reg-otp-widget', {
    async onVerify(code) {
      const res = await apiRequest('/api/superadmin/auth/register/verify-otp', {
        body: { email: currentEmail, otp: code },
      });
      if (!res.ok) return { ok: false, error: res.message };
      toast('success', 'Email verified');
      showStep(3);
      return { ok: true };
    },
    async onResend() {
      const res = await apiRequest('/api/superadmin/auth/register/send-otp', {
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

    setButtonLoading(btn, true, 'Checking...');
    const res = await apiRequest('/api/superadmin/auth/register/send-otp', { body: { email } });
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

  completeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(completeForm);
    const payload = {
      name: completeForm.name.value.trim(),
      password: completeForm.password.value,
      confirmPassword: completeForm.confirmPassword.value,
    };
    if (payload.password !== payload.confirmPassword) {
      showFieldError(completeForm, 'confirmPassword', 'Passwords do not match.');
      return;
    }
    const btn = completeForm.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Activating...');
    const res = await apiRequest('/api/superadmin/auth/register/complete', { body: payload });

    if (!res.ok) {
      setButtonLoading(btn, false);
      if (!showFieldErrors(completeForm, res.fieldErrors)) toast('error', 'Activation failed', res.message);
      return;
    }

    setButtonLoading(btn, true, 'Redirecting...');
    window.location.href = res.raw?.redirectTo || '/superadmin';
  });
});
