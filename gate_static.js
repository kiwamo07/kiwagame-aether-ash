(() => {
  'use strict';
  const EXPECTED_HASH = "f96bc28872c045779af726c960c93cbc0eec3bf4ba8f2728a888050bc47a84b9";
  const STORE_KEY = 'kiwagame_beta_hash_v1';

  // Hide document immediately until invite key is checked
  document.documentElement.style.visibility = 'hidden';

  async function sha256Hex(str) {
    const buf = new TextEncoder().encode(str);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function renderGate(invalid) {
    document.documentElement.style.visibility = 'visible';
    const render = () => {
      document.title = "Legacy of the Ancients" + ' | Закрытый доступ';
      document.body.innerHTML = '';
      document.body.style.cssText = 'margin:0;min-height:100vh;background:#161412;color:#eae2d3;font-family:"Liberation Sans",Tahoma,sans-serif;display:grid;place-items:center;padding:20px;';
      const box = document.createElement('main');
      box.style.cssText = 'width:min(480px,100%);background:#1d1a17;border:1px solid #4a4137;padding:28px 24px;';
      box.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;">
          <div style="width:30px;height:30px;border:1px solid #c7a25a;display:grid;place-items:center;font-family:Georgia,serif;font-weight:700;color:#c7a25a;background:#161412;">Æ</div>
          <div style="font-family:monospace;font-size:11px;letter-spacing:1.4px;color:#c7a25a;">ЗАКРЫТЫЙ ДОСТУП v1.1</div>
        </div>
        <h1 style="font-family:Georgia,serif;font-size:26px;color:#f4ecdd;margin:0 0 10px;">Legacy of the Ancients</h1>
        <p style="color:#a09587;font-size:14.5px;margin:0 0 18px;line-height:1.6;">Сайт игры Legacy of the Ancients v1.1 пока открыт только по пригласительной ссылке. Введи ключ доступа или перейди по полной ссылке от автора.</p>
        ${invalid ? '<div style="background:#2d1c1a;border:1px solid #b84a39;color:#e6a196;padding:8px 12px;font-family:monospace;font-size:12.5px;margin-bottom:16px;">Неверный ключ доступа.</div>' : ''}
        <form id="staticGateForm" style="display:grid;gap:10px;">
          <label for="staticInviteInput" style="font-family:monospace;font-size:12px;color:#a09587;">Код доступа (из пригласительной ссылки)</label>
          <input id="staticInviteInput" type="password" autocomplete="off" required placeholder="Введи ключ доступа..." style="width:100%;padding:10px 12px;background:#141210;border:1px solid #4a4137;color:#eae2d3;font-family:monospace;font-size:14px;" />
          <button type="submit" style="padding:11px 16px;background:#c85e2b;border:1px solid #c85e2b;color:#fff8ee;font-weight:700;font-size:14px;cursor:pointer;">Войти на сайт</button>
        </form>
      `;
      document.body.appendChild(box);
      document.getElementById('staticGateForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = document.getElementById('staticInviteInput').value.trim();
        const h = await sha256Hex(val);
        if (h === EXPECTED_HASH) {
          try { localStorage.setItem(STORE_KEY, h); } catch (_) {}
          location.reload();
        } else {
          renderGate(true);
        }
      });
    };
    if (document.body) render();
    else document.addEventListener('DOMContentLoaded', render);
  }

  async function init() {
    const params = new URLSearchParams(location.search);
    const paramKey = (params.get('invite') || '').trim();
    if (paramKey) {
      const h = await sha256Hex(paramKey);
      if (h === EXPECTED_HASH) {
        try { localStorage.setItem(STORE_KEY, h); } catch (_) {}
        params.delete('invite');
        const clean = location.pathname + (params.toString() ? '?' + params.toString() : '') + location.hash;
        history.replaceState(null, '', clean);
        document.documentElement.style.visibility = 'visible';
        return;
      }
      renderGate(true);
      return;
    }

    let saved = '';
    try { saved = localStorage.getItem(STORE_KEY) || ''; } catch (_) {}
    if (saved === EXPECTED_HASH) {
      document.documentElement.style.visibility = 'visible';
      return;
    }
    renderGate(false);
  }

  init();
})();
