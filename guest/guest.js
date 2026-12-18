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
      // Older signed guest bundles predate the appearance settings.
      if (typeof installJdcAppearance === 'function') installJdcAppearance();
    } catch {
      status.textContent = 'Не удалось открыть гостевой доступ. Попробуйте ещё раз.';
    } finally { button.disabled = false; }
  }

  button.addEventListener('click', () => openGuest(true));
  if (token) openGuest(false);
  else button.disabled = false;
})();
// Included in both the offline app and the guest loader. Keep this independent
// of the calculation registry so it works with previously issued guest archives.
function installJdcAppearance() {
  'use strict';
  const root = document.documentElement;
  const get = id => document.getElementById(id);
  const menu = get('view-new');
  if (!menu || get('appearanceBtn')) return;

  const themes = { auto: 'Системная', light: 'Светлая', dark: 'Тёмная' };
  const colors = {
    lagoon: ['Лагуна', '#006c70', '#5bdfca', '#226997', '#7ec4ef'],
    copper: ['Медь', '#ac451d', '#ffa576', '#824824', '#f4c996'],
    cobalt: ['Кобальт', '#295bcb', '#8eb7ff', '#006f86', '#65d6ec'],
    iris: ['Ирис', '#6f4bb2', '#b9a2ff', '#455fa4', '#91baff']
  };
  const key = 'jdc-cad-appearance-v1';
  const rules = document.createElement('style');
  rules.textContent = `
/* Screen colors. Explicit light mode also covers Word and image export. */
:root[data-tone][data-theme="light"] {
  color-scheme:light; --bg:#eaf1f4; --panel:#f4f8fa; --paper:#fff; --ink:#142b37; --muted:#526b79;
  --line:#cbdbe2; --line-soft:#e0eaef; --accent:var(--jd-day); --jd-blue:var(--jd-blue-day);
  --ok:#187552; --jd-on:#fff; --accent-weak:color-mix(in srgb,var(--accent) 11%,var(--paper));
}
:root[data-tone][data-theme="dark"] {
  --bg:#0a141e; --panel:#101c27; --paper:#12212d; --ink:#e9f2f7; --muted:#a1b6c4;
  --line:#2c4354; --line-soft:#223646; --accent:var(--jd-night); --jd-blue:var(--jd-ice);
  --ok:#69d8a7; --jd-on:#0a141e; --accent-weak:color-mix(in srgb,var(--accent) 11%,var(--paper));
}
:root[data-tone] { --jd-hover:color-mix(in srgb,var(--accent) 6%,var(--paper)); --jd-grid:color-mix(in srgb,var(--accent) 10%,transparent) }
:root[data-tone] button.btn.btn-acc { color:var(--jd-on) }
:root[data-theme="light"] .ctxtip.nt .nt-i { filter:none;mix-blend-mode:normal }
:root[data-theme="dark"] .ctxtip.nt .nt-i { filter:invert(1) hue-rotate(180deg); mix-blend-mode:screen }
.brand small.product { display:flex;gap:8px;align-items:center;font:800 17px/1.1 'Segoe UI',Arial,sans-serif;letter-spacing:-.7px }
.product b { color:var(--ink);font-weight:800 }
.product em { color:var(--accent);font-style:normal }
.jd-draft,#normSwitch { display:none }
#appearanceBtn { display:inline-grid;place-items:center;min-height:35px;width:36px;padding:0;color:var(--accent) }
#appearanceDlg { box-sizing:border-box;width:min(410px,calc(100vw - 24px));max-width:none;padding:18px;border-radius:10px;color:var(--ink);background:var(--paper);border:1px solid var(--line);box-shadow:0 15px 48px #080f1c33;font:14px var(--f-ui) }
#appearanceDlg::backdrop { background:rgba(9,17,28,.32) }
#appearanceDlg .jd-heading { display:flex;justify-content:space-between;align-items:center;font-size:16px }
#appearanceDlg fieldset { margin:12px 0 16px;padding:0;min-width:0;border:0;background:none }
#appearanceDlg legend { padding:0;margin:0 0 9px;color:var(--muted);font:500 13px var(--f-ui);letter-spacing:normal;text-transform:none }
.jd-options { display:flex;gap:6px;flex-wrap:wrap }
#appearanceDlg button { display:flex;align-items:center;justify-content:center;gap:7px;min-height:36px;flex:auto;background:var(--paper);color:var(--ink);font:500 12px var(--f-ui);padding:4px 8px;border:1px solid var(--line);border-radius:6px;cursor:pointer }
#appearanceDlg .jd-heading button { flex:none;border:none;width:34px;font-size:24px }
#appearanceDlg button:hover { background:var(--jd-hover) }
#appearanceDlg button[aria-pressed=true] { border-color:var(--accent);color:var(--accent);background:var(--accent-weak) }
#appearanceDlg .jd-tones button { flex:1 0 40% }
#appearanceDlg .btn { padding-inline:16px;margin-left:auto }
.jd-tones i { width:16px;height:16px;border-radius:50%;background:var(--day) }
:root[data-theme="dark"] .jd-tones i { background:var(--night) }
@media screen {
  body:has(#view-new:not([hidden])) { margin:0 }
  .wrap:has(> #view-new:not([hidden])) { padding-top:16px }
  .wrap:has(> #view-new:not([hidden])) header.top {
    position:relative;align-items:center;gap:12px;min-height:102px;padding:15px 18px 13px;
    background:var(--panel);border:1px solid var(--line);border-radius:12px;margin-bottom:16px
  }
  .wrap:has(> #view-new:not([hidden])) .crumbs { display:none }
  .wrap:has(> #view-new:not([hidden])) .brand h1 { font-size:23px;letter-spacing:-.7px;line-height:1.2;font-weight:650 }
  .wrap:has(> #view-new:not([hidden])) .top-right { gap:7px;position:relative;max-width:45% }
  .wrap:has(> #view-new:not([hidden])) .top-right .btn { font-size:12px;font-weight:600;min-height:35px;padding:0 11px;white-space:nowrap }
  .wrap:has(> #view-new:not([hidden])) .top-right #appearanceBtn { padding:0 }
  .wrap:has(> #view-new:not([hidden])) .jd-draft {
    display:flex;position:absolute;inset:0 33% 0 19%;color:var(--accent);pointer-events:none;
    background-image:linear-gradient(to right,var(--jd-grid) 1px,transparent 1px),linear-gradient(to bottom,var(--jd-grid) 1px,transparent 1px);
    background-size:18px 18px;mask-image:linear-gradient(90deg,transparent,black 17%,black 82%,transparent)
  }
  .jd-draft svg { height:100%;width:100%;max-height:105px }
  .launcher { grid-template-columns:clamp(280px,31.5%,370px) minmax(0,1fr);gap:14px }
  .launcher .pane { border-radius:9px;overflow:hidden }
  .launcher .pane-head { padding:13px;gap:10px }
  .pane-head h2 { font-size:14px;letter-spacing:-.2px;max-width:100%;overflow-wrap:anywhere }
  .pane-head input[type=search] { flex:1 1 124px;height:32px;font-size:12px;border-radius:6px;color:var(--ink);padding-left:29px;
    background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23798e9a' stroke-width='1.8'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3Cpath d='M13 13L18 18'/%3E%3C/svg%3E");
    background-position:9px 50%;background-size:14px;background-repeat:no-repeat }
  .pane-head input::placeholder { color:var(--muted);opacity:1 }
  .launcher .filters { padding:2px;gap:2px;background:var(--panel);border-radius:7px }
  .launcher .filters label { font-size:11.5px;line-height:1.3;border-radius:5px }
  .launcher .filters label:has(input:checked) { box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 22%,transparent) }
  .filters.regs .rc { margin-top:2px;opacity:1 }
  .filters.regs label.reg-gen { padding-block:6px }
  ul.norms { padding:0 6px 6px }
  .norms .ngrp { border-top:1px solid var(--line-soft);padding:2px 0 }
  .norms .ngrp:first-child { border:0 }
  .norms .ngrp .gt { gap:7px;font-size:11px;letter-spacing:.035em;padding:10px 7px;line-height:1.35 }
  .norms .ngrp .gc { font-size:11px }
  .norms .ngrp .gt[aria-expanded=true] { color:var(--ink) }
  .norms .ngrp .gt[aria-expanded=true] .chev { color:var(--accent) }
  .norms button[role=option] { font-size:13px;gap:4px 8px;padding:11px 9px;margin-bottom:2px }
  .norms .nt { grid-column:2/-1;font-size:12px;line-height:1.43 }
  .norms .cnt { font-size:11px }
  .norms button[aria-selected=true] { box-shadow:inset 3px 0 var(--accent) }
  .norms button[aria-selected=true] :is(.cnt,.ico) { color:var(--accent) }
  .norms button[aria-selected=true] .nt { color:var(--ink) }
  .norms .ico { width:12px;height:14px;border:1.4px solid currentColor;border-radius:2px;background:transparent!important;color:var(--muted);position:relative;align-self:start }
  .norms .ico:after { content:'';position:absolute;inset:0 2px 4px auto;width:3px;border:1px solid currentColor;border-top:none }
  .norms .ico:before { content:'';position:absolute;bottom:2px;left:0;right:0;border-top:1px solid }
  .tgroup { padding:0 9px 10px }
  .tgroup h4 { display:flex;align-items:center;gap:8px;letter-spacing:.08em;margin:0;padding:16px 7px 7px }
  .tgroup h4:before { content:'';width:15px;height:2px;background:var(--accent);flex:none }
  .task { position:relative;grid-template-columns:43px minmax(0,1fr) auto;min-height:59px;padding:9px;gap:3px 12px;font-size:13px;line-height:1.35 }
  .task + .task:before { content:'';position:absolute;left:64px;right:8px;top:0;border-top:1px solid var(--line-soft) }
  .task .tt { font-weight:550;align-self:end }
  .task .tc { font-size:11.5px;align-self:start }
  .task :is(.tt,.tc) { overflow-wrap:anywhere }
  .task .ti { color:var(--jd-blue) }
  .task .ti svg { width:100%;height:auto }
  .task .st.ready { background:none;font-size:11px;font-weight:550;padding:0;display:flex;align-items:center;gap:5px }
  .task .ready:before { content:'';width:5px;height:5px;border-radius:50%;background:currentColor }
  a.task:hover,.norms button:hover:not([aria-selected=true]) { background:var(--jd-hover) }
}
@media screen and (max-width:1060px) {
  .wrap:has(> #view-new:not([hidden])) .jd-draft { left:23%;right:40% }
  .launcher .pane-head { padding:10px;gap:7px }
  #task-q { order:3;flex-basis:100% }
  .launcher .pane-head { justify-content:space-between }
  .launcher .filters label { padding-inline:6px }
  .launcher .regs label { padding-inline:0 }
  .norms .ngrp .gc { display:none }
}
@media screen and (max-width:820px) {
  .launcher { grid-template-columns:minmax(0,1fr);gap:10px }
  .wrap:has(> #view-new:not([hidden])) { padding:10px }
  .wrap:has(> #view-new:not([hidden])) header.top { padding:13px;margin-bottom:10px }
  .wrap:has(> #view-new:not([hidden])) .jd-draft { inset:0 1% auto 45%;height:72px }
  .wrap:has(> #view-new:not([hidden])) .top-right { width:100%;max-width:100% }
  .wrap:has(> #view-new:not([hidden])) .top-right .btn { font-size:12px;padding:0 8px }
  .wrap:has(> #view-new:not([hidden])) .brand h1 { font-size:20px }
  .wrap:has(> #view-new:not([hidden])) .product { font-size:15px }
  #appearanceBtn { margin-left:auto }
  #normSwitch { display:flex;align-items:center;justify-content:space-between;text-align:left;width:100%;font:600 13px var(--f-ui);color:var(--accent);background:transparent;border:none;padding:12px;cursor:pointer }
  #normSwitch:after { content:'';width:7px;height:7px;transform:rotate(45deg);border:solid currentColor;border-width:0 1.5px 1.5px 0;margin:0 4px }
  #normSwitch[aria-expanded=true]:after { transform:rotate(225deg) }
  #normSwitch[aria-expanded=false] ~ * { display:none }
  .pane-head input[type=search] { font-size:16px;min-height:40px }
  .launcher .filters label { padding-block:8px }
  .tgroup { padding-inline:4px }
  .task { grid-template-columns:38px minmax(0,1fr) auto;gap:3px 9px }
}
@media screen and (max-width:510px) {
  .task { grid-template-columns:36px minmax(0,1fr) auto;padding:11px 7px;gap:4px 8px }
  .task .tt { grid-column:2/-1;font-size:12.5px }
  .task .st { grid-row:2;align-self:start;font-size:11px }
  .task + .task:before { left:51px }
  .launcher .filters label { font-size:11px;padding-inline:5px }
  .launcher .regs label { padding-inline:0 }
  .launcher .pane-head h2 { font-size:13px }
  .wrap:has(> #view-new:not([hidden])) .top-right { gap:5px }
  .wrap:has(> #view-new:not([hidden])) .top-right .btn { font-size:11.5px;padding-inline:6px }
  .wrap:has(> #view-new:not([hidden])) .pj-btn { max-width:calc(100% - 177px) }
}
@media (pointer:coarse) {
  #appearanceDlg button,#appearanceBtn,#normSwitch,.launcher .filters label { min-height:44px }
  .launcher .filters label { align-content:center }
  .wrap:has(> #view-new:not([hidden])) .top-right .btn { min-height:44px }
}
#jdMore { display:block;width:100%;border:0;border-top:1px solid var(--line-soft);background:var(--paper);font:550 13px var(--f-ui);padding:14px;color:var(--accent);cursor:pointer }
#jdMore:hover { background:var(--jd-hover) }
@media print { #appearanceBtn,#appearanceDlg,.jd-draft,#normSwitch { display:none!important } }
  `;
  document.head.append(rules);

  // The tower uses the characteristic rings and crossed braces of the login screen.
  document.querySelector('.brand .product').innerHTML = `
    <svg aria-hidden="true" width="24" height="32" viewBox="0 0 320 440" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round">
      <path d="M49 40 C85 137 89 256 30 400 M56 47L204 422 M127 63L283 402" stroke="var(--jd-blue)"/>
      <path d="M271 40 C235 137 231 256 290 400 M264 47L116 422 M193 63L37 402"/>
      <ellipse cx="160" cy="40" rx="111" ry="23"/><ellipse cx="160" cy="400" rx="130" ry="26"/>
    </svg><b>JDC<em>_CAD</em></b>`;

  const truss = document.createElement('div');
  truss.className = 'jd-draft';
  truss.setAttribute('aria-hidden', 'true');
  truss.innerHTML = `<svg viewBox="0 0 480 104" fill="none" stroke="currentColor" stroke-width=".92" stroke-linejoin="round">
    <defs>
      <g id="jd-girder">
        <path stroke-width="1.5" d="M0 59L40 32 80 28 120 26 160 25 200 26 240 28 280 32 320 59H0Z"/>
        <path d="M0 63H320 M40 32V59L80 28V59L120 26V59L160 25V59L200 26V59L240 28V59L280 32V59 M80 28L120 59 M160 25L200 59 M240 28L280 59"/>
        <g fill="var(--panel)">
          <circle cy="59" r="1.5"/><circle cx="40" cy="32" r="1.5"/><circle cx="80" cy="28" r="1.5"/><circle cx="120" cy="26" r="1.5"/>
          <circle cx="160" cy="25" r="1.5"/><circle cx="200" cy="26" r="1.5"/><circle cx="240" cy="28" r="1.5"/><circle cx="280" cy="32" r="1.5"/><circle cx="320" cy="59" r="1.5"/>
        </g>
      </g>
      <g id="jd-support">
        <path d="M-8 75L0 64 8 75Z M-14 76H14 M-9 76l-3 4m8-4-3 4m8-4-3 4m8-4-3 4m8-4-3 4"/>
        <path d="M0 10V96" opacity=".55" stroke-dasharray="4 3"/>
      </g>
    </defs>
    <g opacity=".43" stroke="var(--muted)" stroke-width=".65">
      <path d="M0 63H480 M0 59H480 M0 81H480 M46 8V87 M434 8V87"/>
      <path d="M240 3V90 M24 18H454" stroke-dasharray="8 3 1 3"/>
    </g>
    <g opacity=".38"><use href="#jd-girder" x="92" y="-8"/>
      <path d="M80 59l12-8 M120 32l12-8 M160 28l12-8 M200 26l12-8 M240 25l12-8 M280 26l12-8 M320 28l12-8 M360 32l12-8 M400 59l12-8"/>
      <path d="M80 59L132 24 M120 32L172 20 M160 28L212 18 M200 26L252 17 M240 25L292 18 M280 26L332 20 M320 28L372 24 M360 32L412 51"/>
    </g>
    <g opacity=".85"><use href="#jd-girder" x="80"/><use href="#jd-support" x="80"/><use href="#jd-support" x="400"/></g>
    <g stroke="var(--muted)" opacity=".74"><path d="M65 89H219 M261 89H417"/><path stroke-width="1.8" d="M76 93L84 85 M396 93L404 85"/></g>
    <text x="240" y="92.5" text-anchor="middle" fill="var(--muted)" stroke="none" font-family="Consolas,monospace" font-size="10">12 000</text>
  </svg>`;
  document.querySelector('header.top .brand').after(truss);

  get('libBtn').insertAdjacentHTML('afterend', `<button class="btn" type="button" id="appearanceBtn" aria-haspopup="dialog" aria-label="Цвет и тема" title="Цвет и тема">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8">
      <path d="M12 2a10 10 0 100 20c4 0 0-5 4-5h1c3 0 5-2 5-5A10 10 0 0012 2Z"/>
      <g fill="currentColor" stroke="none"><circle cx="6.8" cy="12" r="1.4"/><circle cx="9" cy="7.5" r="1.4"/><circle cx="14" cy="6.8" r="1.4"/><circle cx="17.5" cy="10.5" r="1.4"/></g>
    </svg></button>`);
  const dialog = document.createElement('dialog');
  dialog.id = 'appearanceDlg';
  dialog.setAttribute('aria-labelledby', 'appearanceTitle');
  dialog.innerHTML = `
    <div class="jd-heading"><strong id="appearanceTitle">Оформление</strong><button type="button" aria-label="Закрыть" data-close>×</button></div>
    <fieldset><legend>Тема</legend><div class="jd-options">
      ${Object.entries(themes).map(([id,label]) => `<button type="button" data-mode="${id}">${label}</button>`).join('')}
    </div></fieldset>
    <fieldset><legend>Цвет выделения</legend><div class="jd-options jd-tones">
      ${Object.entries(colors).map(([id,[label,a,b]]) => `<button type="button" data-tone="${id}"><i style="--day:${a};--night:${b}"></i>${label}</button>`).join('')}
    </div></fieldset>
    <fieldset id="jdQuickOptions"><legend>Рабочее пространство</legend>
      <label><input type="checkbox" id="quickEnabled"> Быстрые ссылки и избранное</label>
      <label><input type="checkbox" id="limitForms"> Выгружать неактивные формы · эксперимент</label>
    </fieldset>
    <button type="button" class="btn" data-close>Готово</button>`;
  document.body.append(dialog);
  const prefs = window.jdcMenuOptions?.();
  get('jdQuickOptions').hidden=!prefs;
  get('quickEnabled').checked=!!prefs?.quick;
  get('limitForms').checked=!!prefs?.limitForms;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let mode, tone;
  function paint() {
    const dark = mode === 'dark' || (mode === 'auto' && system.matches);
    // Exports already switch data-theme to light, and restore it afterwards.
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.tone = tone;
    const [,day,night,blue,ice] = colors[tone];
    for (const [k,v] of Object.entries({day,night,'blue-day':blue,ice})) root.style.setProperty('--jd-' + k, v);
    for (const b of dialog.querySelectorAll('[data-tone],[data-mode]')) {
      b.setAttribute('aria-pressed', String(b.dataset.tone === tone || b.dataset.mode === mode));
    }
  }
  function restore(value) {
    let prefs;
    try { prefs = JSON.parse(value); } catch {}
    mode = Object.hasOwn(themes, prefs?.mode) ? prefs.mode : 'auto';
    tone = Object.hasOwn(colors, prefs?.tone) ? prefs.tone : 'lagoon';
    paint();
  }
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  restore(saved);
  system.addEventListener('change', () => { if (mode === 'auto') paint(); });
  window.addEventListener('storage', e => { if (e.key === key) restore(e.newValue); });
  get('appearanceBtn').addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-close')) return dialog.close();
    if (btn.dataset.mode) mode = btn.dataset.mode;
    if (btn.dataset.tone) tone = btn.dataset.tone;
    paint();
    try { localStorage.setItem(key, JSON.stringify({mode,tone})); } catch {}
  });

  // Keep the entire catalog in the DOM. Search, filters and return navigation
  // must reveal every matching row even if the list was initially folded.
  const tasks = get('tasks');
  const more = document.createElement('button');
  more.id = 'jdMore';
  more.type = 'button';
  more.setAttribute('aria-controls', 'tasks');
  tasks.after(more);
  const expanded = new Set();
  function foldTasks() {
    const code = get('tasks-h').textContent;
    const limit = 10;
    const filtered = get('norm-q').value.trim() || get('task-q').value.trim() || !get('tf-all').checked;
    const rows = [...tasks.querySelectorAll('.task')];
    if (rows.slice(limit).some(row => row.classList.contains('was'))) expanded.add(code);
    const open = expanded.has(code);
    more.hidden = !!filtered || rows.length <= limit;
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'Свернуть' : 'Показать ещё';
    rows.forEach((row,i) => { row.hidden = !more.hidden && !open && i >= limit; });
    for (const group of tasks.querySelectorAll('.tgroup')) group.hidden = !group.querySelector('.task:not([hidden])');
  }
  more.addEventListener('click', () => {
    const code = get('tasks-h').textContent;
    if (expanded.has(code)) expanded.delete(code);
    else expanded.add(code);
    foldTasks();
    if (expanded.has(code)) tasks.querySelectorAll('.task')[10]?.focus({preventScroll:true});
    else more.scrollIntoView({block:'nearest'});
  });
  new MutationObserver(foldTasks).observe(tasks, {childList:true});
  foldTasks();
  // Preserve the actual catalog, including search across all standards.
  const pane = menu.querySelector('.pane');
  pane.insertAdjacentHTML('afterbegin', '<button type="button" id="normSwitch" aria-expanded="false" aria-controls="norms"></button>');
  const toggle = get('normSwitch');
  const label = () => { toggle.textContent = get('norm-q').value.trim() ? get('tasks-h').textContent : 'Норматив · ' + get('tasks-h').textContent; };
  label();
  new MutationObserver(label).observe(get('tasks-h'), {childList:true});
  toggle.addEventListener('click', () => toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true')));
  get('norms').addEventListener('click', event => {
    if (!event.target.closest('button[data-id]') || !toggle.offsetWidth) return;
    if (get('norm-q').value) {
      get('norm-q').value = '';
      get('norm-q').dispatchEvent(new Event('input'));
    }
    toggle.setAttribute('aria-expanded','false');
    toggle.focus();
  });
}
installJdcAppearance();
