(() => {
  'use strict';

  const pollInterval = 10_000;
  const requestTimeout = 8_000;
  const expiryMessage = 'Срок входа истёк. Запросите новую ссылку.';
  const invalidLinkMessage = 'Не удалось войти. Запросите новую ссылку и откройте последнее письмо.';
  const signIn = document.getElementById('sign-in');
  const form = document.getElementById('sign-in-form');
  const email = document.getElementById('owner-email');
  const sendLink = document.getElementById('send-link');
  const signInStatus = document.getElementById('sign-in-status');
  const signOut = document.getElementById('sign-out');
  const presence = document.getElementById('presence');
  const count = document.getElementById('presence-count');
  const presenceStatus = document.getElementById('presence-status');
  const checked = document.getElementById('presence-checked');
  const checkedTime = document.getElementById('presence-time');
  const callback = new URL(location.pathname.replace(/\/index\.html$/, '/'), location.origin);
  const currentUrl = new URL(location.href);
  const code = currentUrl.searchParams.get('code');
  const authFragment = new URLSearchParams(currentUrl.hash.slice(1));
  const callbackError = [currentUrl.searchParams, authFragment].some(params => params.has('error') || params.has('error_code'));
  const config = window.JDC_ACCESS;

  if (code !== null || callbackError || currentUrl.hash) {
    history.replaceState(null, '', callback);
  }

  if (!config?.url || !config.publishableKey || !config.functionUrl || !window.isSecureContext) {
    showSignInStatus('Панель не настроена или открыта без защищённого соединения.', 'error');
    return;
  }

  const authUrl = `${config.url.replace(/\/+$/, '')}/auth/v1`;
  const countUrl = `${config.functionUrl.replace(/\/+$/, '')}/count`;
  const storagePrefix = `jdc-owner:${callback.pathname}:${authUrl}`;
  const verifierKey = `${storagePrefix}:pkce`;
  const sessionKey = `${storagePrefix}:session`;
  const requestOptions = { cache: 'no-store', credentials: 'omit', redirect: 'error' };
  const numberFormat = new Intl.NumberFormat('ru-RU');
  const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'medium' });
  let session = null;
  let pollTimer;
  let expiryTimer;
  let activeRequest = null;
  let lastResult = null;

  function showSignInStatus(message, tone = '') {
    signInStatus.textContent = message;
    signInStatus.dataset.tone = tone;
    signInStatus.hidden = message === '';
  }

  function showSignIn(message = '', tone = '') {
    presence.hidden = true;
    signOut.hidden = true;
    signIn.hidden = false;
    form.hidden = false;
    showSignInStatus(message, tone);
  }

  function authRequest(path, body, token) {
    const headers = { apikey: config.publishableKey };
    let payload;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    return fetch(`${authUrl}${path}`, {
      ...requestOptions,
      method: 'POST',
      headers,
      body: payload,
      signal: AbortSignal.timeout(requestTimeout),
    });
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sendLink.disabled) return;
    sendLink.disabled = true;
    showSignInStatus('Отправляем ссылку…');
    let cooldown = false;
    try {
      const params = new URLSearchParams({ redirect_to: callback.href });
      const response = await authRequest(`/otp?${params}`, {
        email: email.value.trim(),
        create_user: false,
      });
      if (response.status === 429) {
        cooldown = true;
        showSignInStatus('Ограничена отправка писем. Откройте уже полученную ссылку или попробуйте позже.', 'error');
        return;
      }
      if (!response.ok) throw new Error('Email link request failed');
      cooldown = true;
      showSignInStatus('Проверьте почту и откройте ссылку из последнего письма.');
    } catch {
      showSignInStatus('Не удалось отправить ссылку. Проверьте адрес и повторите попытку.', 'error');
    } finally {
      if (cooldown) setTimeout(() => { sendLink.disabled = false; }, 60_000);
      else sendLink.disabled = false;
    }
  });

  function startSession(value) {
    session = value;
    signIn.hidden = true;
    signOut.hidden = false;
    presence.hidden = false;
    renderPresence('loading', 'Получаем данные…');
    expiryTimer = setTimeout(expireSession, session.expiresAt - Date.now());
    updateCount();
  }

  function rememberSession(token, lifetime) {
    if (typeof token !== 'string' || !token || !Number.isFinite(lifetime) || lifetime <= 0 || lifetime > 2_147_483) {
      throw new Error('Invalid session');
    }
    const value = { token, expiresAt: Date.now() + lifetime * 1000 };
    try { sessionStorage.setItem(sessionKey, JSON.stringify(value)); } catch { /* Keep the session in memory. */ }
    startSession(value);
  }

  function stopPolling() {
    clearTimeout(pollTimer);
    activeRequest?.abort();
    activeRequest = null;
  }

  function clearSession(message = '', tone = '') {
    stopPolling();
    clearTimeout(expiryTimer);
    session = null;
    lastResult = null;
    try { sessionStorage.removeItem(sessionKey); } catch { /* Storage is optional for the open page. */ }
    renderPresence('loading', 'Получаем данные…');
    showSignIn(message, tone);
    if (!document.hidden) email.focus();
  }

  function expireSession() {
    clearSession(expiryMessage, 'error');
  }

  function renderPresence(state, message) {
    presence.dataset.state = state;
    if (presenceStatus.textContent !== message) presenceStatus.textContent = message;
    const value = lastResult ? numberFormat.format(lastResult.count) : '—';
    if (count.textContent !== value) count.textContent = value;
    const modes=lastResult?.modes;
    document.getElementById('browserModes').textContent=modes?
      'Гостевой · '+modes.guest+'   /   Общий · '+modes.shared+'   /   Личный · '+modes.personal+
      (modes.unknown?'   /   Без режима · '+modes.unknown:''):'';
    checked.hidden = lastResult === null;
    if (lastResult) {
      checkedTime.dateTime = lastResult.checkedAt;
      checkedTime.textContent = dateFormat.format(new Date(lastResult.checkedAt));
    } else {
      checkedTime.removeAttribute('datetime');
      checkedTime.textContent = '';
    }
  }

  async function updateCount() {
    if (!session || document.hidden || activeRequest) return;
    if (session.expiresAt <= Date.now()) {
      expireSession();
      return;
    }

    const request = new AbortController();
    activeRequest = request;
    const timeout = setTimeout(() => request.abort(), requestTimeout);
    pollTimer = setTimeout(updateCount, pollInterval);

    try {
      const response = await fetch(countUrl, {
        ...requestOptions,
        headers: { Authorization: `Bearer ${session.token}` },
        signal: request.signal,
      });
      if (activeRequest !== request) return;
      if (response.status === 401) {
        expireSession();
        return;
      }
      if (response.status === 403) {
        clearSession('Доступ только для владельца.', 'error');
        return;
      }
      if (!response.ok) throw new Error('Count request failed');
      const result = await response.json();
      if (activeRequest !== request) return;
      if (!Number.isSafeInteger(result?.count) || result.count < 0 ||
          typeof result.checkedAt !== 'string' || !Number.isFinite(Date.parse(result.checkedAt))) {
        throw new Error('Invalid count response');
      }
      lastResult = result;
      renderPresence('current', 'Данные актуальны');
    } catch {
      if (activeRequest !== request) return;
      if (lastResult) {
        renderPresence('stale', 'Нет связи · Данные устарели');
      } else {
        renderPresence('unavailable', 'Нет связи');
      }
    } finally {
      clearTimeout(timeout);
      if (activeRequest === request) activeRequest = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    stopPolling();
    if (!document.hidden) updateCount();
  });

  signOut.addEventListener('click', () => {
    const token = session?.token;
    form.reset();
    clearSession();
    if (token) authRequest('/logout?scope=local', null, token).catch(() => {});
  });

  async function initialize() {
    if (authFragment.has('access_token')) {
      try {
        if (callbackError || authFragment.get('token_type') !== 'bearer' ||
            !['magiclink', 'recovery'].includes(authFragment.get('type'))) throw new Error('Invalid callback');
        rememberSession(authFragment.get('access_token'), Number(authFragment.get('expires_in')));
      } catch {
        showSignIn(invalidLinkMessage, 'error');
      }
      return;
    }

    if (code !== null || callbackError) {
      showSignInStatus('Выполняется вход…');
      try {
        const verifier = localStorage.getItem(verifierKey);
        localStorage.removeItem(verifierKey);
        if (!code || !verifier || callbackError) throw new Error('Invalid callback');
        const response = await authRequest('/token?grant_type=pkce', { auth_code: code, code_verifier: verifier });
        if (!response.ok) throw new Error('Code exchange failed');
        const { access_token, expires_in } = await response.json();
        rememberSession(access_token, expires_in);
      } catch {
        showSignIn(invalidLinkMessage, 'error');
      }
      return;
    }

    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(sessionKey)); } catch { /* No readable session. */ }
    if (typeof saved?.token === 'string' && saved.token && Number.isFinite(saved.expiresAt)) {
      if (saved.expiresAt <= Date.now()) {
        expireSession();
      } else {
        startSession(saved);
      }
      return;
    }

    showSignIn();
  }

  initialize();
})();
