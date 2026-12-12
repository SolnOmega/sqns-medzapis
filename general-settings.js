/* Общие настройки браузера. Здесь хранятся только адреса сервера. */
(function () {
  'use strict';
  const KEY = 'sqnsmz.serverAddresses';
  const labels = [['local', 'Локальный адрес сервера'], ['external', 'Внешний адрес сервера']];
  const css = `
  .sqnsmz-server-status{display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:8px;
    background:#e2e8f0;color:#475569;font-size:10px;font-weight:700;line-height:1.35;white-space:nowrap;letter-spacing:normal;text-transform:none}
  .sqnsmz-server-status::before{content:'';width:5px;height:5px;border-radius:50%;background:#64748b}
  .dp-h .sqnsmz-server-status{margin-left:auto}
  .hd small .sqnsmz-server-status{margin-left:6px;vertical-align:baseline}
  .dp-server label{display:block}
  .dp-server input{box-sizing:border-box}
  .dp-server .dp-hint{margin-left:0;margin-right:0}
  .dp-server button:disabled{opacity:.52;cursor:default}
  .dp-server [data-server-error]:empty{display:none}
  `;
  const statusHtml = '<span class="sqnsmz-server-status">Локальный режим</span>';

  function address(value) {
    const text = value.trim();
    if (!text) return '';
    const url = new URL(text);
    if (!/^https:\/\//i.test(text) || /[\s\\]/.test(text) || url.username || url.password ||
        url.href !== url.origin + '/') throw new Error('Invalid server address');
    return url.origin;
  }

  function savedAddresses() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
    catch { return {}; }
  }

  function render() {
    return '<div class="dp-h">Общие настройки' + statusHtml + '</div>' +
      '<form class="dp-f dp-server" data-server-form><div class="dp-fio">Сервер</div>' +
      labels.map(([key, label]) => '<label class="dp-l" for="sqnsmz-server-' + key + '">' + label + '</label>' +
        '<input id="sqnsmz-server-' + key + '" data-address="' + key + '" type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="255">').join('') +
      '<div class="dp-hint">Можно указать один адрес или оба. Локальный адрес используется первым.</div>' +
      '<div class="dp-hint">Вход по персональной ссылке появится после подключения сервера к пилоту.</div>' +
      '<div class="dp-note bad" role="alert" data-server-error></div>' +
      '<div class="dp-b"><button class="dp-no" type="button" data-server-back>Назад</button><span class="sp"></span>' +
      '<button class="dp-no" type="submit">Сохранить</button><button class="dp-ok" type="button" disabled>Подключить</button></div></form>';
  }

  function bind(panel, back, onSave) {
    const form = panel.querySelector('[data-server-form]');
    if (!form) return;
    const stored = savedAddresses();
    const fields = [...form.querySelectorAll('[data-address]')];
    const error = form.querySelector('[data-server-error]');
    for (const field of fields) {
      field.value = typeof stored[field.dataset.address] === 'string' ? stored[field.dataset.address] : '';
      field.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') event.stopPropagation();
      });
    }
    form.querySelector('[data-server-back]').onclick = back;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next = {};
      error.textContent = '';
      for (const field of fields) {
        try { next[field.dataset.address] = address(field.value); }
        catch {
          error.textContent = 'Укажите HTTPS-адрес без пути, например https://server.example:8444.';
          field.focus();
          return;
        }
      }
      try {
        if (next.local || next.external) localStorage.setItem(KEY, JSON.stringify(next));
        else localStorage.removeItem(KEY);
      } catch {
        error.textContent = 'Браузер не сохранил адреса. Проверьте доступ к локальному хранилищу.';
        return;
      }
      for (const field of fields) field.value = next[field.dataset.address];
      onSave();
    });
  }

  globalThis.SQNSMZ_GENERAL = { css, statusHtml, render, bind };
})();
