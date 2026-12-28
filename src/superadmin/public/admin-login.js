/**
 * Super Admin sign-in handler (isolated from regular user/org login).
 */
document.addEventListener('DOMContentLoaded', () => {
  const { apiRequest, toast, setButtonLoading, clearFieldErrors, showFieldErrors } = window.AuthPortal;
  const form = document.getElementById('admin-login-form');
  if (!form) return;

  const alertBox = document.getElementById('admin-login-alert');
  const alertText = alertBox?.querySelector('[data-alert-text]');

  const showAlert = (msg) => {
    if (!alertBox || !alertText) return;
    if (!msg) {
      alertBox.classList.add('hidden');
      alertText.textContent = '';
      return;
    }
    alertText.textContent = msg;
    alertBox.classList.remove('hidden');
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    showAlert('');

    const submitBtn = form.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, 'Signing in...');

    const result = await apiRequest('/api/superadmin/auth/login', {
      body: {
        email: form.email.value.trim(),
        password: form.password.value,
      },
    });

    if (!result.ok) {
      setButtonLoading(submitBtn, false);
      if (!showFieldErrors(form, result.fieldErrors)) {
        showAlert(result.message);
      }
      return;
    }

    setButtonLoading(submitBtn, true, 'Redirecting...');
    window.location.href = result.raw?.redirectTo || '/superadmin';
  });
});
