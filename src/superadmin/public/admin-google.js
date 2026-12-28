/**
 * Super Admin Google OAuth button & dev simulator handler.
 */
document.addEventListener('DOMContentLoaded', () => {
  const { config, apiRequest, toast, alertModal, setButtonLoading } = window.AuthPortal;
  const triggers = document.querySelectorAll('[data-admin-google-trigger]');
  if (!triggers.length) return;

  const modal = document.getElementById('admin-dev-google-modal');
  const form = document.getElementById('admin-dev-google-form');

  const closeModal = () => {
    if (modal) modal.classList.add('hidden');
  };

  if (modal) {
    modal.querySelectorAll('[data-admin-mock-close]').forEach((btn) => {
      btn.addEventListener('click', closeModal);
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target.hasAttribute('data-admin-mock-backdrop')) closeModal();
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      setButtonLoading(btn, true, 'Checking access...');

      const result = await apiRequest('/api/superadmin/auth/google/dev-mock', {
        body: {
          fullName: form.fullName.value.trim(),
          email: form.email.value.trim(),
        },
      });
      setButtonLoading(btn, false);

      if (!result.ok) {
        toast('error', 'Access denied', result.message);
        return;
      }

      closeModal();
      window.location.href = result.raw?.redirectTo || '/superadmin';
    });
  }

  triggers.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (config.devGoogleMock && modal) {
        modal.classList.remove('hidden');
        document.getElementById('admin-mock-email')?.focus();
        return;
      }
      if (!config.googleConfigured) {
        alertModal({
          icon: 'info',
          title: 'Google OAuth not configured',
          text: 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env to enable real Gmail Sign-In.',
        });
        return;
      }
      btn.disabled = true;
      window.location.href = btn.dataset.adminGoogleHref || '/superadmin/auth/google?intent=login';
    });
  });
});
