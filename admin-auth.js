(function () {
  const SESSION_KEY = 'portfolio-local-admin-session';
  const LOCAL_EXPIRES_KEY = 'portfolio-local-admin-expires-at';
  const TIMEOUT_PREF_KEY = 'portfolio-admin-session-timeout-minutes';
  const ALLOWED_TIMEOUTS = new Set([15, 30, 60, 120, 240, 480, 1440]);
  const DEFAULT_TIMEOUT_MINUTES = 60;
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
  let sessionCountdownTimer = null;
  let activeSessionExpiresAtMs = null;
  let sessionExpiryTriggered = false;

  const centralTimeoutSelect = document.getElementById('centralSessionTimeoutSelect');
  const localTimeoutSelect = document.getElementById('localSessionTimeoutSelect');
  const securityTimeoutSelect = document.getElementById('securitySessionTimeoutSelect');
  const sessionTimeoutForm = document.getElementById('sessionTimeoutForm');
  const saveSessionTimeoutButton = document.getElementById('saveSessionTimeoutButton');
  const sessionTimeoutStatus = document.getElementById('sessionTimeoutStatus');
  const sessionRemainingDisplay = document.getElementById('sessionRemainingDisplay');
  const timerPill = document.getElementById('adminSessionTimerPill');
  const timerText = document.getElementById('adminSessionTimerText');
  const changePasswordForm = document.getElementById('changePasswordForm');
  const changePasswordButton = document.getElementById('changePasswordButton');
  const changePasswordStatus = document.getElementById('changePasswordStatus');
  const changePasswordHint = document.getElementById('changePasswordHint');
  const changeNewPasswordInput = document.getElementById('changeNewPassword');
  const changePasswordStrength = document.getElementById('changePasswordStrength');

  function getSavedTimeoutMinutes() {
    try {
      const parsed = Number(localStorage.getItem(TIMEOUT_PREF_KEY));
      if (ALLOWED_TIMEOUTS.has(parsed)) return parsed;
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_TIMEOUT_MINUTES;
  }

  function saveTimeoutPreference(minutes) {
    if (!ALLOWED_TIMEOUTS.has(minutes)) return;
    try {
      localStorage.setItem(TIMEOUT_PREF_KEY, String(minutes));
    } catch {
      // Ignore storage errors
    }
    syncTimeoutSelects(minutes);
  }

  function syncTimeoutSelects(minutes) {
    const val = String(ALLOWED_TIMEOUTS.has(minutes) ? minutes : DEFAULT_TIMEOUT_MINUTES);
    if (centralTimeoutSelect) centralTimeoutSelect.value = val;
    if (localTimeoutSelect) localTimeoutSelect.value = val;
    if (securityTimeoutSelect) securityTimeoutSelect.value = val;
  }

  function formatTimeoutLabel(minutes) {
    if (minutes >= 60) {
      const hours = minutes / 60;
      return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
    }
    return `${minutes} minutes`;
  }

  function formatRemaining(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
      return `${hours}h ${String(minutes).padStart(2, '0')}m`;
    }
    return `${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }

  function setInlineStatus(el, message, isError) {
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  function updateHeaderUserDisplay(user) {
    const avatarEl = document.getElementById('adminHeaderUserAvatar');
    const nameEl = document.getElementById('adminHeaderUserName');
    const emailEl = document.getElementById('adminHeaderUserEmail');
    if (user && user.email) {
      if (nameEl) nameEl.textContent = 'Koppala Naveen';
      if (emailEl) emailEl.textContent = user.email;
      if (avatarEl) avatarEl.textContent = 'KN';
      return;
    }
    if (emailEl) emailEl.textContent = isCentralized() ? 'Centralized Admin' : 'Local Console';
    if (avatarEl) avatarEl.textContent = 'KN';
  }

  function stopSessionCountdown() {
    if (sessionCountdownTimer) {
      clearInterval(sessionCountdownTimer);
      sessionCountdownTimer = null;
    }
  }

  async function expireSessionAutomatically() {
    if (sessionExpiryTriggered) return;
    sessionExpiryTriggered = true;
    stopSessionCountdown();
    if (isCentralized()) {
      const token = window.PortfolioAuthSession && window.PortfolioAuthSession.getAccessToken();
      if (token) {
        try {
          await fetch(`${apiBase()}/api/auth/logout`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
          });
        } catch {
          // Always clear local session even on network error
        }
      }
      if (window.PortfolioAuthSession) window.PortfolioAuthSession.clear();
      if (window.PortfolioStore && window.PortfolioStore.invalidateRemoteCache) {
        window.PortfolioStore.invalidateRemoteCache();
      }
    } else {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(LOCAL_EXPIRES_KEY);
    }
    try {
      sessionStorage.setItem('portfolio-admin-expired-notice', '1');
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  }

  function renderSessionCountdown() {
    if (!activeSessionExpiresAtMs) {
      if (timerPill) timerPill.hidden = true;
      if (sessionRemainingDisplay) {
        sessionRemainingDisplay.textContent = 'Active';
        sessionRemainingDisplay.classList.remove('is-warning');
      }
      return;
    }
    const remainingMs = activeSessionExpiresAtMs - Date.now();
    if (remainingMs <= 0) {
      expireSessionAutomatically();
      return;
    }
    const formatted = formatRemaining(remainingMs);
    const isWarning = remainingMs <= 5 * 60 * 1000;
    if (timerPill) {
      timerPill.hidden = false;
      timerPill.classList.toggle('is-warning', isWarning);
    }
    if (timerText) timerText.textContent = formatted;
    if (sessionRemainingDisplay) {
      sessionRemainingDisplay.textContent = `${formatted} remaining`;
      sessionRemainingDisplay.classList.toggle('is-warning', isWarning);
    }
  }

  function startSessionCountdown(expiresAtIsoOrMs) {
    stopSessionCountdown();
    sessionExpiryTriggered = false;
    const ms = typeof expiresAtIsoOrMs === 'number'
      ? expiresAtIsoOrMs
      : Date.parse(String(expiresAtIsoOrMs || ''));
    if (!Number.isFinite(ms)) {
      activeSessionExpiresAtMs = null;
      renderSessionCountdown();
      return;
    }
    activeSessionExpiresAtMs = ms;
    renderSessionCountdown();
    sessionCountdownTimer = setInterval(renderSessionCountdown, 1000);
  }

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
      if (label) label.textContent = 'Published';
    }
    if (changePasswordHint) {
      changePasswordHint.textContent = 'Change your centralized admin password while signed in. Other active devices will be signed out.';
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

  async function showDashboard(statusMessage, user) {
    hideAllAuthPanels();
    dashboard.hidden = false;
    adminCard.classList.add('is-dashboard');
    setStatus(statusMessage || (isCentralized() ? 'Authenticated centralized session active.' : 'Local session active in this tab.'), false);
    updateHeaderUserDisplay(user || (window.PortfolioAuthSession && window.PortfolioAuthSession.read()?.user));
    syncTimeoutSelects(getSavedTimeoutMinutes());
    if (!isCentralized() && changePasswordHint) {
      changePasswordHint.textContent = 'Update the local passphrase stored in this browser\'s IndexedDB.';
    }
    if (isCentralized()) {
      const session = window.PortfolioAuthSession && window.PortfolioAuthSession.read();
      if (session && session.sessionExpiresAt) {
        startSessionCountdown(session.sessionExpiresAt);
      } else {
        startSessionCountdown(Date.now() + getSavedTimeoutMinutes() * 60 * 1000);
      }
    } else {
      const storedExp = Number(sessionStorage.getItem(LOCAL_EXPIRES_KEY));
      if (Number.isFinite(storedExp) && storedExp > Date.now()) {
        startSessionCountdown(storedExp);
      } else {
        const nextExp = Date.now() + getSavedTimeoutMinutes() * 60 * 1000;
        sessionStorage.setItem(LOCAL_EXPIRES_KEY, String(nextExp));
        startSessionCountdown(nextExp);
      }
    }
    try {
      await loadManager();
    } catch (error) {
      dashboard.hidden = true;
      setStatus(error.message, true);
    }
  }

  async function verifyCentralizedSession() {
    const session = window.PortfolioAuthSession && window.PortfolioAuthSession.read();
    if (!session || !session.accessToken) return null;

    if (session.sessionExpiresAt && Date.parse(session.sessionExpiresAt) <= Date.now()) {
      window.PortfolioAuthSession.clear();
      return null;
    }

    const tryMe = async (token) => fetch(`${apiBase()}/api/auth/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });

    let res = await tryMe(session.accessToken);
    if (res.status === 401) {
      const refreshed = await window.PortfolioAuthSession.refresh();
      if (!refreshed || !refreshed.accessToken) return null;
      res = await tryMe(refreshed.accessToken);
    }
    if (!res.ok) {
      window.PortfolioAuthSession.clear();
      return null;
    }
    const me = await res.json().catch(() => null);
    if (me && window.PortfolioAuthSession.updateMeta) {
      window.PortfolioAuthSession.updateMeta({
        user: me,
        sessionExpiresAt: me.session_expires_at || session.sessionExpiresAt || null
      });
    }
    return me || true;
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
    syncTimeoutSelects(getSavedTimeoutMinutes());
    let expiredNotice = false;
    try {
      expiredNotice = sessionStorage.getItem('portfolio-admin-expired-notice') === '1';
      if (expiredNotice) sessionStorage.removeItem('portfolio-admin-expired-notice');
    } catch {
      expiredNotice = false;
    }

    if (isCentralized()) {
      applyCentralizedChrome();
      try {
        const authenticatedUser = await verifyCentralizedSession();
        if (authenticatedUser) {
          await showDashboard('Authenticated centralized session active.', authenticatedUser === true ? null : authenticatedUser);
          return;
        }
        hideAllAuthPanels();
        if (centralLoginPanel) centralLoginPanel.hidden = false;
        setStatus(expiredNotice ? 'Your session expired. Please sign in again.' : '', expiredNotice);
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
      const storedExp = Number(sessionStorage.getItem(LOCAL_EXPIRES_KEY));
      const notExpired = !Number.isFinite(storedExp) || storedExp > Date.now();
      if (sessionStorage.getItem(SESSION_KEY) === 'active' && credential && notExpired) {
        await showDashboard('Local session active in this tab.');
        return;
      }
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(LOCAL_EXPIRES_KEY);
      setupPanel.hidden = Boolean(credential);
      loginPanel.hidden = !credential;
      setStatus(expiredNotice ? 'Your session expired. Please sign in again.' : '', expiredNotice);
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
      const requestedTimeout = Number(values.get('sessionTimeoutMinutes') || getSavedTimeoutMinutes());
      const sessionTimeoutMinutes = ALLOWED_TIMEOUTS.has(requestedTimeout) ? requestedTimeout : DEFAULT_TIMEOUT_MINUTES;
      saveTimeoutPreference(sessionTimeoutMinutes);

      setBusy(centralLoginForm, true, 'Signing in...');
      setStatus('Verifying credentials…', false);
      try {
        const response = await fetch(`${apiBase()}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            session_timeout_minutes: sessionTimeoutMinutes
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || 'Sign in failed. Check your email and password.');
        }
        const enriched = {
          ...data,
          session_timeout_minutes: data.session_timeout_minutes || sessionTimeoutMinutes,
          session_expires_at:
            data.session_expires_at ||
            new Date(Date.now() + sessionTimeoutMinutes * 60 * 1000).toISOString()
        };
        window.PortfolioAuthSession.write(enriched);
        if (window.PortfolioStore && window.PortfolioStore.invalidateRemoteCache) {
          window.PortfolioStore.invalidateRemoteCache();
        }
        centralLoginForm.reset();
        syncTimeoutSelects(sessionTimeoutMinutes);
        await showDashboard(`Signed in as ${data.user ? data.user.email : email}.`, data.user || null);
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
      const requestedTimeout = Number(values.get('sessionTimeoutMinutes') || getSavedTimeoutMinutes());
      const sessionTimeoutMinutes = ALLOWED_TIMEOUTS.has(requestedTimeout) ? requestedTimeout : DEFAULT_TIMEOUT_MINUTES;
      saveTimeoutPreference(sessionTimeoutMinutes);
      sessionStorage.setItem(SESSION_KEY, 'active');
      sessionStorage.setItem(LOCAL_EXPIRES_KEY, String(Date.now() + sessionTimeoutMinutes * 60 * 1000));
      await showDashboard('Local session active in this tab.');
    } catch (error) {
      console.error('Local admin sign-in could not be completed.', error);
      setStatus(error.message || 'Local sign in failed. Try again.', true);
    } finally {
      setBusy(loginForm, false, 'Checking...');
    }
  });

  // Account & Security: Session Timeout & Change Password handlers
  if (sessionTimeoutForm) {
    if (saveSessionTimeoutButton) saveSessionTimeoutButton.dataset.label = 'Save timeout';
    sessionTimeoutForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const selectedMinutes = Number(securityTimeoutSelect ? securityTimeoutSelect.value : DEFAULT_TIMEOUT_MINUTES);
      if (!ALLOWED_TIMEOUTS.has(selectedMinutes)) {
        setInlineStatus(sessionTimeoutStatus, 'Choose a valid session timeout duration.', true);
        return;
      }
      setBusy(sessionTimeoutForm, true, 'Saving...');
      setInlineStatus(sessionTimeoutStatus, 'Updating session timeout…', false);
      try {
        saveTimeoutPreference(selectedMinutes);
        if (isCentralized()) {
          const makeRequest = (token) => fetch(`${apiBase()}/api/auth/session-timeout`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ session_timeout_minutes: selectedMinutes })
          });
          let token = window.PortfolioAuthSession && window.PortfolioAuthSession.getAccessToken();
          let res = await makeRequest(token);
          if (res.status === 401 && window.PortfolioAuthSession) {
            const refreshed = await window.PortfolioAuthSession.refresh();
            if (refreshed && refreshed.accessToken) {
              token = refreshed.accessToken;
              res = await makeRequest(token);
            }
          }
          if (res.status === 404 || res.status === 405) {
            const fallbackExpIso = new Date(Date.now() + selectedMinutes * 60 * 1000).toISOString();
            if (window.PortfolioAuthSession && window.PortfolioAuthSession.updateMeta) {
              window.PortfolioAuthSession.updateMeta({
                sessionExpiresAt: fallbackExpIso,
                sessionTimeoutMinutes: selectedMinutes
              });
            }
            startSessionCountdown(fallbackExpIso);
            setInlineStatus(
              sessionTimeoutStatus,
              `Session timeout set to ${formatTimeoutLabel(selectedMinutes)} in this browser. Deploy backend update to sync across devices.`,
              false
            );
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.detail || 'Could not update session timeout.');
          }
          const expiresAtIso = data.session_expires_at || new Date(Date.now() + selectedMinutes * 60 * 1000).toISOString();
          if (window.PortfolioAuthSession && window.PortfolioAuthSession.updateMeta) {
            window.PortfolioAuthSession.updateMeta({
              sessionExpiresAt: expiresAtIso,
              sessionTimeoutMinutes: selectedMinutes
            });
          }
          startSessionCountdown(expiresAtIso);
          setInlineStatus(sessionTimeoutStatus, data.message || `Session timeout updated to ${formatTimeoutLabel(selectedMinutes)}.`, false);
        } else {
          const nextExp = Date.now() + selectedMinutes * 60 * 1000;
          sessionStorage.setItem(LOCAL_EXPIRES_KEY, String(nextExp));
          startSessionCountdown(nextExp);
          setInlineStatus(sessionTimeoutStatus, `Session timeout updated to ${formatTimeoutLabel(selectedMinutes)}.`, false);
        }
      } catch (error) {
        setInlineStatus(sessionTimeoutStatus, friendlyNetworkError(error, 'Could not update session timeout.'), true);
      } finally {
        setBusy(sessionTimeoutForm, false, 'Saving...');
      }
    });
  }

  if (changeNewPasswordInput && changePasswordStrength) {
    changeNewPasswordInput.addEventListener('input', () => {
      const value = changeNewPasswordInput.value || '';
      if (!value) {
        changePasswordStrength.textContent = 'Use at least 12 characters with a mix of letters, numbers, and symbols.';
        changePasswordStrength.classList.remove('is-error');
        return;
      }
      if (value.length < 12) {
        changePasswordStrength.textContent = `${12 - value.length} more character${12 - value.length === 1 ? '' : 's'} required.`;
        changePasswordStrength.classList.add('is-error');
        return;
      }
      const score = [/[a-z]/.test(value), /[A-Z]/.test(value), /\d/.test(value), /[^A-Za-z0-9]/.test(value)].filter(Boolean).length;
      const strengthLabel = score >= 4 ? 'Strong password' : score >= 3 ? 'Good password' : 'Fair — add numbers or symbols for extra strength';
      changePasswordStrength.textContent = `${strengthLabel} (${value.length} characters).`;
      changePasswordStrength.classList.remove('is-error');
    });
  }

  document.querySelectorAll('[data-toggle-password]').forEach((button) => {
    button.addEventListener('click', () => {
      const targetId = button.dataset.togglePassword;
      const input = document.getElementById(targetId);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Hide' : 'Show';
      button.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} password`);
    });
  });

  if (changePasswordForm) {
    if (changePasswordButton) changePasswordButton.dataset.label = 'Update password';
    changePasswordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!changePasswordForm.reportValidity()) return;
      const values = new FormData(changePasswordForm);
      const currentPassword = String(values.get('currentPassword') || '');
      const newPassword = String(values.get('newPassword') || '');
      const confirmPassword = String(values.get('confirmPassword') || '');

      if (newPassword.length < 12) {
        setInlineStatus(changePasswordStatus, 'New password must be at least 12 characters long.', true);
        return;
      }
      if (newPassword !== confirmPassword) {
        setInlineStatus(changePasswordStatus, 'New password and confirmation do not match.', true);
        return;
      }
      if (newPassword === currentPassword) {
        setInlineStatus(changePasswordStatus, 'New password must be different from your current password.', true);
        return;
      }

      setBusy(changePasswordForm, true, 'Updating...');
      setInlineStatus(changePasswordStatus, 'Verifying current password and updating…', false);
      try {
        if (isCentralized()) {
          const makeRequest = (token) => fetch(`${apiBase()}/api/auth/change-password`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
              current_password: currentPassword,
              new_password: newPassword
            })
          });
          let token = window.PortfolioAuthSession && window.PortfolioAuthSession.getAccessToken();
          let res = await makeRequest(token);
          if (res.status === 401 && window.PortfolioAuthSession) {
            const refreshed = await window.PortfolioAuthSession.refresh();
            if (refreshed && refreshed.accessToken) {
              token = refreshed.accessToken;
              res = await makeRequest(token);
            }
          }
          if (res.status === 404 || res.status === 405) {
            throw new Error('The backend password-update endpoint is not deployed yet. Push the backend update to Render and try again.');
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.detail || 'Could not update password.');
          }
          if (data.access_token && data.refresh_token && window.PortfolioAuthSession) {
            window.PortfolioAuthSession.write(data);
          }
          if (data.session_expires_at) {
            startSessionCountdown(data.session_expires_at);
          }
          changePasswordForm.reset();
          if (changePasswordStrength) {
            changePasswordStrength.textContent = 'Use at least 12 characters with a mix of letters, numbers, and symbols.';
            changePasswordStrength.classList.remove('is-error');
          }
          setInlineStatus(changePasswordStatus, data.message || 'Password updated successfully.', false);
        } else {
          const credential = await window.PortfolioStore.getAdminCredential();
          if (!credential || credential.algorithm !== 'PBKDF2-SHA-256' ||
              !Number.isInteger(credential.iterations) || credential.iterations < 100000) {
            throw new Error('The saved local passphrase record is missing or unsupported.');
          }
          const candidate = await derivePassword(currentPassword, base64ToBytes(credential.salt));
          if (!equalBytes(candidate, base64ToBytes(credential.hash))) {
            setInlineStatus(changePasswordStatus, 'Current passphrase is incorrect.', true);
            return;
          }
          const salt = window.crypto.getRandomValues(new Uint8Array(16));
          const hash = await derivePassword(newPassword, salt);
          await window.PortfolioStore.saveAdminCredential({
            algorithm: 'PBKDF2-SHA-256',
            iterations: ITERATIONS,
            salt: bytesToBase64(salt),
            hash: bytesToBase64(hash)
          });
          changePasswordForm.reset();
          if (changePasswordStrength) {
            changePasswordStrength.textContent = 'Use at least 12 characters with a mix of letters, numbers, and symbols.';
            changePasswordStrength.classList.remove('is-error');
          }
          setInlineStatus(changePasswordStatus, 'Local passphrase updated successfully.', false);
        }
      } catch (error) {
        setInlineStatus(changePasswordStatus, friendlyNetworkError(error, 'Could not update password.'), true);
      } finally {
        setBusy(changePasswordForm, false, 'Updating...');
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && activeSessionExpiresAtMs) {
      renderSessionCountdown();
    }
  });

  async function logout() {
    stopSessionCountdown();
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
    sessionStorage.removeItem(LOCAL_EXPIRES_KEY);
    window.location.reload();
  }

  document.getElementById('adminLogoutButton').addEventListener('click', logout);
  document.getElementById('adminDialogLogoutButton').addEventListener('click', logout);
  const sidebarLogoutBtn = document.getElementById('adminSidebarLogoutButton');
  if (sidebarLogoutBtn) sidebarLogoutBtn.addEventListener('click', logout);

  prepareForms();
  initialize();
})();
