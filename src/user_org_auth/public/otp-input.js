/**
 * Reusable modern 6-digit OTP verification controller (Vanilla JS).
 */
(function () {
  'use strict';

  function formatMMSS(totalSeconds) {
    const safe = Math.max(0, totalSeconds);
    const mins = String(Math.floor(safe / 60)).padStart(2, '0');
    const secs = String(safe % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  function createOtpWidget(widgetId, handlers = {}) {
    const root = document.getElementById(widgetId);
    if (!root) return null;

    const length = Number.parseInt(root.dataset.otpLength || '6', 10);
    const inputs = Array.from(root.querySelectorAll('[data-otp-digit]'));
    const errorEl = root.querySelector('[data-otp-error]');
    const emailLabel = root.querySelector('[data-otp-email-label]');
    const expiryEl = root.querySelector('[data-otp-expiry]');
    const resendBtn = root.querySelector('[data-otp-resend]');
    const changeEmailBtn = root.querySelector('[data-otp-change-email]');
    const submitBtn = root.querySelector('[data-otp-submit]');
    const devBanner = root.querySelector('[data-dev-otp-banner]');
    const devCodeEl = root.querySelector('[data-dev-otp-code]');
    const devFillBtn = root.querySelector('[data-dev-otp-fill]');

    let expiryTimer = null;
    let cooldownTimer = null;
    let currentDevOtp = null;

    function getCode() {
      return inputs.map((i) => i.value.trim()).join('');
    }

    function setError(message) {
      if (!errorEl) return;
      if (!message) {
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
        inputs.forEach((i) => i.classList.remove('border-rose-400'));
        return;
      }
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
      inputs.forEach((i) => i.classList.add('border-rose-400'));

      const group = root.querySelector('[data-otp-inputs]');
      if (group) {
        group.classList.remove('animate-shake');
        void group.offsetWidth;
        group.classList.add('animate-shake');
      }
    }

    function fillCode(code) {
      const digits = String(code || '').replace(/\D/g, '').slice(0, length);
      inputs.forEach((input, idx) => {
        input.value = digits[idx] || '';
      });
      const focusIdx = Math.min(digits.length, length - 1);
      if (inputs[focusIdx]) inputs[focusIdx].focus();
    }

    function clearInputs() {
      inputs.forEach((i) => {
        i.value = '';
        i.classList.remove('border-rose-400');
      });
      setError('');
    }

    function stopTimers() {
      if (expiryTimer) clearInterval(expiryTimer);
      if (cooldownTimer) clearInterval(cooldownTimer);
      expiryTimer = null;
      cooldownTimer = null;
    }

    function startTimers({ expiresInSeconds = 600, resendCooldownSeconds = 60 } = {}) {
      stopTimers();

      let expiryRemaining = expiresInSeconds;
      if (expiryEl) expiryEl.textContent = formatMMSS(expiryRemaining);
      expiryTimer = setInterval(() => {
        expiryRemaining -= 1;
        if (expiryEl) expiryEl.textContent = formatMMSS(expiryRemaining);
        if (expiryRemaining <= 0) {
          clearInterval(expiryTimer);
          expiryTimer = null;
        }
      }, 1000);

      let cooldownRemaining = resendCooldownSeconds;
      const updateResendBtn = () => {
        if (!resendBtn) return;
        if (cooldownRemaining > 0) {
          resendBtn.disabled = true;
          resendBtn.innerHTML = `Resend in <span class="tabular-nums">${cooldownRemaining}</span>s`;
        } else {
          resendBtn.disabled = false;
          resendBtn.textContent = 'Resend code';
        }
      };

      updateResendBtn();
      cooldownTimer = setInterval(() => {
        cooldownRemaining -= 1;
        updateResendBtn();
        if (cooldownRemaining <= 0) {
          clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
      }, 1000);
    }

    function setDevOtp(otp) {
      currentDevOtp = otp || null;
      if (!devBanner || !devCodeEl) return;
      if (otp) {
        devCodeEl.textContent = otp;
        devBanner.classList.remove('hidden');
      } else {
        devBanner.classList.add('hidden');
      }
    }

    async function triggerVerify() {
      const code = getCode();
      if (code.length !== length) {
        setError(`Please enter all ${length} digits.`);
        const firstEmpty = inputs.find((i) => !i.value.trim());
        if (firstEmpty) firstEmpty.focus();
        return;
      }

      setError('');
      window.AuthPortal.setButtonLoading(submitBtn, true, 'Verifying...');
      const result = typeof handlers.onVerify === 'function' ? await handlers.onVerify(code) : null;
      window.AuthPortal.setButtonLoading(submitBtn, false);

      if (result && result.error) {
        setError(result.error);
      } else if (result && result.ok) {
        stopTimers();
      }
    }

    inputs.forEach((input, idx) => {
      input.addEventListener('input', () => {
        const cleaned = input.value.replace(/\D/g, '');
        if (cleaned.length > 1) {
          fillCode(cleaned);
          setError('');
          if (getCode().length === length) triggerVerify();
          return;
        }
        input.value = cleaned;
        setError('');
        if (cleaned && idx < inputs.length - 1) {
          inputs[idx + 1].focus();
        }
        if (getCode().length === length) {
          triggerVerify();
        }
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !input.value && idx > 0) {
          inputs[idx - 1].focus();
          inputs[idx - 1].value = '';
        } else if (e.key === 'ArrowLeft' && idx > 0) {
          e.preventDefault();
          inputs[idx - 1].focus();
        } else if (e.key === 'ArrowRight' && idx < inputs.length - 1) {
          e.preventDefault();
          inputs[idx + 1].focus();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          triggerVerify();
        }
      });

      input.addEventListener('paste', (e) => {
        const pasted = (e.clipboardData || window.clipboardData).getData('text');
        const digits = String(pasted || '').replace(/\D/g, '');
        if (!digits) return;
        e.preventDefault();
        fillCode(digits);
        setError('');
        if (digits.length >= length) {
          triggerVerify();
        }
      });

      input.addEventListener('focus', () => input.select());
    });

    if (devFillBtn) {
      devFillBtn.addEventListener('click', () => {
        if (!currentDevOtp) return;
        fillCode(currentDevOtp);
        setError('');
      });
    }

    if (submitBtn) {
      submitBtn.addEventListener('click', triggerVerify);
    }

    if (resendBtn) {
      resendBtn.addEventListener('click', async () => {
        if (resendBtn.disabled || typeof handlers.onResend !== 'function') return;
        resendBtn.disabled = true;
        resendBtn.textContent = 'Sending...';
        const data = await handlers.onResend();
        if (data && data.ok) {
          clearInputs();
          startTimers(data);
          setDevOtp(data.devOtp);
          if (inputs[0]) inputs[0].focus();
        } else {
          resendBtn.disabled = false;
          resendBtn.textContent = 'Resend code';
        }
      });
    }

    if (changeEmailBtn) {
      changeEmailBtn.addEventListener('click', () => {
        stopTimers();
        if (typeof handlers.onChangeEmail === 'function') handlers.onChangeEmail();
      });
    }

    return {
      open({ maskedEmail, expiresInSeconds, resendCooldownSeconds, devOtp }) {
        if (emailLabel) emailLabel.textContent = maskedEmail || 'your email';
        clearInputs();
        setDevOtp(devOtp);
        startTimers({ expiresInSeconds, resendCooldownSeconds });
        setTimeout(() => {
          if (inputs[0]) inputs[0].focus();
        }, 80);
      },
      setError,
      stopTimers,
      clearInputs,
    };
  }

  window.AuthOtp = { createOtpWidget };
})();
