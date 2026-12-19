(() => {
  'use strict';

  // Notice bar
  const noticeEl = document.getElementById('statusNotice');
  let noticeTimer = null;
  function showNotice(msg) {
    if (!noticeEl) return;
    noticeEl.textContent = msg;
    noticeEl.classList.add('show');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => noticeEl.classList.remove('show'), 2400);
  }

  // 3-section page navigation (Home / 3D Game / 2D Game)
  const pageViews = document.querySelectorAll('.page-view');
  const navPages = document.querySelectorAll('.nav-page');

  function resolvePageFromHash(hash) {
    const clean = (hash || '').replace(/^#/, '').toLowerCase();
    if (clean === 'game-3d' || clean === 'download' || clean === 'world') return 'game-3d';
    if (clean === 'game-2d' || clean === 'roguelike') return 'game-2d';
    return 'home';
  }

  function setActivePage(page, options = {}) {
    const target = page === 'game-3d' || page === 'game-2d' ? page : 'home';
    pageViews.forEach((view) => {
      view.classList.toggle('active', view.getAttribute('data-page') === target);
    });
    navPages.forEach((link) => {
      const isActive = link.getAttribute('data-page-link') === target;
      link.classList.toggle('active', isActive);
      if (isActive) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (options.pushHash) {
      const desired = '#' + target;
      if (location.hash !== desired) {
        try {
          history.pushState(null, '', desired);
        } catch (_) {
          location.hash = target;
        }
      }
    }
    if (options.scrollTop) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  document.querySelectorAll('[data-page-link]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const target = el.getAttribute('data-page-link');
      setActivePage(target, { pushHash: true, scrollTop: true });
    });
  });

  window.addEventListener('hashchange', () => {
    setActivePage(resolvePageFromHash(location.hash), { pushHash: false, scrollTop: true });
  });
  window.addEventListener('popstate', () => {
    setActivePage(resolvePageFromHash(location.hash), { pushHash: false, scrollTop: false });
  });

  setActivePage(resolvePageFromHash(location.hash), { pushHash: false, scrollTop: false });

  // Legal modals: Oferta, Privacy Policy & Android Info
  const legalModal = document.getElementById('legalModal');
  const legalBackdrop = document.getElementById('legalBackdrop');
  const legalCloseBtn = document.getElementById('legalCloseBtn');
  const legalTitle = document.getElementById('legalTitle');
  const legalBody = document.getElementById('legalBody');

  const LEGAL_DOCS = {
    oferta: {
      title: 'Условия использования (Оферта)',
      html: `
        <p>Настоящие условия регулируют порядок бесплатного скачивания и запуска игр портала <strong>KIwagame</strong>: <strong>Legacy of the Ancients v1.1</strong> (3D) и <strong>Пепел Покаяния</strong> (2D).</p>
        <h4>1. Лицензия на использование</h4>
        <p>Автор предоставляет пользователю бесплатное неисключительное право скачивать, распаковывать и запускать игры на личных устройствах исключительно для некоммерческого личного использования.</p>
        <h4>2. Статус сборок</h4>
        <p>Программное обеспечение предоставляется по принципу «как есть» (as is). В тестовых версиях возможны изменения баланса, форматов сохранений и механик между обновлениями.</p>
        <h4>3. Интеллектуальная собственность</h4>
        <p>Исходный код, тексты, игровая википедия, механики и оформление проектов KIwagame принадлежат автору. Распространение модифицированных сборок от имени автора без согласия запрещено.</p>
      `
    },
    privacy: {
      title: 'Политика обработки данных',
      html: `
        <p>Сайт и игры портала <strong>KIwagame</strong> работают без регистрации и сторонних рекламных трекеров.</p>
        <h4>1. Какие данные не собираются</h4>
        <p>Мы не запрашиваем учётные записи, электронную почту, номер телефона или платёжные реквизиты. В играх отсутствует телеметрия и отправка сохранений на внешние серверы.</p>
        <h4>2. Локальное хранение в браузере</h4>
        <p>Браузер сохраняет в <code>localStorage</code> только рекорды 2D-игры «Пепел Покаяния», счётчик загрузок и тему оформления википедии. Эти данные можно очистить в настройках браузера в любой момент.</p>
        <h4>3. Статистика скачиваний</h4>
        <p>При нажатии на кнопку скачивания локальный сервер увеличивает обезличенный числовой счётчик загрузок (без привязки к личности пользователя).</p>
      `
    },
    android: {
      title: 'Установка и управление на Android',
      html: `
        <p><strong>LegacyOfTheAncients-v1.1-android.apk</strong> — готовый подписанный установщик (ARM64, Android 8.0–15, APK Signature v2/v3) со встроенной графикой, шрифтами, сенсорным управлением и сохранениями во внутреннюю память телефона.</p>
        <h4>Как установить на смартфон</h4>
        <p>1. Нажми <strong>«Скачать APK»</strong> на телефоне или перекинь файл с ПК.<br />
        2. Открой <code>LegacyOfTheAncients-v1.1-android.apk</code> в браузере или файловом менеджере.<br />
        3. Если Android попросит разрешение на установку из неизвестных источников — разреши для браузера/проводника и нажми <strong>«Установить»</strong>.<br />
        4. Игра запускается сразу в альбомной ориентации с иконкой <strong>Legacy of the Ancients</strong>.</p>
        <h4>Управление на экране смартфона</h4>
        <p>Левая нижняя зона: виртуальный стик движения (удерживай до края для спринта). Правая зона экрана: плавный поворот 3D-камеры свайпом. Справа снизу: кнопки <strong>АТАКА</strong>, <strong>ДОБЫЧА</strong> (можно зажать для автодобычи руды), <strong>ПРЫЖОК</strong>, <strong>КУВЫРОК</strong> и <strong>СКИЛЛ</strong>. Справа сверху: <strong>ИНВ</strong>, <strong>КАРТА</strong>, <strong>НАВЫКИ</strong> и <strong>ПАУЗА</strong>.</p>
      `
    }
  };

  function openLegal(key) {
    const doc = LEGAL_DOCS[key];
    if (!doc || !legalModal) return;
    legalTitle.textContent = doc.title;
    legalBody.innerHTML = doc.html;
    legalModal.classList.remove('hidden');
  }

  function closeLegal() {
    if (legalModal) legalModal.classList.add('hidden');
  }

  document.querySelectorAll('[data-legal]').forEach((btn) => {
    btn.addEventListener('click', () => openLegal(btn.getAttribute('data-legal')));
  });
  if (legalCloseBtn) legalCloseBtn.addEventListener('click', closeLegal);
  if (legalBackdrop) legalBackdrop.addEventListener('click', closeLegal);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && legalModal && !legalModal.classList.contains('hidden')) closeLegal();
  });

  // Load live stats & resolve inline skeletons
  const DL_KEY = 'legacy_ancients_downloads';
  const dlCounterEl = document.getElementById('dlCounter');
  const heroWinSize = document.getElementById('heroWinSize');
  const heroLinuxSize = document.getElementById('heroLinuxSize');
  const winSize = document.getElementById('winSize');
  const linuxSize = document.getElementById('linuxSize');
  const zip2dSize = document.getElementById('zip2dSize');
  const lanUrlEl = document.getElementById('lanUrl');
  const apkDownloadLink = document.getElementById('apkDownloadLink');
  const apkSizeCell = document.getElementById('apkSizeCell');
  const apkSubNote = document.getElementById('apkSubNote');
  const copyLanBtn = document.getElementById('copyLanBtn');

  let count = Number(localStorage.getItem(DL_KEY)) || 0;

  function resolveSkeletons(info) {
    if (info) {
      if (typeof info.downloads === 'number') count = info.downloads;
      if (info.alpha_size) {
        if (heroWinSize) heroWinSize.textContent = info.alpha_size;
        if (winSize) winSize.textContent = info.alpha_size;
      }
      if (info.linux_size) {
        if (heroLinuxSize) heroLinuxSize.textContent = info.linux_size;
        if (linuxSize) linuxSize.textContent = info.linux_size;
      }
      if (info.zip2d_size && zip2dSize) {
        zip2dSize.textContent = info.zip2d_size;
      }
      if (info.lan_url && lanUrlEl) lanUrlEl.textContent = info.lan_url;
      if (info.has_apk) {
        if (apkDownloadLink) apkDownloadLink.classList.remove('hidden');
        if (apkSizeCell && info.apk_size) apkSizeCell.textContent = info.apk_size;
        if (apkSubNote) apkSubNote.textContent = 'Подписан v2/v3, выровнен zipalign, устанавливается напрямую на телефон';
      }
    } else if (lanUrlEl) {
      lanUrlEl.textContent = location.origin && location.origin !== 'null' ? location.origin + location.pathname : location.href;
    }

    if (dlCounterEl) dlCounterEl.textContent = String(count);
    document.querySelectorAll('.skeleton-inline').forEach((el) => el.classList.add('loaded'));
  }

  fetch('./api/info')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => resolveSkeletons(info))
    .catch(() => resolveSkeletons(null));

  // Track downloads
  document.querySelectorAll('.dl-track').forEach((link) => {
    link.addEventListener('click', () => {
      count += 1;
      if (dlCounterEl) dlCounterEl.textContent = String(count);
      try { localStorage.setItem(DL_KEY, String(count)); } catch (_) {}
      const build = link.getAttribute('data-build') || 'alpha';
      fetch('./api/download?build=' + encodeURIComponent(build), { method: 'POST' }).catch(() => {});
      showNotice('Загрузка архива началась.');
    });
  });

  // Copy site URL
  if (copyLanBtn && lanUrlEl) {
    copyLanBtn.addEventListener('click', async () => {
      const url = lanUrlEl.textContent.trim();
      try {
        await navigator.clipboard.writeText(url);
        showNotice('Адрес скопирован в буфер обмена.');
      } catch (_) {
        showNotice('Адрес: ' + url);
      }
    });
  }
})();
