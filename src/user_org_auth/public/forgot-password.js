/**
 * Forgot Password flow (supports both Individual User and Organization accounts).
 */
document.addEventListener('DOMContentLoaded', () => {
  const {
    apiRequest,
    toast,
    setButtonLoading,
    clearFieldErrors,
    showFieldError,
    showFieldErrors,
    setStepper,
    initSwitcher,
  } = window.AuthPortal;

  const step1 = document.getElementById('forgot-step-1');
  const step2 = document.getElementById('forgot-step-2');
  const step3 = document.getElementById('forgot-step-3');
  const emailForm = document.getElementById('forgot-email-form');
  const resetForm = document.getElementById('forgot-reset-form');
  const accountTypeInput = document.getElementById('forgot-account-type');
  const emailLabel = document.getElementById('forgot-email-label');
  const emailInput = document.getElementById('forgot-email');
  const verifiedEmailEl = document.getElementById('forgot-verified-email');
  const matchedBadge = document.getElementById('forgot-matched-badge');

  if (!emailForm || !resetForm) return;

  let currentEmail = '';

  initSwitcher('[data-forgot-switcher]', (type) => {
    const isOrg = type === 'organization';
    accountTypeInput.value = type;
    if (emailLabel) emailLabel.textContent = isOrg ? 'Registered official email' : 'Registered email address';
    if (emailInput) emailInput.placeholder = isOrg ? 'admin@organization.edu' : 'you@example.com';
    clearFieldErrors(emailForm);
  });

  const showStep = (num) => {
    step1.classList.toggle('hidden', num !== 1);
    step2.classList.toggle('hidden', num !== 2);
    step3.classList.toggle('hidden', num !== 3);
    setStepper('forgot-stepper', num);
  };

  const otpWidget = window.AuthOtp.createOtpWidget('forgot-otp-widget', {
    async onVerify(code) {
      const result = await apiRequest('/api/auth/forgot-password/verify-otp', {
        body: { email: currentEmail, otp: code },
      });
      if (!result.ok) {
        return { ok: false, error: result.message };
      }

      if (verifiedEmailEl) verifiedEmailEl.textContent = result.data?.email || currentEmail;
      if (matchedBadge) {
        matchedBadge.textContent =
          result.data?.accountType === 'organization' ? 'Organization' : 'Individual';
      }
      toast('success', 'Code verified');
      showStep(3);
      setTimeout(() => resetForm.password?.focus(), 100);
      return { ok: true };
    },
    async onResend() {
      const result = await apiRequest('/api/auth/forgot-password/send-otp', {
        body: { email: currentEmail, accountType: accountTypeInput.value },
      });
      if (!result.ok) {
        toast('error', 'Could not resend code', result.message);
        return { ok: false };
      }
      toast('info', 'Reset code requested', result.message);
      return {
        ok: true,
        expiresInSeconds: result.data?.expiresInSeconds,
        resendCooldownSeconds: result.data?.resendCooldownSeconds,
        devOtp: result.data?.devOtp,
      };
    },
    onChangeEmail() {
      showStep(1);
      emailInput?.focus();
    },
  });

  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(emailForm);

    const email = emailInput.value.trim();
    if (!email) {
      showFieldError(emailForm, 'email', 'Please enter your registered email.');
      return;
    }

    const submitBtn = emailForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Sending code...');
    const result = await apiRequest('/api/auth/forgot-password/send-otp', {
      body: { email, accountType: accountTypeInput.value },
    });
    setButtonLoading(submitBtn, false);

    if (!result.ok) {
      if (!showFieldErrors(emailForm, result.fieldErrors)) {
        showFieldError(emailForm, 'email', result.message);
      }
      return;
    }

    currentEmail = result.data?.email || email;
    showStep(2);
    otpWidget.open({
      maskedEmail: result.data?.maskedEmail || currentEmail,
      expiresInSeconds: result.data?.expiresInSeconds,
      resendCooldownSeconds: result.data?.resendCooldownSeconds,
      devOtp: result.data?.devOtp,
    });
    toast('info', 'Check your email', result.message);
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

    const submitBtn = resetForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Updating password...');
    const result = await apiRequest('/api/auth/forgot-password/reset', { body: payload });
    setButtonLoading(submitBtn, false);

    if (!result.ok) {
      if (!showFieldErrors(resetForm, result.fieldErrors)) {
        toast('error', 'Reset failed', result.message);
        if (result.code === 'TOKEN_EXPIRED' || result.code === 'TOKEN_MISSING') {
          showStep(1);
        }
      }
      return;
    }

    setButtonLoading(submitBtn, true, 'Redirecting...');
    window.location.href = result.raw?.redirectTo || '/login?reset=success';
  });
});
