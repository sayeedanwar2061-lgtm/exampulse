/**
 * Google Signup Step 2: collect user details and require password creation.
 */
document.addEventListener('DOMContentLoaded', () => {
  const {
    apiRequest,
    toast,
    setButtonLoading,
    clearFieldErrors,
    showFieldError,
    showFieldErrors,
  } = window.AuthPortal;

  const form = document.getElementById('complete-google-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);

    const payload = {
      fullName: form.fullName.value.trim(),
      phone: form.phone.value.trim(),
      password: form.password.value,
      confirmPassword: form.confirmPassword.value,
      acceptTerms: Boolean(form.acceptTerms.checked),
    };

    if (payload.password !== payload.confirmPassword) {
      showFieldError(form, 'confirmPassword', 'Passwords do not match.');
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Finishing setup...');
    const result = await apiRequest('/api/auth/google/complete', { body: payload });

    if (!result.ok) {
      setButtonLoading(submitBtn, false);
      if (!showFieldErrors(form, result.fieldErrors)) {
        toast('error', 'Setup failed', result.message);
        if (result.code === 'TOKEN_EXPIRED' || result.code === 'TOKEN_MISSING') {
          window.location.href = '/register/user';
        }
      }
      return;
    }

    setButtonLoading(submitBtn, true, 'Redirecting...');
    window.location.href = result.raw?.redirectTo || '/dashboard?welcome=google';
  });
});
