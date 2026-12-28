/**
 * Super Admin Google Onboarding completion (name + password).
 */
document.addEventListener('DOMContentLoaded', () => {
  const { apiRequest, toast, setButtonLoading, clearFieldErrors, showFieldError, showFieldErrors } = window.AuthPortal;
  const form = document.getElementById('admin-google-complete-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    const payload = {
      name: form.name.value.trim(),
      password: form.password.value,
      confirmPassword: form.confirmPassword.value,
    };
    if (payload.password !== payload.confirmPassword) {
      showFieldError(form, 'confirmPassword', 'Passwords do not match.');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Activating...');
    const res = await apiRequest('/api/superadmin/auth/google/complete', { body: payload });

    if (!res.ok) {
      setButtonLoading(btn, false);
      if (!showFieldErrors(form, res.fieldErrors)) toast('error', 'Setup failed', res.message);
      return;
    }
    setButtonLoading(btn, true, 'Redirecting...');
    window.location.href = res.raw?.redirectTo || '/superadmin';
  });
});
