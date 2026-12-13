(function () {
  const SESSION_KEY = 'portfolio-local-admin-session';
  const ITERATIONS = 310000;
  const setupPanel = document.getElementById('adminSetup');
  const setupForm = document.getElementById('adminSetupForm');
  const loginPanel = document.getElementById('adminLogin');
  const loginForm = document.getElementById('adminLoginForm');
  const loginButton = document.getElementById('adminLoginButton');
  const dashboard = document.getElementById('adminDashboard');
  const status = document.getElementById('adminStatus');
  const adminCard = document.querySelector('.admin-card');
  let managerLoad;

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
    if (button) button.textContent = busy ? buttonText : button.dataset.label;
  }

  function prepareForms() {
    setupForm.querySelector('button[type="submit"]').dataset.label = 'Set local passphrase';
    loginButton.dataset.label = 'Unlock dashboard';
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
      script.src = 'portfolio-management.js?v=footer-favicon-social-1';
      script.onload = () => {
        const sectionsScript = document.createElement('script');
        sectionsScript.src = 'portfolio-sections-admin.js?v=cropper-1';
        sectionsScript.onload = () => {
          const resumeScript = document.createElement('script');
          resumeScript.src = 'portfolio-resume-admin.js?v=resume-management-1';
          resumeScript.onload = () => {
            const researchScript = document.createElement('script');
            researchScript.src = 'portfolio-research-admin.js?v=cropper-1';
            researchScript.onload = () => {
              const contentScript = document.createElement('script');
              contentScript.src = 'portfolio-content-admin.js?v=admin-sections-2';
              contentScript.onload = resolve;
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

  async function showDashboard() {
    setupPanel.hidden = true;
    loginPanel.hidden = true;
    dashboard.hidden = false;
    adminCard.classList.add('is-dashboard');
    setStatus('Local session active in this tab.', false);
    try {
      await loadManager();
    } catch (error) {
      dashboard.hidden = true;
      setStatus(error.message, true);
    }
  }

  async function initialize() {
    try {
      await window.PortfolioStore.initialize(window.PortfolioSeedProjects || []);
      const credential = await window.PortfolioStore.getAdminCredential();
      if (sessionStorage.getItem(SESSION_KEY) === 'active' && credential) {
        await showDashboard();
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

  setupForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!setupForm.reportValidity()) return;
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
      await showDashboard();
    } catch (error) {
      setStatus(error.message || 'The local passphrase could not be created.', true);
    } finally {
      setBusy(setupForm, false, 'Creating...');
    }
  });

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!loginForm.reportValidity() || loginButton.disabled) return;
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
      await showDashboard();
    } catch (error) {
      console.error('Local admin sign-in could not be completed.', error);
      setStatus(error.message || 'Local sign in failed. Try again.', true);
    } finally {
      setBusy(loginForm, false, 'Checking...');
    }
  });

  function logout() {
    sessionStorage.removeItem(SESSION_KEY);
    window.location.reload();
  }

  document.getElementById('adminLogoutButton').addEventListener('click', logout);
  document.getElementById('adminDialogLogoutButton').addEventListener('click', logout);

  prepareForms();
  initialize();
})();
