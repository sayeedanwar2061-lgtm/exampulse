/**
 * Individual User Registration (3-step Email OTP flow).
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
  } = window.AuthPortal;

  const step1 = document.getElementById('user-step-1');
  const step2 = document.getElementById('user-step-2');
  const step3 = document.getElementById('user-step-3');
  const emailForm = document.getElementById('user-email-form');
  const completeForm = document.getElementById('user-complete-form');
  const verifiedEmailEl = document.getElementById('user-verified-email');

  if (!emailForm || !completeForm) return;

  let currentEmail = '';

  const showStep = (num) => {
    step1.classList.toggle('hidden', num !== 1);
    step2.classList.toggle('hidden', num !== 2);
    step3.classList.toggle('hidden', num !== 3);
    setStepper('user-reg-stepper', num);
  };

  const otpWidget = window.AuthOtp.createOtpWidget('user-otp-widget', {
    async onVerify(code) {
      const result = await apiRequest('/api/auth/register/user/verify-otp', {
        body: { email: currentEmail, otp: code },
      });
      if (!result.ok) {
        return { ok: false, error: result.message };
      }
      if (verifiedEmailEl) verifiedEmailEl.textContent = result.data?.email || currentEmail;
      toast('success', 'Email verified!');
      showStep(3);
      setTimeout(() => completeForm.fullName?.focus(), 100);
      return { ok: true };
    },
    async onResend() {
      const result = await apiRequest('/api/auth/register/user/send-otp', {
        body: { email: currentEmail },
      });
      if (!result.ok) {
        toast('error', 'Could not resend code', result.message);
        return { ok: false };
      }
      toast('success', 'New code sent', result.message);
      return {
        ok: true,
        expiresInSeconds: result.data?.expiresInSeconds,
        resendCooldownSeconds: result.data?.resendCooldownSeconds,
        devOtp: result.data?.devOtp,
      };
    },
    onChangeEmail() {
      showStep(1);
      emailForm.email?.focus();
    },
  });

  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(emailForm);

    const email = emailForm.email.value.trim();
    if (!email) {
      showFieldError(emailForm, 'email', 'Please enter your email address.');
      return;
    }

    const submitBtn = emailForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Sending code...');
    const result = await apiRequest('/api/auth/register/user/send-otp', { body: { email } });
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
    toast('success', 'Verification code sent');
  });

  completeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(completeForm);

    const payload = {
      fullName: completeForm.fullName.value.trim(),
      phone: completeForm.phone.value.trim(),
      password: completeForm.password.value,
      confirmPassword: completeForm.confirmPassword.value,
      acceptTerms: Boolean(completeForm.acceptTerms.checked),
    };

    if (payload.password !== payload.confirmPassword) {
      showFieldError(completeForm, 'confirmPassword', 'Passwords do not match.');
      return;
    }

    const submitBtn = completeForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Creating account...');
    const result = await apiRequest('/api/auth/register/user/complete', { body: payload });

    if (!result.ok) {
      setButtonLoading(submitBtn, false);
      if (!showFieldErrors(completeForm, result.fieldErrors)) {
        toast('error', 'Registration failed', result.message);
        if (result.code === 'TOKEN_EXPIRED' || result.code === 'TOKEN_MISSING') {
          showStep(1);
        }
      }
      return;
    }

    setButtonLoading(submitBtn, true, 'Redirecting...');
    window.location.href = result.raw?.redirectTo || '/dashboard?welcome=1';
  });
});
