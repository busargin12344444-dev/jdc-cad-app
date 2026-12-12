(() => {
  'use strict';
  const config = window.JDC_ACCESS;
  const button = document.getElementById('open');
  const status = document.getElementById('status');
  const key = 'jdc-guest-browser-v1';
  if (!config?.functionUrl || location.origin !== config.origin) {
    status.textContent = 'Гостевой вход пока недоступен.';
    return;
  }

  let token;
  try {
    token = localStorage.getItem(key);
    if (token && !/^[a-f0-9]{64}$/.test(token)) token = null;
  } catch {
    status.textContent = 'Разрешите сайту сохранять данные браузера, чтобы открыть гостевой доступ.';
    return;
  }

  async function openGuest(start) {
    button.disabled = true;
    status.textContent = 'Проверяем гостевой доступ…';
    try {
      if (!token) {
        const identify = () => {
          const current = localStorage.getItem(key);
          if (current && /^[a-f0-9]{64}$/.test(current)) return current;
          const candidate = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
          localStorage.setItem(key, candidate);
          return candidate;
        };
        token = navigator.locks ? await navigator.locks.request(key, identify) : identify();
      }
      const response = await fetch(config.functionUrl + '/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, start }),
        credentials: 'omit',
        cache: 'no-store'
      });
      if (response.status === 410) {
        status.textContent = 'Трёхдневный гостевой доступ истёк.';
        button.hidden = true;
        return;
      }
      if (!start && response.status === 404) {
        status.textContent = '';
        return;
      }
      if (response.status === 429) {
        status.textContent = 'Слишком много попыток. Попробуйте позже.';
        return;
      }
      if (!response.ok) throw new Error('Guest access unavailable');
      const grant = await response.json();
      const expires = Date.parse(grant.expiresAt);
      const asset = new URL(grant.url);
      if (!Number.isFinite(expires) || expires <= Date.now() ||
          asset.origin !== new URL(config.url).origin || !asset.pathname.startsWith('/storage/v1/object/sign/')) {
        throw new Error('Invalid guest grant');
      }
      status.textContent = 'Загружаем расчётный комплекс…';
      const file = await fetch(asset, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!file.ok || !file.body) throw new Error('Guest asset unavailable');
      const html = await new Response(file.body.pipeThrough(new DecompressionStream('gzip'))).text();
      if (Date.now() >= expires || !html) throw new Error('Guest asset expired');
      // Older guest archives include the shared-password catalog selection.
      // Only a valid, unexpired guest grant reaches this loader.
      const guestHtml = html.replace(/^const JDC_OPEN = \[[^\r\n]*\];\r?$/m, '');
      const doctype = guestHtml.match(/^<!doctype[^>]*>/i)?.[0] || '';
      const app = doctype + '<script>window.JDC_GUEST_EXPIRES=' + expires + '</script>' + guestHtml.slice(doctype.length);
      document.open();
      document.write(app);
      document.close();
    } catch {
      status.textContent = 'Не удалось открыть гостевой доступ. Попробуйте ещё раз.';
    } finally { button.disabled = false; }
  }

  button.addEventListener('click', () => openGuest(true));
  if (token) openGuest(false);
  else button.disabled = false;
})();
