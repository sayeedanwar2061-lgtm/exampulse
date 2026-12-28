/**
 * Organization Registration (3-step flow: Org Details -> Email OTP -> Password).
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

  const step1 = document.getElementById('org-step-1');
  const step2 = document.getElementById('org-step-2');
  const step3 = document.getElementById('org-step-3');
  const detailsForm = document.getElementById('org-details-form');
  const completeForm = document.getElementById('org-complete-form');
  const summaryName = document.getElementById('org-summary-name');
  const summaryEmail = document.getElementById('org-summary-email');

  if (!detailsForm || !completeForm) return;

  let orgDraft = {};

  const showStep = (num) => {
    step1.classList.toggle('hidden', num !== 1);
    step2.classList.toggle('hidden', num !== 2);
    step3.classList.toggle('hidden', num !== 3);
    setStepper('org-reg-stepper', num);
  };

  const otpWidget = window.AuthOtp.createOtpWidget('org-otp-widget', {
    async onVerify(code) {
      const result = await apiRequest('/api/auth/register/organization/verify-otp', {
        body: { officialEmail: orgDraft.officialEmail, otp: code },
      });
      if (!result.ok) {
        return { ok: false, error: result.message };
      }

      if (summaryName) summaryName.textContent = result.data?.organization?.name || orgDraft.organizationName;
      if (summaryEmail) summaryEmail.textContent = result.data?.email || orgDraft.officialEmail;
      toast('success', 'Official email verified!');
      showStep(3);
      setTimeout(() => completeForm.password?.focus(), 100);
      return { ok: true };
    },
    async onResend() {
      const result = await apiRequest('/api/auth/register/organization/send-otp', {
        body: orgDraft,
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
      detailsForm.officialEmail?.focus();
    },
  });

  detailsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(detailsForm);

    orgDraft = {
      organizationName: detailsForm.organizationName.value.trim(),
      officialEmail: detailsForm.officialEmail.value.trim(),
      organizationType: detailsForm.organizationType.value,
      contactPerson: detailsForm.contactPerson.value.trim(),
    };

    const submitBtn = detailsForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Sending code...');
    const result = await apiRequest('/api/auth/register/organization/send-otp', {
      body: orgDraft,
    });
    setButtonLoading(submitBtn, false);

    if (!result.ok) {
      if (!showFieldErrors(detailsForm, result.fieldErrors)) {
        showFieldError(detailsForm, 'officialEmail', result.message);
      }
      return;
    }

    orgDraft.officialEmail = result.data?.email || orgDraft.officialEmail;
    showStep(2);
    otpWidget.open({
      maskedEmail: result.data?.maskedEmail || orgDraft.officialEmail,
      expiresInSeconds: result.data?.expiresInSeconds,
      resendCooldownSeconds: result.data?.resendCooldownSeconds,
      devOtp: result.data?.devOtp,
    });
    toast('success', 'Verification code sent to official email');
  });

  completeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(completeForm);

    const payload = {
      password: completeForm.password.value,
      confirmPassword: completeForm.confirmPassword.value,
      acceptTerms: Boolean(completeForm.acceptTerms.checked),
    };

    if (payload.password !== payload.confirmPassword) {
      showFieldError(completeForm, 'confirmPassword', 'Passwords do not match.');
      return;
    }

    const submitBtn = completeForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Creating workspace...');
    const result = await apiRequest('/api/auth/register/organization/complete', {
      body: payload,
    });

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

    setButtonLoading(submitBtn, true, 'Opening workspace...');
    window.location.href = result.raw?.redirectTo || '/dashboard?welcome=1';
  });
});
