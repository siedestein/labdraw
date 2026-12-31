{
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  document.documentElement.classList.add('js');

  // Betriebssystem erkennen. Auf Handys und Tablets bleibt es offen.
  const ua = navigator.userAgent, touch = /Android|iPhone|iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
  const os = touch ? '' : /Windows/.test(ua) ? 'windows' : /Mac/.test(ua) ? 'mac' : /Linux|X11/.test(ua) ? 'linux' : '';

  const zeige = (id) => {
    $$('.wahl button').forEach((b) => { const an = b.dataset.os === id; b.setAttribute('aria-selected', an); b.tabIndex = an ? 0 : -1; });
    $$('.anleitung').forEach((a) => { a.hidden = a.dataset.os !== id; });
  };
  $$('.wahl button').forEach((b, i, alle) => {
    b.addEventListener('click', () => zeige(b.dataset.os));
    b.addEventListener('keydown', (e) => {
      const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (n) { const z = alle[(i + n + alle.length) % alle.length]; zeige(z.dataset.os); z.focus(); }
    });
  });
  $('.wahl').hidden = false;
  zeige(os || 'mac');

  if (os) $(`.sys[data-os=${os}]`).classList.add('meins');
  if (os === 'windows') { const k = $('#haupt'); k.href = $('.sys[data-os=windows] .knopf').href; k.querySelector('span').textContent = k.dataset.windows; }
  if (touch) $('#handy').hidden = false;
  $$('.sys .knopf').forEach((k) => k.addEventListener('click', () => zeige(k.closest('.sys').dataset.os)));

  // Das Impressum ist zugeklappt und öffnet sich, sobald jemand auf einen Link dorthin klickt.
  const auf = () => { $('#impressum details').open = true; };
  const beiAdresse = () => { if (location.hash === '#impressum') { auf(); $('#impressum').scrollIntoView(); } };
  $$('a[href="#impressum"]').forEach((a) => a.addEventListener('click', auf));
  window.addEventListener('hashchange', beiAdresse);
  beiAdresse();

  // Vorschau: Solange die Adresse des Projekts fehlt, führt kein Knopf ins Leere.
  if (document.body.dataset.vorschau) $$('a[href*="VORSCHAU"]').forEach((k) => k.addEventListener('click', (e) => {
    e.preventDefault(); const m = $('#vorschau'); m.hidden = false; m.scrollIntoView({ block: 'center' });
  }));
}
