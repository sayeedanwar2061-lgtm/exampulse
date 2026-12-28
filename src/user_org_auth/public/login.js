/**
 * Login page interactions: Individual / Organization switcher, login API, demo login.
 */
document.addEventListener('DOMContentLoaded', () => {
  const { apiRequest, toast, setButtonLoading, clearFieldErrors, showFieldErrors, initSwitcher } =
    window.AuthPortal;

  const form = document.getElementById('login-form');
  if (!form) return;

  const accountTypeInput = document.getElementById('login-account-type');
  const subtitle = document.getElementById('login-subtitle');
  const emailLabel = document.getElementById('login-email-label');
  const emailInput = document.getElementById('login-email');
  const googleBtn = document.querySelector('#login-google-section [data-google-trigger]');
  const googleBtnText = googleBtn?.querySelector('[data-google-label]');
  const forgotLink = document.getElementById('forgot-password-link');
  const submitBtn = document.getElementById('login-submit-btn');
  const submitLabel = submitBtn?.querySelector('[data-btn-label]');
  const alertBox = document.getElementById('login-form-alert');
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

  const applyAccountType = (type) => {
    const isOrg = type === 'organization';
    accountTypeInput.value = type;

    if (subtitle) {
      subtitle.textContent = isOrg
        ? 'Sign in with your official organization email.'
        : 'Sign in to your individual account to continue.';
    }
    if (emailLabel) {
      emailLabel.textContent = isOrg ? 'Official email address' : 'Email address';
    }
    if (emailInput) {
      emailInput.placeholder = isOrg ? 'admin@organization.edu' : 'you@example.com';
    }
    if (googleBtn) {
      googleBtn.dataset.googleAccountType = type;
      googleBtn.dataset.googleHref = `/auth/google?intent=login&type=${encodeURIComponent(type)}`;
    }
    if (googleBtnText) {
      googleBtnText.textContent = isOrg
        ? 'Continue with Google (Organization)'
        : 'Continue with Google';
    }
    if (forgotLink) forgotLink.href = `/forgot-password?type=${type}`;
    if (submitLabel && !submitBtn.disabled) {
      submitLabel.textContent = isOrg ? 'Sign in to organization' : 'Sign in';
    }
    showAlert('');
    clearFieldErrors(form);
  };

  const setTab = initSwitcher('[data-account-switcher]', applyAccountType);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    showAlert('');

    const payload = {
      accountType: accountTypeInput.value,
      email: form.email.value.trim(),
      password: form.password.value,
      rememberMe: Boolean(form.rememberMe?.checked),
      nextUrl: form.dataset.nextUrl || '/dashboard',
    };

    if (!payload.email || !payload.password) {
      showFieldErrors(form, {
        ...(!payload.email ? { email: 'Please enter your email address.' } : {}),
        ...(!payload.password ? { password: 'Please enter your password.' } : {}),
      });
      return;
    }

    setButtonLoading(submitBtn, true, 'Signing in...');
    const result = await apiRequest('/api/auth/login', { body: payload });

    if (!result.ok) {
      setButtonLoading(submitBtn, false);
      if (!showFieldErrors(form, result.fieldErrors)) {
        showAlert(result.message);
      }
      if (result.code === 'WRONG_ACCOUNT_TYPE' && result.details?.correctAccountType && setTab) {
        setTab(result.details.correctAccountType);
        showAlert(`Switched to ${result.details.correctAccountType === 'organization' ? 'Organization' : 'Individual'} login. Click sign in again.`);
      }
      return;
    }

    setButtonLoading(submitBtn, true, 'Redirecting...');
    window.location.href = result.raw?.redirectTo || '/dashboard';
  });

  // Development-only demo login triggers
  document.querySelectorAll('[data-demo-login]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const accountType = btn.dataset.demoLogin;
      const originalHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="inline-flex items-center justify-center gap-1.5"><span class="inline-block animate-spin size-3.5 border-2 border-current border-t-transparent rounded-full"></span><span>Signing in...</span></span>';
      const result = await apiRequest('/api/auth/demo-login', {
        body: { accountType },
      });

      if (!result.ok) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
        toast('error', 'Demo login failed', result.message);
        return;
      }

      window.location.href = result.raw?.redirectTo || '/dashboard';
    });
  });
});
