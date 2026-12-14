(function () {
  const SESSION_KEY = 'portfolio-local-admin-session';
  const ITERATIONS = 310000;
  const setupPanel = document.getElementById('adminSetup');
  const setupForm = document.getElementById('adminSetupForm');
  const loginPanel = document.getElementById('adminLogin');
  const loginForm = document.getElementById('adminLoginForm');
  const loginButton = document.getElementById('adminLoginButton');

  const centralLoginPanel = document.getElementById('centralAdminLogin');
  const centralLoginForm = document.getElementById('centralLoginForm');
  const centralLoginButton = document.getElementById('centralLoginButton');
  const forgotPanel = document.getElementById('adminForgotPassword');
  const forgotForm = document.getElementById('forgotPasswordForm');
  const sendOtpButton = document.getElementById('sendOtpButton');
  const verifyOtpPanel = document.getElementById('adminVerifyOtp');
  const verifyOtpForm = document.getElementById('verifyOtpForm');
  const verifyOtpButton = document.getElementById('verifyOtpButton');
  const resendOtpButton = document.getElementById('resendOtpButton');
  const resetPasswordPanel = document.getElementById('adminResetPassword');
  const resetPasswordForm = document.getElementById('resetPasswordForm');
  const resetPasswordButton = document.getElementById('resetPasswordButton');

  const dashboard = document.getElementById('adminDashboard');
  const status = document.getElementById('adminStatus');
  const adminCard = document.querySelector('.admin-card');
  let managerLoad;
  let recoveryEmail = '';
  let verifiedResetToken = '';
  let resendCooldownTimer = null;

  function isCentralized() {
    return Boolean(window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled());
  }

  function apiBase() {
    return window.PortfolioConfig ? window.PortfolioConfig.getApiBaseUrl() : '';
  }

  function friendlyNetworkError(error, fallback) {
    if (error instanceof TypeError) {
      return `Unable to reach the backend API (${apiBase()}). Ensure the server is running and CORS allows ${window.location.origin}.`;
    }
    return (error && error.message) || fallback;
  }

  function setStatus(message, isError) {
    status.textContent = message;
    status.classList.toggle('is-error', Boolean(isError));
  }

  function bytesToBase64(bytes) {
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }

  async function derivePassword(password, salt) {
    if (!window.crypto || !window.crypto.subtle || !window.crypto.getRandomValues) {
      throw new Error('Web Crypto is unavailable in this browser context. Open this site through localhost or a secure origin.');
    }
    const key = await window.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    return new Uint8Array(await window.crypto.subtle.deriveBits({
      name: 'PBKDF2',
      salt,
      iterations: ITERATIONS,
      hash: 'SHA-256'
    }, key, 256));
  }

  function equalBytes(left, right) {
    if (left.length !== right.length) return false;
    let difference = 0;
    for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
    return difference === 0;
  }

  function setBusy(form, busy, buttonText) {
    form.querySelectorAll('input, button').forEach((element) => { element.disabled = busy; });
    const button = form.querySelector('button[type="submit"]');
    if (button && button.dataset.label) {
      button.textContent = busy ? buttonText : button.dataset.label;
    }
  }

  function prepareForms() {
    setupForm.querySelector('button[type="submit"]').dataset.label = 'Set local passphrase';
    loginButton.dataset.label = 'Unlock dashboard';
    if (centralLoginButton) centralLoginButton.dataset.label = 'Sign in to dashboard';
    if (sendOtpButton) sendOtpButton.dataset.label = 'Send 6-digit OTP';
    if (verifyOtpButton) verifyOtpButton.dataset.label = 'Verify code';
    if (resetPasswordButton) resetPasswordButton.dataset.label = 'Save new password';
  }

  function hideAllAuthPanels() {
    setupPanel.hidden = true;
    loginPanel.hidden = true;
    if (centralLoginPanel) centralLoginPanel.hidden = true;
    if (forgotPanel) forgotPanel.hidden = true;
    if (verifyOtpPanel) verifyOtpPanel.hidden = true;
    if (resetPasswordPanel) resetPasswordPanel.hidden = true;
  }

  function applyCentralizedChrome() {
    const originPill = document.getElementById('adminOriginPill');
    const originLabel = document.getElementById('adminOriginLabel');
    const cardEyebrow = document.getElementById('adminCardEyebrow');
    const cardIntro = document.getElementById('adminCardIntro');
    const sessionBadge = document.querySelector('.header-session-badge');
    const localWarning = document.querySelector('.local-warning span');
    const dashboardEyebrow = document.querySelector('#adminDashboard .eyebrow');

    if (originPill) originPill.title = 'Centralized FastAPI backend & persistent storage';
    if (originLabel) originLabel.textContent = 'Centralized API · Synced';
    if (cardEyebrow) cardEyebrow.textContent = 'CENTRALIZED PORTFOLIO WORKSPACE';
    if (cardIntro) {
      cardIntro.textContent = 'Sign in with your single administrator account. Portfolio updates and uploaded images synchronize across every browser and device.';
    }
    if (sessionBadge) {
      sessionBadge.title = 'Authenticated centralized session';
      const label = sessionBadge.querySelector('span:last-child');
      if (label) label.textContent = 'Centralized session';
    }
    if (dashboardEyebrow) dashboardEyebrow.textContent = 'CENTRALIZED DASHBOARD';
    if (localWarning) {
      localWarning.textContent = 'Changes saved here are published to the centralized portfolio database and shared storage across all browsers and devices.';
    }
  }

  async function loadManager() {
    if (managerLoad) return managerLoad;
    window.PortfolioUI = Object.freeze({
      setProjects: function () {},
      openProjectDetails: function (projectId) {
        window.dispatchEvent(new CustomEvent('portfolio:open-project', { detail: projectId }));
      }
    });
    managerLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'portfolio-management.js?v=centralized-1';
      script.onload = () => {
        const sectionsScript = document.createElement('script');
        sectionsScript.src = 'portfolio-sections-admin.js?v=centralized-1';
        sectionsScript.onload = () => {
          const resumeScript = document.createElement('script');
          resumeScript.src = 'portfolio-resume-admin.js?v=centralized-1';
          resumeScript.onload = () => {
            const researchScript = document.createElement('script');
            researchScript.src = 'portfolio-research-admin.js?v=centralized-1';
            researchScript.onload = () => {
              const contentScript = document.createElement('script');
              contentScript.src = 'portfolio-content-admin.js?v=admin-sections-2';
              contentScript.onload = () => {
                const analyticsScript = document.createElement('script');
                analyticsScript.src = 'portfolio-analytics-admin.js?v=analytics-1';
                analyticsScript.onload = resolve;
                analyticsScript.onerror = () => reject(new Error('The Visitor Analytics module could not be loaded.'));
                document.body.append(analyticsScript);
              };
              contentScript.onerror = () => reject(new Error('The portfolio content management module could not be loaded.'));
              document.body.append(contentScript);
            };
            researchScript.onerror = () => reject(new Error('The Research & Publications module could not be loaded.'));
            document.body.append(researchScript);
          };
          resumeScript.onerror = () => reject(new Error('The Resume management module could not be loaded.'));
          document.body.append(resumeScript);
        };
        sectionsScript.onerror = () => reject(new Error('The dynamic sections module could not be loaded.'));
        document.body.append(sectionsScript);
      };
      script.onerror = () => reject(new Error('The local management module could not be loaded.'));
      document.body.append(script);
    });
    return managerLoad;
  }

  async function showDashboard(statusMessage) {
    hideAllAuthPanels();
    dashboard.hidden = false;
    adminCard.classList.add('is-dashboard');
    setStatus(statusMessage || (isCentralized() ? 'Authenticated centralized session active.' : 'Local session active in this tab.'), false);
    try {
      await loadManager();
    } catch (error) {
      dashboard.hidden = true;
      setStatus(error.message, true);
    }
  }

  async function verifyCentralizedSession() {
    const session = window.PortfolioAuthSession && window.PortfolioAuthSession.read();
    if (!session || !session.accessToken) return false;

    const tryMe = async (token) => fetch(`${apiBase()}/api/auth/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });

    let res = await tryMe(session.accessToken);
    if (res.status === 401) {
      const refreshed = await window.PortfolioAuthSession.refresh();
      if (!refreshed || !refreshed.accessToken) return false;
      res = await tryMe(refreshed.accessToken);
    }
    if (!res.ok) {
      window.PortfolioAuthSession.clear();
      return false;
    }
    return true;
  }

  function startResendCooldown(seconds) {
    if (!resendOtpButton) return;
    if (resendCooldownTimer) clearInterval(resendCooldownTimer);
    let remaining = seconds;
    resendOtpButton.disabled = true;
    resendOtpButton.textContent = `Resend in ${remaining}s`;
    resendCooldownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(resendCooldownTimer);
        resendCooldownTimer = null;
        resendOtpButton.disabled = false;
        resendOtpButton.textContent = 'Resend OTP';
        return;
      }
      resendOtpButton.textContent = `Resend in ${remaining}s`;
    }, 1000);
  }

  async function initialize() {
    if (isCentralized()) {
      applyCentralizedChrome();
      try {
        const authenticated = await verifyCentralizedSession();
        if (authenticated) {
          await showDashboard('Authenticated centralized session active.');
          return;
        }
        hideAllAuthPanels();
        if (centralLoginPanel) centralLoginPanel.hidden = false;
        setStatus('', false);
      } catch (error) {
        hideAllAuthPanels();
        if (centralLoginPanel) centralLoginPanel.hidden = false;
        setStatus(friendlyNetworkError(error, 'Could not reach the portfolio backend.'), true);
      }
      return;
    }

    try {
      await window.PortfolioStore.initialize(window.PortfolioSeedProjects || []);
      const credential = await window.PortfolioStore.getAdminCredential();
      if (sessionStorage.getItem(SESSION_KEY) === 'active' && credential) {
        await showDashboard('Local session active in this tab.');
        return;
      }
      sessionStorage.removeItem(SESSION_KEY);
      setupPanel.hidden = Boolean(credential);
      loginPanel.hidden = !credential;
      setStatus('', false);
    } catch (error) {
      setupPanel.hidden = true;
      loginPanel.hidden = true;
      setStatus(error.message || 'Local portfolio storage is unavailable.', true);
    }
  }

  // Centralized Auth & OTP Recovery handlers
  if (centralLoginForm) {
    centralLoginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!centralLoginForm.reportValidity()) return;
      const values = new FormData(centralLoginForm);
      const email = String(values.get('email') || '').trim();
      const password = String(values.get('password') || '');

      setBusy(centralLoginForm, true, 'Signing in...');
      setStatus('Verifying credentials…', false);
      try {
        const response = await fetch(`${apiBase()}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || 'Sign in failed. Check your email and password.');
        }
        window.PortfolioAuthSession.write(data);
        if (window.PortfolioStore && window.PortfolioStore.invalidateRemoteCache) {
          window.PortfolioStore.invalidateRemoteCache();
        }
        centralLoginForm.reset();
        await showDashboard(`Signed in as ${data.user ? data.user.email : email}.`);
      } catch (error) {
        setStatus(friendlyNetworkError(error, 'Sign in failed.'), true);
      } finally {
        setBusy(centralLoginForm, false, 'Signing in...');
      }
    });
  }

  const openForgotBtn = document.getElementById('openForgotPasswordButton');
  if (openForgotBtn) {
    openForgotBtn.addEventListener('click', () => {
      hideAllAuthPanels();
      if (forgotPanel) forgotPanel.hidden = false;
      setStatus('', false);
    });
  }

  document.querySelectorAll('[data-back-to-login]').forEach((button) => {
    button.addEventListener('click', () => {
      recoveryEmail = '';
      verifiedResetToken = '';
      hideAllAuthPanels();
      if (centralLoginPanel) centralLoginPanel.hidden = false;
      setStatus('', false);
    });
  });

  async function sendOtpRequest(email) {
    const response = await fetch(`${apiBase()}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || 'Could not initiate password recovery.');
    }
    return data.message;
  }

  if (forgotForm) {
    forgotForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!forgotForm.reportValidity()) return;
      const email = String(new FormData(forgotForm).get('email') || '').trim();
      setBusy(forgotForm, true, 'Sending OTP...');
      setStatus('Requesting verification code…', false);
      try {
        const message = await sendOtpRequest(email);
        recoveryEmail = email;
        hideAllAuthPanels();
        if (verifyOtpPanel) verifyOtpPanel.hidden = false;
        startResendCooldown(60);
        setStatus(message, false);
      } catch (error) {
        setStatus(friendlyNetworkError(error, 'Failed to send verification code.'), true);
      } finally {
        setBusy(forgotForm, false, 'Sending OTP...');
      }
    });
  }

  if (resendOtpButton) {
    resendOtpButton.addEventListener('click', async () => {
      if (!recoveryEmail || resendOtpButton.disabled) return;
      resendOtpButton.disabled = true;
      setStatus('Requesting a new verification code…', false);
      try {
        const message = await sendOtpRequest(recoveryEmail);
        startResendCooldown(60);
        setStatus(message, false);
      } catch (error) {
        resendOtpButton.disabled = false;
        setStatus(friendlyNetworkError(error, 'Could not resend code.'), true);
      }
    });
  }

  if (verifyOtpForm) {
    verifyOtpForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!verifyOtpForm.reportValidity()) return;
      if (!recoveryEmail) {
        setStatus('Enter your registered email address first to request an OTP.', true);
        return;
      }
      const otp = String(new FormData(verifyOtpForm).get('otp') || '').trim();
      setBusy(verifyOtpForm, true, 'Verifying...');
      setStatus('Checking verification code…', false);
      try {
        const response = await fetch(`${apiBase()}/api/auth/verify-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: recoveryEmail, otp })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.reset_token) {
          throw new Error(data.detail || 'Invalid or expired verification code.');
        }
        verifiedResetToken = data.reset_token;
        verifyOtpForm.reset();
        hideAllAuthPanels();
        if (resetPasswordPanel) resetPasswordPanel.hidden = false;
        setStatus('Code verified. Choose a new password.', false);
      } catch (error) {
        setStatus(friendlyNetworkError(error, 'Verification failed.'), true);
      } finally {
        setBusy(verifyOtpForm, false, 'Verifying...');
      }
    });
  }

  if (resetPasswordForm) {
    resetPasswordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!resetPasswordForm.reportValidity()) return;
      if (!verifiedResetToken) {
        setStatus('Verify your 6-digit OTP first before setting a new password.', true);
        return;
      }
      const values = new FormData(resetPasswordForm);
      const newPassword = String(values.get('newPassword') || '');
      const confirmPassword = String(values.get('confirmPassword') || '');
      if (newPassword.length < 12) {
        setStatus('Use a password with at least 12 characters.', true);
        return;
      }
      if (newPassword !== confirmPassword) {
        setStatus('The passwords do not match.', true);
        return;
      }

      setBusy(resetPasswordForm, true, 'Saving...');
      setStatus('Updating password…', false);
      try {
        const response = await fetch(`${apiBase()}/api/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reset_token: verifiedResetToken,
            new_password: newPassword
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || 'Password reset failed.');
        }
        verifiedResetToken = '';
        recoveryEmail = '';
        resetPasswordForm.reset();
        if (window.PortfolioAuthSession) window.PortfolioAuthSession.clear();
        hideAllAuthPanels();
        if (centralLoginPanel) centralLoginPanel.hidden = false;
        setStatus(data.message || 'Password updated. Please sign in.', false);
      } catch (error) {
        setStatus(friendlyNetworkError(error, 'Password reset failed.'), true);
      } finally {
        setBusy(resetPasswordForm, false, 'Saving...');
      }
    });
  }

  // Local IndexedDB gate handlers (used only when API_BASE_URL is unconfigured)
  setupForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isCentralized() || !setupForm.reportValidity()) return;
    const values = new FormData(setupForm);
    const password = String(values.get('password') || '');
    const confirmation = String(values.get('confirmPassword') || '');
    if (password.length < 12) {
      setStatus('Use a passphrase with at least 12 characters.', true);
      return;
    }
    if (password !== confirmation) {
      setStatus('The passphrases do not match.', true);
      return;
    }

    setBusy(setupForm, true, 'Creating...');
    setStatus('Creating the local passphrase…', false);
    try {
      const salt = window.crypto.getRandomValues(new Uint8Array(16));
      const hash = await derivePassword(password, salt);
      await window.PortfolioStore.saveAdminCredential({
        algorithm: 'PBKDF2-SHA-256',
        iterations: ITERATIONS,
        salt: bytesToBase64(salt),
        hash: bytesToBase64(hash)
      });
      setupForm.reset();
      sessionStorage.setItem(SESSION_KEY, 'active');
      await showDashboard('Local session active in this tab.');
    } catch (error) {
      setStatus(error.message || 'The local passphrase could not be created.', true);
    } finally {
      setBusy(setupForm, false, 'Creating...');
    }
  });

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isCentralized() || !loginForm.reportValidity() || loginButton.disabled) return;
    const values = new FormData(loginForm);
    const password = String(values.get('password') || '');
    setBusy(loginForm, true, 'Checking...');
    setStatus('Checking local passphrase…', false);
    try {
      const credential = await window.PortfolioStore.getAdminCredential();
      if (!credential || credential.algorithm !== 'PBKDF2-SHA-256' ||
          !Number.isInteger(credential.iterations) || credential.iterations < 100000) {
        throw new Error('The saved local passphrase record is missing or unsupported.');
      }
      const candidate = await derivePassword(password, base64ToBytes(credential.salt));
      if (!equalBytes(candidate, base64ToBytes(credential.hash))) {
        setStatus('Passphrase not recognized. Try again.', true);
        return;
      }
      loginForm.reset();
      sessionStorage.setItem(SESSION_KEY, 'active');
      await showDashboard('Local session active in this tab.');
    } catch (error) {
      console.error('Local admin sign-in could not be completed.', error);
      setStatus(error.message || 'Local sign in failed. Try again.', true);
    } finally {
      setBusy(loginForm, false, 'Checking...');
    }
  });

  async function logout() {
    if (isCentralized()) {
      const token = window.PortfolioAuthSession && window.PortfolioAuthSession.getAccessToken();
      if (token) {
        try {
          await fetch(`${apiBase()}/api/auth/logout`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
          });
        } catch {
          // Always clear local tokens even if network fails
        }
      }
      if (window.PortfolioAuthSession) window.PortfolioAuthSession.clear();
      if (window.PortfolioStore && window.PortfolioStore.invalidateRemoteCache) {
        window.PortfolioStore.invalidateRemoteCache();
      }
      window.location.reload();
      return;
    }
    sessionStorage.removeItem(SESSION_KEY);
    window.location.reload();
  }

  document.getElementById('adminLogoutButton').addEventListener('click', logout);
  document.getElementById('adminDialogLogoutButton').addEventListener('click', logout);

  prepareForms();
  initialize();
})();
