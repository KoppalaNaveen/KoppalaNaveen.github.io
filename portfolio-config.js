(function (global) {
  const SESSION_STORAGE_KEY = 'portfolio-central-auth-session';
  const DEV_OVERRIDE_KEY = 'portfolio-dev-api-base-url';

  // Production Render FastAPI origin used on https://koppalanaveen.github.io.
  const API_BASE_URL = 'https://koppala-naveen-portfolio-api.onrender.com';

  // Local development API origin used ONLY when running on localhost / 127.0.0.1.
  const LOCAL_DEV_API_BASE_URL = 'http://127.0.0.1:8000';

  function normalizeBaseUrl(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin + parsed.pathname.replace(/\/+$/, '');
      }
    } catch {
      return '';
    }
    return '';
  }

  function isLocalHostname() {
    const host = (global.location && global.location.hostname || '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  }

  function getApiBaseUrl() {
    if (isLocalHostname()) {
      if (global.sessionStorage) {
        const devOverride = normalizeBaseUrl(global.sessionStorage.getItem(DEV_OVERRIDE_KEY) || '');
        if (devOverride) return devOverride;
      }
      return normalizeBaseUrl(LOCAL_DEV_API_BASE_URL);
    }
    return normalizeBaseUrl(API_BASE_URL);
  }

  function isCentralizedEnabled() {
    return Boolean(getApiBaseUrl());
  }

  function readSession() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.accessToken !== 'string' || typeof parsed.refreshToken !== 'string') {
        return null;
      }
      if (parsed.apiBaseUrl && parsed.apiBaseUrl !== getApiBaseUrl()) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function writeSession(tokenResponse) {
    if (!global.localStorage) return;
    const existing = readSession();
    const payload = {
      apiBaseUrl: getApiBaseUrl(),
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      user: tokenResponse.user || (existing && existing.user) || null,
      sessionExpiresAt:
        tokenResponse.session_expires_at ||
        (tokenResponse.user && tokenResponse.user.session_expires_at) ||
        (existing && existing.sessionExpiresAt) ||
        null,
      sessionTimeoutMinutes:
        typeof tokenResponse.session_timeout_minutes === 'number'
          ? tokenResponse.session_timeout_minutes
          : (existing && typeof existing.sessionTimeoutMinutes === 'number'
              ? existing.sessionTimeoutMinutes
              : null),
      savedAt: new Date().toISOString()
    };
    global.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  }

  function updateSessionMeta(meta) {
    if (!global.localStorage) return null;
    const existing = readSession();
    if (!existing) return null;
    const next = {
      ...existing,
      sessionExpiresAt: meta && meta.sessionExpiresAt !== undefined ? meta.sessionExpiresAt : existing.sessionExpiresAt,
      sessionTimeoutMinutes: meta && meta.sessionTimeoutMinutes !== undefined ? meta.sessionTimeoutMinutes : existing.sessionTimeoutMinutes,
      user: meta && meta.user ? meta.user : existing.user
    };
    global.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    return next;
  }

  function clearSession() {
    try {
      if (global.localStorage) global.localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  let refreshInFlight = null;

  async function refreshSession() {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      const baseUrl = getApiBaseUrl();
      const session = readSession();
      if (!baseUrl || !session || !session.refreshToken) {
        clearSession();
        return null;
      }
      const response = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refreshToken })
      });
      if (!response.ok) {
        clearSession();
        return null;
      }
      const data = await response.json();
      writeSession(data);
      return readSession();
    })().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  global.PortfolioConfig = Object.freeze({
    API_BASE_URL,
    getApiBaseUrl,
    isCentralizedEnabled
  });

  global.PortfolioAuthSession = Object.freeze({
    read: readSession,
    write: writeSession,
    updateMeta: updateSessionMeta,
    clear: clearSession,
    refresh: refreshSession,
    getAccessToken() {
      const session = readSession();
      return session ? session.accessToken : '';
    }
  });
})(window);
