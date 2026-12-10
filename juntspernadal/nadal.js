/* Junts per Nadal (creatuap.com/juntspernadal) — app estàtica. Tota la lògica sensible és a l'edge function "nadal".
   Enllaços:  ?g=<admin>  panell de l'organitzador (privat)
              ?j=<join>   enllaç per apuntar-se (es comparteix amb la família)
              ?p=<token>  pàgina personal de cada participant (el seu Amic Invisible / la seva resposta) */
(function () {
  'use strict';
  var API = CREATUAPP_CONFIG.supabaseUrl + '/functions/v1/nadal';
  var app = document.getElementById('app');
  var Q = new URLSearchParams(location.search);
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MIN = 3;
  var BASE = location.origin + location.pathname;

  var ERR = {
    not_found: "No hem trobat aquest enllaç. Revisa que estigui sencer.", locked: "El sorteig ja s'ha fet o enviat: ja no es poden fer canvis 🔒",
    too_few: 'Calen com a mínim ' + MIN + ' participants per fer el sorteig.', not_drawn: 'Primer cal fer el sorteig.',
    not_verified: "Abans d'enviar, confirma el teu correu amb l'enllaç que t'hem enviat.", too_many: 'Massa intents seguits. Espera una estona.',
    wait: 'Espera un minut abans de tornar-ho a enviar.', email_cap: "Aquest grup ja ha enviat el màxim de correus permès.",
    bad_email: 'El correu no sembla vàlid.', bad_name: 'Falta el nom.', bad_organizer: "Falta el nom de qui organitza.",
    bad_date: 'Revisa la data.', bad_time: "L'hora no és vàlida.", bad_budget: 'El pressupost ha de ser un número (per exemple, 20).',
    duplicate: 'Ja hi ha algú altre amb aquest nom o correu.', not_joined: 'No hi ha ningú apuntat amb aquest correu en aquest grup.',
    wait_link: "Ja t'hem enviat l'enllaç fa poc. Mira el correu (també el correu brossa) o espera 10 minuts.", closed: "Les inscripcions estan tancades. Parla amb l'organitzador.",
    changed: 'La llista ha canviat mentre sortejàvem. Torna-ho a provar.', bad_rsvp: 'Tria si vindràs.',
    too_soon: "Tria una hora com a mínim d'aquí a 2 minuts.",
    server: 'Ha fallat alguna cosa al servidor. Torna-ho a provar.', network: "Sense connexió. Revisa Internet i torna-ho a provar."
  };

  // ---------- utilitats ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function call(action, data) {
    var body = Object.assign({ action: action, origin: location.origin }, data || {});
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .catch(function () { throw { code: 'network' }; })
      .then(function (r) { return r.json().catch(function () { return { error: 'server' }; }); })
      .then(function (j) { if (j && j.error) throw { code: j.error, message: j.message }; return j; });
  }
  function errText(e) { return (e && e.message) || ERR[e && e.code] || ERR.server; }
  function toast(msg, ok) {
    var host = document.querySelector('.toast-host'), el = document.createElement('div');
    el.className = 'flash ' + (ok === false ? 'flash-error' : 'flash-success');
    el.innerHTML = '<span>' + esc(msg) + '</span><button type="button" class="flash-x" aria-label="Tancar">×</button>';
    host.appendChild(el);
    var close = function () { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 300); };
    el.querySelector('button').onclick = close;
    setTimeout(close, ok === false ? 9000 : 5000);
  }
  var MONTHS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
  var DAYS = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];
  function dataCat(iso) {
    if (!iso) return '';
    var p = iso.slice(0, 10).split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2])), m = MONTHS[p[1] - 1];
    return DAYS[d.getUTCDay()] + ', ' + p[2] + ' ' + (/^[aeiou]/.test(m) ? "d'" : 'de ') + m + ' de ' + p[0];
  }
  // Data i hora d'un instant (ISO) en hora local, en català: "dijous, 24 de desembre de 2026, a les 20:00"
  function pad(n) { return ('0' + n).slice(-2); }
  function localIso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dateTimeCat(iso) { var d = new Date(iso); return dataCat(localIso(d)) + ', a les ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function toLocalInput(d) { return localIso(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  var SCHED_ERR = { too_few: 'no hi havia prou gent apuntada (calen ' + MIN + ' persones)', not_verified: 'el teu correu no estava confirmat', email_cap: "s'havia arribat al màxim de correus", changed: 'la llista va canviar durant el sorteig' };
  function whenText(g) { return !g.event_date ? '' : dataCat(g.event_date) + (g.event_time ? ', a les ' + g.event_time : ''); }
  function hhmm(iso) { if (!iso) return ''; var d = new Date(iso); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function firstName(n) { return String(n || '').trim().split(/\s+/)[0]; }
  function formData(form) { return Object.fromEntries(new FormData(form)); }
  function busy(btn, on, txt) { if (!btn) return; if (on) { btn.dataset.t = btn.innerHTML; btn.disabled = true; if (txt) btn.textContent = txt; } else { btn.disabled = false; if (btn.dataset.t) btn.innerHTML = btn.dataset.t; } }
  function copyText(text, btn) {
    var done = function () { var t = btn.innerHTML; btn.textContent = 'Copiat ✓'; setTimeout(function () { btn.innerHTML = t; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { prompt('Copia aquest enllaç:', text); });
    else prompt('Copia aquest enllaç:', text);
  }
  var EMAIL = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

  // Memòria local: grups que has creat i on t'has apuntat (per no perdre els enllaços).
  function load(key) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch (e) { return []; } }
  function save(key, item, idKey) {
    var list = load(key).filter(function (x) { return x[idKey] !== item[idKey]; });
    list.unshift(Object.assign({ at: Date.now() }, item));
    try { localStorage.setItem(key, JSON.stringify(list.slice(0, 30))); } catch (e) { /* mode privat */ }
  }
  function forget(key, idKey, id) { try { localStorage.setItem(key, JSON.stringify(load(key).filter(function (x) { return x[idKey] !== id; }))); } catch (e) { } }

  // ---------- il·lustracions ----------
  function giftSvg(size, ribbon, box) {
    ribbon = ribbon || 'var(--gold)'; box = box || 'var(--red)';
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="26" width="48" height="32" rx="4" fill="' + box + '"/><rect x="5" y="18" width="54" height="11" rx="3" fill="' + box + '" style="filter:brightness(1.12)"/><rect x="28" y="18" width="8" height="40" fill="' + ribbon + '"/><path d="M32 18 C24 6 12 10 18 16 C21 19 28 18 32 18 Z" fill="' + ribbon + '"/><path d="M32 18 C40 6 52 10 46 16 C43 19 36 18 32 18 Z" fill="' + ribbon + '"/></svg>';
  }
  function treeSvg() {
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6 L46 28 H39 L50 44 H14 L25 28 H18 Z" fill="#2f8a5f" stroke="#d4a64a" stroke-width="1.5" stroke-linejoin="round"/><rect x="29" y="44" width="6" height="8" fill="#7a4a2a"/><circle cx="27" cy="34" r="2" fill="#b3202a"/><circle cx="37" cy="38" r="2" fill="#d4a64a"/><circle cx="32" cy="24" r="1.8" fill="#fbf5e9"/></svg>';
  }
  function postal(inner, opts) {
    opts = opts || {};
    var stamp = opts.stamp ? '<div class="stamp" aria-hidden="true"><div class="stamp-in">' + treeSvg() + '<span>NADAL</span></div></div>' +
      '<div class="postmark" aria-hidden="true">' + esc(opts.postmark || 'Junts per Nadal') + '<br>' + new Date().getFullYear() + '</div>' : '';
    return '<div class="postal ' + (opts.stamp ? 'has-stamp ' : '') + (opts.cls || '') + '"' + (opts.id ? ' id="' + opts.id + '"' : '') + '><div class="postal-in">' + stamp + inner + '</div></div>';
  }
  function factsHtml(g) {
    var amic = g.kind === 'amic';
    var f = [g.budget && ['💶', amic ? 'Pressupost del regal' : 'Cost aproximat', g.budget + ' €'], whenText(g) && ['📅', amic ? "Intercanvi de regals" : 'Quan', whenText(g)], g.location && ['📍', 'Lloc', g.location]].filter(Boolean);
    return f.length ? '<ul class="facts">' + f.map(function (x) { return '<li><span>' + x[0] + '</span> ' + esc(x[1]) + ': <strong>' + esc(x[2]) + '</strong></li>'; }).join('') + '</ul>' : '';
  }
  // Suggeriments de regal (opcional, fins a 3)
  function wishInputs(list, budget) {
    list = list || [];
    return '<div class="wishes-box"><h3>🎁 Què t\'agradaria rebre? <small>(opcional)</small></h3>' +
      '<p class="hint" style="text-align:left;margin:0 0 10px">Fins a 3 idees que càpiguen ' + (budget ? 'als <strong>' + esc(budget) + ' €</strong> del pressupost' : 'al pressupost') +
      '. Ho veurà només qui et faci el regal. (Una PS5 amb el GTA potser no hi cap 😅)</p>' +
      [0, 1, 2].map(function (i) {
        return '<input class="wish-in" name="wish' + i + '" maxlength="100" value="' + esc(list[i] || '') + '" placeholder="' + ['Ex: Un llibre de cuina italiana', 'Ex: Mitjons divertits 🧦', 'Ex: Una tassa per al cafè'][i] + '">';
      }).join('') + '</div>';
  }
  function readWishes(d) {
    var w = [d.wish0, d.wish1, d.wish2].map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    delete d.wish0; delete d.wish1; delete d.wish2;
    return w;
  }
  function receiverWishesHtml(name, list) {
    return '<div class="wishes-got">' + (list && list.length
      ? '<p><strong>💡 A ' + esc(firstName(name)) + ' li faria il·lusió:</strong></p><ul>' + list.map(function (w) { return '<li>🎁 ' + esc(w) + '</li>'; }).join('') + '</ul><p class="hint">Són només idees: tria\'n una o sorprèn-lo/la amb una altra cosa.</p>'
      : '<p>💡 ' + esc(firstName(name)) + ' no ha deixat cap suggeriment: sorprèn-lo/la! ✨</p>') + '</div>';
  }
  // Compte enrere fins al sorteig programat
  function countdownHtml(g) {
    if (g.kind !== 'amic' || !g.scheduled_at || g.status === 'enviat') return '';
    return '<div class="countdown" data-at="' + esc(g.scheduled_at) + '"><p class="cd-title">⏳ Falta poc per saber a qui t\'ha tocat!</p>' +
      '<div class="cd-boxes">' + [['d', 'dies'], ['h', 'hores'], ['m', 'minuts'], ['s', 'segons']].map(function (u) {
        return '<div class="cd-box"><b data-u="' + u[0] + '">–</b><span>' + u[1] + '</span></div>'; }).join('') + '</div>' +
      '<p class="cd-when">Els noms s\'envien el ' + esc(dateTimeCat(g.scheduled_at)) + '</p></div>';
  }
  function tickCountdowns() {
    document.querySelectorAll('.countdown').forEach(function (el) {
      var left = Math.max(0, Date.parse(el.dataset.at) - Date.now()), sec = Math.floor(left / 1000);
      if (!left) { el.classList.add('cd-done'); el.querySelector('.cd-title').textContent = '🎅 Ja és l\'hora! Revisa el correu (pot trigar un parell de minuts) o torna a carregar aquesta pàgina.'; return; }
      var v = { d: Math.floor(sec / 86400), h: Math.floor(sec % 86400 / 3600), m: Math.floor(sec % 3600 / 60), s: sec % 60 };
      el.querySelectorAll('[data-u]').forEach(function (b) { var n = v[b.dataset.u]; b.textContent = b.dataset.u === 'd' ? n : pad(n); });
    });
  }
  setInterval(tickCountdowns, 1000);
  function msgHtml(g) { return g.message ? '<blockquote class="org-msg"><p>' + esc(g.message).replace(/\n/g, '<br>') + '</p><footer>— ' + esc(g.organizer) + '</footer></blockquote>' : ''; }
  function notFound(e) {
    app.innerHTML = '<section class="narrow">' + postal('<div class="page-head" style="color:var(--ink)">' + giftSvg(80) + '<h1>No hem trobat aquest enllaç</h1><p>' + esc(errText(e)) + '</p><a class="btn btn-gold" href="./">Tornar a l\'inici</a></div>', {}) + '</section>';
  }

  // Bosc d'avets al fons (tres capes, amb neu a les puntes).
  function forest() {
    var host = document.getElementById('forest'); if (!host) return;
    var seed = 7; function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    function layer(y, count, hMin, hMax, color, snow) {
      var s = '';
      for (var i = 0; i < count; i++) {
        var x = (i + rnd() * 0.8) * (1000 / count), h = hMin + rnd() * (hMax - hMin), w = h * 0.42, b = y + rnd() * 10;
        s += '<path d="M' + x + ' ' + (b - h) + ' L' + (x + w * 0.55) + ' ' + (b - h * 0.55) + ' H' + (x + w * 0.3) + ' L' + (x + w) + ' ' + b + ' H' + (x - w) + ' L' + (x - w * 0.3) + ' ' + (b - h * 0.55) + ' H' + (x - w * 0.55) + ' Z" fill="' + color + '"/>';
        if (snow) s += '<path d="M' + x + ' ' + (b - h) + ' L' + (x + w * 0.2) + ' ' + (b - h * 0.84) + ' L' + x + ' ' + (b - h * 0.88) + ' L' + (x - w * 0.2) + ' ' + (b - h * 0.84) + ' Z" fill="#eef5f0" opacity=".85"/>';
      }
      return s;
    }
    host.innerHTML = '<svg viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice">' +
      '<path d="M0 190 Q250 140 500 175 T1000 160 V300 H0Z" fill="#164a37" opacity=".55"/>' + layer(200, 34, 50, 90, '#174f3a', false) +
      '<path d="M0 235 Q300 200 600 230 T1000 220 V300 H0Z" fill="#0d3527"/>' + layer(250, 22, 80, 140, '#0b2f22', true) +
      layer(305, 12, 130, 200, '#071f17', true) +
      '<path d="M0 285 Q250 268 500 282 T1000 276 V300 H0Z" fill="#eef5f0" opacity=".9"/></svg>';
  }
  function snow() {
    var canvas = document.getElementById('snow'); if (!canvas || reduce) return;
    var ctx = canvas.getContext('2d'), flakes = [], W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    function nf(any) { return { x: Math.random() * W, y: any ? Math.random() * H : -10, r: Math.random() * 2.4 + 0.8, s: Math.random() * 0.5 + 0.25, w: Math.random() * 6.3, o: Math.random() * 0.5 + 0.35 }; }
    function resize() { W = innerWidth; H = innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); var t = Math.round(Math.min(110, W * H / 14000)); while (flakes.length < t) flakes.push(nf(true)); flakes.length = t; }
    function tick() { ctx.clearRect(0, 0, W, H); for (var i = 0; i < flakes.length; i++) { var f = flakes[i]; f.y += f.s + f.r * 0.12; f.w += 0.01; f.x += Math.sin(f.w) * 0.35; if (f.y > H + 10) flakes[i] = f = nf(false); ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fillStyle = 'rgba(255,255,255,' + f.o + ')'; ctx.fill(); } requestAnimationFrame(tick); }
    addEventListener('resize', resize); resize(); requestAnimationFrame(tick);
  }

  // ======================================================================
  // INICI
  // ======================================================================
  function viewHome() {
    var mine = load('nadal:mine'), joined = load('nadal:joined');
    app.innerHTML =
      '<section class="hero"><div class="hero-text reveal">' +
      '<p class="eyebrow">⭐ Amic Invisible · Esdeveniments</p>' +
      '<h1>Aquest Nadal, la màgia la fem entre tots</h1>' +
      '<p class="lead">Organitza el teu Amic Invisible i prepara una celebració inoblidable</p>' +
      '<div class="hero-cta"><a class="btn btn-gold btn-lg" href="#apartats">Començar ⭐</a><a class="btn btn-ghost btn-lg" href="#com-funciona">Com funciona?</a></div>' +
      '<ul class="trust"><li>🔗 Un enllaç i cadascú s\'apunta sol</li><li>🔒 Sorteig 100% secret</li><li>📱 Funciona al mòbil</li></ul>' +
      '</div><div class="hero-visual reveal" style="--d:.15s">' + heroSvg() + '</div></section>' +

      '<section class="sections" id="apartats">' +
      postal('<p class="eyebrow">🎁 Apartat 1</p><h2>Amic Invisible</h2>' +
        '<p class="desc">Comparteix un enllaç: cadascú s\'apunta amb el seu nom i correu. Quan hi sigueu tots, fas el sorteig i cadascú rep un correu només amb la persona a qui ha de regalar.</p>' +
        '<a class="chip chip-main" href="./?crear=amic"><span class="ci">🎁</span>Crear un Amic Invisible</a>',
        { cls: 'section-card reveal', stamp: true, postmark: 'Amic Invisible' }) +
      postal('<p class="eyebrow">🥂 Apartat 2</p><h2>Esdeveniments</h2>' +
        '<p class="desc">Crea el sopar, el dinar o la festa i comparteix l\'enllaç d\'invitació. Cadascú s\'apunta i diu si vindrà, amb quantes persones i si té al·lèrgies.</p>' +
        '<a class="chip chip-main green" href="./?crear=event"><span class="ci">🎄</span>Crear un esdeveniment</a>',
        { cls: 'section-card reveal', stamp: true, postmark: 'Invitació' }) +
      '</section>' +

      (mine.length ? '<section class="have-link">' + postal('<h3>🔑 Els grups que organitzes</h3><ul class="rsvp-list">' + mine.map(function (x) {
        return '<li><span>' + (x.kind === 'event' ? '🥂' : '🎁') + '</span><a href="./?g=' + encodeURIComponent(x.g) + '"><strong>' + esc(x.name) + '</strong></a></li>';
      }).join('') + '</ul>', {}) + '</section>' : '') +
      (joined.length ? '<section class="have-link">' + postal('<h3>📌 On t\'has apuntat</h3><ul class="rsvp-list">' + joined.map(function (x) {
        return '<li><span>' + (x.kind === 'event' ? '🥂' : '🎁') + '</span><a href="./?p=' + encodeURIComponent(x.p) + '"><strong>' + esc(x.name) + '</strong></a></li>';
      }).join('') + '</ul>', {}) + '</section>' : '') +

      '<section class="have-link">' + postal('<h3>🔗 T\'han passat un enllaç?</h3><p class="muted">Obre\'l directament, o enganxa\'l aquí.</p>' +
        '<form id="lookup"><input name="code" required placeholder="https://creatuap.com/juntspernadal/?j=…" aria-label="Enllaç"><button class="btn btn-green" type="submit">Obrir</button></form>', {}) + '</section>' +

      '<section class="steps" id="com-funciona"><h2 class="section-title">Tres passos i a gaudir</h2><ol class="steps-list">' +
      '<li class="card"><span class="step-n">1</span><h3>Crea el grup</h3><p>Posa el nom, la data, el lloc i un missatge. T\'enviem el teu enllaç d\'organitzador per correu.</p></li>' +
      '<li class="card"><span class="step-n">2</span><h3>Comparteix l\'enllaç</h3><p>Pel grup de WhatsApp de la família. Cadascú s\'apunta sol, sense registrar-se.</p></li>' +
      '<li class="card"><span class="step-n">3</span><h3>Sorteja i envia</h3><p>Amb un botó. Cadascú rep el seu correu personal i ningú, ni tu, sap qui regala a qui 🤫</p></li>' +
      '</ol></section>';

    document.getElementById('lookup').onsubmit = function (e) {
      e.preventDefault();
      var raw = new FormData(e.target).get('code').trim(), m = raw.match(/[?&]([pgj])=([A-Za-z0-9_-]{20,64})/);
      if (m) location.href = './?' + m[1] + '=' + m[2];
      else toast('Aquest enllaç no sembla correcte. Copia\'l sencer.', false);
    };
  }

  function heroSvg() {
    return '<svg class="hero-art" viewBox="0 0 420 380" role="img" aria-label="Arbre de Nadal amb regals"><defs><radialGradient id="glow" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#ffe9b0" stop-opacity=".55"/><stop offset="1" stop-color="#ffe9b0" stop-opacity="0"/></radialGradient><linearGradient id="treeG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8a5f"/><stop offset="1" stop-color="#145238"/></linearGradient></defs>' +
      '<circle cx="210" cy="170" r="190" fill="url(#glow)"/><g><path d="M210 40 L290 150 H255 L320 240 H100 L165 150 H130 Z" fill="url(#treeG)"/><path d="M210 160 L340 320 H80 Z" fill="url(#treeG)"/><rect x="195" y="320" width="30" height="30" rx="3" fill="#7a4a2a"/>' +
      '<path d="M150 165 Q210 195 268 160" stroke="var(--gold)" stroke-width="3" fill="none" stroke-dasharray="2 6" stroke-linecap="round"/><path d="M128 250 Q210 285 298 240" stroke="var(--gold)" stroke-width="3" fill="none" stroke-dasharray="2 6" stroke-linecap="round"/>' +
      '<g class="baubles"><circle cx="185" cy="120" r="7" fill="var(--red)"/><circle cx="238" cy="140" r="6" fill="var(--gold)"/><circle cx="170" cy="205" r="8" fill="var(--gold)"/><circle cx="250" cy="210" r="8" fill="var(--red)"/><circle cx="210" cy="232" r="6" fill="#fbf5e9"/><circle cx="140" cy="290" r="8" fill="var(--red)"/><circle cx="205" cy="295" r="9" fill="var(--gold)"/><circle cx="280" cy="285" r="8" fill="#fbf5e9"/></g></g>' +
      '<g class="top-star"><path d="M210 14 l7.6 15.4 17 2.5 -12.3 12 2.9 16.9 -15.2-8 -15.2 8 2.9-16.9 -12.3-12 17-2.5z" fill="var(--gold)" stroke="#fff3cf" stroke-width="1.5"/></g>' +
      '<g transform="translate(70 300)"><rect width="70" height="52" rx="6" fill="var(--red)"/><rect x="-4" y="-12" width="78" height="16" rx="4" fill="#cf3a43"/><rect x="30" y="-12" width="10" height="64" fill="var(--gold)"/></g>' +
      '<g transform="translate(290 316)"><rect width="60" height="40" rx="6" fill="var(--gold)"/><rect x="-4" y="-10" width="68" height="14" rx="4" fill="#e2bb68"/><rect x="25" y="-10" width="10" height="50" fill="var(--red)"/></g>' +
      '<g class="twinkles" fill="#ffe9b0"><path d="M60 80 l3 7 7 3 -7 3 -3 7 -3-7 -7-3 7-3z"/><path d="M360 70 l2.4 5.6 5.6 2.4 -5.6 2.4 -2.4 5.6 -2.4-5.6 -5.6-2.4 5.6-2.4z"/><path d="M370 200 l2 4.5 4.5 2 -4.5 2 -2 4.5 -2-4.5 -4.5-2 4.5-2z"/></g></svg>';
  }

  // ======================================================================
  // CREAR / EDITAR
  // ======================================================================
  function groupFields(f, kind) {
    f = f || {};
    var ev = kind === 'event';
    return '<div class="grid-2">' +
      '<label class="field field-full"><span>' + (ev ? "Nom de l'esdeveniment *" : "Nom de l'Amic Invisible *") + '</span><input name="name" required minlength="2" maxlength="80" value="' + esc(f.name) + '" placeholder="' + (ev ? 'Sopar de Nadal 2026' : 'Amic Invisible Família Garcia') + '"></label>' +
      '<label class="field"><span>Nom de qui organitza *</span><input name="organizer" data-person required minlength="2" maxlength="80" value="' + esc(f.organizer) + '" placeholder="El teu nom"></label>' +
      '<label class="field"><span>' + (ev ? 'Cost aproximat per persona (€)' : 'Pressupost del regal (€)') + '</span><input name="budget" inputmode="decimal" maxlength="10" value="' + esc(f.budget) + '" placeholder="20"></label>' +
      '<label class="field"><span>' + (ev ? 'Data' : "Data de l'intercanvi de regals") + '</span><input type="date" name="event_date" value="' + esc(f.event_date) + '"></label>' +
      '<label class="field"><span>Hora</span><input type="time" name="event_time" value="' + esc(f.event_time) + '"></label>' +
      '<label class="field field-full"><span>Lloc</span><input name="location" maxlength="120" value="' + esc(f.location) + '" placeholder="Casa dels avis, Esparreguera"></label>' +
      '<label class="field field-full"><span>Missatge per a tothom</span><textarea name="message" rows="3" maxlength="1000" placeholder="' + (ev ? 'Porteu gana i bon humor! 🍽️' : 'Enguany res de mitjons! 🧦') + '">' + esc(f.message) + '</textarea></label>' +
      '</div>';
  }

  function viewCreate(kind) {
    var ev = kind === 'event';
    document.title = (ev ? 'Crear un esdeveniment' : 'Crear Amic Invisible') + ' · Junts per Nadal';
    app.innerHTML = '<section class="narrow"><div class="page-head reveal">' + giftSvg(72) +
      '<h1>' + (ev ? 'Crea el teu esdeveniment' : 'Crea el teu Amic Invisible') + '</h1>' +
      '<p class="lead">Després tindràs un enllaç per compartir i cadascú s\'hi apuntarà sol.</p></div>' +
      postal('<form id="create" novalidate>' + groupFields({}, kind) +
        '<div class="postal-lines"></div>' +
        '<label class="field"><span>El teu correu (organitzador) *</span><input type="email" name="organizer_email" required maxlength="254" placeholder="tu@exemple.cat" autocomplete="email"></label>' +
        '<p class="hint" style="text-align:left">Qui crea el grup n\'és l\'organitzador. T\'hi enviarem el teu <strong>enllaç privat de gestió</strong> i l\'<strong>enllaç per compartir</strong>.' + (ev ? '' : ' Hauràs de confirmar el correu abans d\'enviar el sorteig.') + '</p>' +
        '<input type="text" name="web" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">' +
        '<div class="form-actions"><button class="btn btn-red btn-lg" type="submit">' + (ev ? "Crear l'esdeveniment ✨" : "Crear l'Amic Invisible ✨") + '</button></div></form>',
        { cls: 'reveal', stamp: true, postmark: ev ? 'Invitació' : 'Amic Invisible' }) + '</section>';
    bindEmailCheck(app);
    var form = document.getElementById('create');
    form.onsubmit = function (e) {
      e.preventDefault();
      var f = formData(form), btn = form.querySelector('[type=submit]');
      if ((f.name || '').trim().length < 2) return toast(ERR.bad_name, false);
      if ((f.organizer || '').trim().length < 2) return toast(ERR.bad_organizer, false);
      if (!EMAIL.test((f.organizer_email || '').trim())) return toast('Escriu el teu correu: t\'hi enviarem els enllaços.', false);
      f.kind = kind;
      busy(btn, true, 'Creant…');
      call('create', f).then(function (r) {
        save('nadal:mine', { g: r.admin, name: f.name.trim(), kind: kind }, 'g');
        location.href = './?g=' + r.admin + '&nou=1';
      }, function (err) { busy(btn, false); toast(errText(err), false); });
    };
  }

  // ======================================================================
  // APUNTAR-SE (enllaç compartit)
  // ======================================================================
  function viewJoin(j) {
    call('join_info', { j: j }).then(function (r) {
      var g = r.group, amic = g.kind === 'amic';
      document.title = 'Apunta\'t: ' + g.name + ' · Junts per Nadal';
      var form;
      if (!g.open) form = '<div class="secret-box secret-locked"><p>🔒 <strong>Les inscripcions estan tancades.</strong><br>' + (amic && g.status !== 'esborrany' ? 'El sorteig ja s\'ha fet.' : 'Parla amb ' + esc(g.organizer) + ' si t\'hi vols apuntar.') + '</p></div>';
      else form = '<form id="join" novalidate><h2>' + (amic ? '✍️ Apunta\'t a l\'Amic Invisible' : '✍️ Vindràs?') + '</h2>' +
        '<div class="grid-2"><label class="field"><span>El teu nom i cognom *</span><input name="name" required minlength="2" maxlength="80" autocomplete="name" placeholder="Marta Puig"></label>' +
        '<label class="field"><span>El teu correu' + (amic ? ' *' : ' (opcional)') + '</span><input type="email" name="email" maxlength="254" autocomplete="email" placeholder="marta@exemple.cat"' + (amic ? ' required' : '') + '></label></div>' +
        (amic ? wishInputs([], g.budget) : '') +
        (amic ? '<p class="hint" style="text-align:left">📧 Hi rebràs el nom de la persona a qui has de fer el regal ' + (g.scheduled_at ? 'el <strong>' + esc(dateTimeCat(g.scheduled_at)) + '</strong>, quan es faci el sorteig' : 'quan es faci el sorteig') + '. Revisa que estigui ben escrit!</p>'
          : rsvpControls({}) ) +
        '<input type="text" name="web" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">' +
        '<div class="form-actions"><button class="btn btn-red btn-lg" type="submit">' + (amic ? 'M\'apunto! 🎁' : 'Enviar resposta') + '</button></div></form>';

      var already = '<div class="already" id="already"><p><strong>Ja t\'hi havies apuntat?</strong> Escriu el teu correu i t\'enviem l\'enllaç a la teva pàgina' + (amic ? ', on podràs posar què t\'agradaria rebre.' : '.') + '</p>' +
        '<form id="sendLink" class="already-row" novalidate><input type="email" name="email" maxlength="254" autocomplete="email" placeholder="el-teu@correu.cat" aria-label="El teu correu"><button class="btn btn-green" type="submit">📧 Envia\'m l\'enllaç</button></form></div>';
      form += already;
      app.innerHTML = '<section class="narrow"><div class="page-head reveal"><p class="eyebrow">' + (amic ? '🎁 Amic Invisible' : '🥂 Invitació') + '</p><h1>' + esc(g.name) + '</h1>' +
        '<p class="lead">' + esc(g.organizer) + (amic ? ' t\'invita a participar-hi' : ' t\'hi convida') + ' · ' + r.count + (r.count === 1 ? ' persona apuntada' : ' persones apuntades') + '</p></div>' +
        postal(countdownHtml(g) + factsHtml(g) + msgHtml(g) + (factsHtml(g) || msgHtml(g) ? '<div class="postal-lines"></div>' : '') + form,
          { cls: 'reveal', stamp: true, postmark: amic ? 'Amic Invisible' : 'Invitació' }) + '</section>';

      tickCountdowns();
      var sl = document.getElementById('sendLink');
      function sendLink(email) {
        var btn = sl.querySelector('[type=submit]');
        email = String(email || '').trim();
        if (!EMAIL.test(email)) return toast('Escriu el correu amb què et vas apuntar.', false);
        busy(btn, true, 'Enviant…');
        call('send_link', { j: j, email: email }).then(function () {
          busy(btn, false);
          document.getElementById('already').innerHTML = '<p>📬 <strong>Fet!</strong> T\'hem enviat l\'enllaç a <strong>' + esc(email) + '</strong>. Si no el veus, mira el correu brossa.</p>';
        }, function (er) { busy(btn, false); toast(errText(er), false); });
      }
      sl.onsubmit = function (e) { e.preventDefault(); sendLink(sl.email.value); };
      var f = document.getElementById('join');
      if (!f) return;
      bindEmailCheck(app);
      f.onsubmit = function (e) {
        e.preventDefault();
        var d = formData(f), btn = f.querySelector('[type=submit]');
        if (amic) d.wishes = readWishes(d);
        if ((d.name || '').trim().length < 2) return toast('Escriu el teu nom.', false);
        if ((amic || d.email.trim()) && !EMAIL.test(d.email.trim())) return toast('El correu no sembla vàlid.', false);
        if (!amic && !d.rsvp) return toast(ERR.bad_rsvp, false);
        busy(btn, true, 'Un moment…');
        call('join', Object.assign({ j: j }, d)).then(function (res) {
          save('nadal:joined', { p: res.p, name: g.name, kind: g.kind }, 'p');
          location.href = './?p=' + res.p + '&nou=1';
        }, function (er) {
          busy(btn, false);
          if (er && er.code === 'join_error' && /correu/.test(er.message || '')) {   // ja s'hi havia apuntat amb aquest correu
            sl.email.value = d.email.trim();
            document.getElementById('already').scrollIntoView({ behavior: 'smooth', block: 'center' });
            document.getElementById('already').classList.add('already-hi');
            return toast("Ja estàs apuntat/da amb aquest correu! Et podem enviar l'enllaç a la teva pàgina 👇", false);
          }
          toast(errText(er), false);
        });
      };
    }, notFound);
  }

  function rsvpControls(me) {
    return '<div class="rsvp-options" role="radiogroup" aria-label="Resposta">' +
      [['si', '🎉 Sí, hi seré'], ['potser', '🤔 Potser'], ['no', '😢 No podré']].map(function (o) {
        return '<label class="rsvp-opt rsvp-' + o[0] + '"><input type="radio" name="rsvp" value="' + o[0] + '"' + (me.rsvp === o[0] ? ' checked' : '') + '><span>' + o[1] + '</span></label>';
      }).join('') + '</div><div class="grid-2">' +
      '<label class="field"><span>Acompanyants (a part de tu)</span><input type="number" name="guests" min="0" max="20" value="' + (me.rsvp_guests || 0) + '"></label>' +
      '<label class="field"><span>Algun comentari? (al·lèrgies, hora d\'arribada…)</span><input name="note" maxlength="300" value="' + esc(me.rsvp_note) + '" placeholder="Sóc celíac 🌾"></label></div>';
  }

  // ======================================================================
  // PANELL DE L'ORGANITZADOR
  // ======================================================================
  function viewPanel(token) {
    var verify = Q.get('v'), isNew = !!Q.get('nou');
    var first = verify ? call('verify', { g: token, v: verify }).then(function (r) {
      if (r.verified) toast('Correu confirmat ✓');
    }, function () { }) : Promise.resolve();
    if (verify || isNew) history.replaceState(null, '', './?g=' + token);
    first.then(function () { reload(true); });

    function reload(isFirst) {
      return call('admin', { g: token }).then(function (r) {
        save('nadal:mine', { g: token, name: r.group.name, kind: r.group.kind }, 'g');
        render(r.group, r.people, isFirst);
      }, notFound);
    }
    function run(action, data, btn, okMsg) {
      busy(btn, true);
      return call(action, Object.assign({ g: token }, data)).then(function (r) {
        var m = typeof okMsg === 'function' ? okMsg(r) : okMsg;
        if (m) toast(m, !(r && r.fail));
        return reload();
      }, function (e) { busy(btn, false); toast(errText(e), false); });
    }

    function render(g, ps, isFirst) {
      var amic = g.kind === 'amic', locked = amic && g.status === 'enviat';
      document.title = g.name + ' · Panell · Junts per Nadal';
      var who = amic ? 'apuntats' : 'respostes';
      var st = { total: ps.length, sent: 0, seen: 0, si: 0, no: 0, potser: 0, persons: 0 };
      ps.forEach(function (p) {
        if (p.email_status === 'enviat') st.sent++; if (p.viewed) st.seen++;
        if (p.rsvp) st[p.rsvp]++; if (p.rsvp === 'si') st.persons += 1 + (p.rsvp_guests || 0);
      });
      var pending = ps.filter(function (p) { return p.email_status !== 'enviat'; }).length;
      var joinLink = BASE + '?j=' + g.join_token, adminLink = BASE + '?g=' + token;
      var shareText = (amic ? '🎁 Apunta\'t a l\'Amic Invisible «' + g.name + '»: ' : '🥂 Estàs convidat/da a «' + g.name + '». Digues si vindràs aquí: ') + joinLink;
      var meta = [whenText(g) && '📅 ' + whenText(g), g.budget && '💶 ' + g.budget + ' €', g.location && '📍 ' + g.location, '👤 ' + g.organizer];
      var pill = amic ? (g.status === 'esborrany' ? (g.open ? '✍️ Inscripcions obertes' : '⏸️ Inscripcions tancades') : g.status === 'sortejat' ? "🎲 Sortejat, pendent d'enviar" : '🔒 Enviat i bloquejat')
        : (g.open ? '✍️ Inscripcions obertes' : '⏸️ Inscripcions tancades');

      // --- enllaç per compartir ---
      var shareCard = postal('<h2 style="color:var(--green)">📣 Enllaç per ' + (amic ? 'apuntar-se' : 'convidar') + '</h2>' +
        '<p class="muted" style="margin-top:0">Envia\'l al grup de WhatsApp de la família o a qui vulguis. Cadascú s\'hi apuntarà sol.</p>' +
        '<div class="copy-row" style="max-width:none"><input readonly value="' + esc(joinLink) + '" id="joinLink" aria-label="Enllaç per compartir"><button class="btn btn-gold" type="button" id="copyJoin">Copiar</button></div>' +
        '<div class="share-row"><a class="btn btn-green" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(shareText) + '">💬 Compartir per WhatsApp</a>' +
        (navigator.share ? '<button class="btn btn-ghost-dark" type="button" id="nativeShare">📤 Compartir…</button>' : '') +
        (!amic || g.status === 'esborrany' ? '<button class="btn btn-ghost-dark" type="button" id="toggleOpen">' + (g.join_open ? '⏸️ Tancar inscripcions' : '▶️ Obrir inscripcions') + '</button>' : '') + '</div>',
        { id: 'compartir', cls: (isNew && isFirst ? 'admin-link-new ' : '') + (isFirst ? 'reveal' : ''), stamp: true, postmark: amic ? 'Amic Invisible' : 'Invitació' });

      var verifyBox = (!amic || g.verified) ? '' :
        '<div class="verify-box"><strong>📧 Confirma el teu correu</strong><br>T\'hem enviat un correu a <strong>' + esc(g.organizer_email) + '</strong>. Toca el botó del correu per poder enviar el sorteig. No el trobes? Mira el correu brossa.' +
        '<form class="row" id="reverify"><input type="email" name="organizer_email" value="' + esc(g.organizer_email) + '" aria-label="El teu correu"><button class="btn btn-sm btn-gold" type="submit">Tornar a enviar</button></form></div>';

      var list = ps.length ? '<ul class="people">' + ps.map(function (p) {
        var tags = '';
        if (amic) {
          if (p.email_status === 'enviat') tags += '<span class="tag tag-ok" title="Enviat ' + esc(hhmm(p.email_sent_at)) + '">✓ Enviat</span>';
          else if (p.email_status === 'error') tags += '<span class="tag tag-err" title="' + esc(p.email_error) + '">⚠ Error</span>';
          else if (g.status === 'enviat') tags += '<span class="tag">Pendent</span>';
          if (p.viewed) tags += '<span class="tag tag-gold">👀 Vist</span>';
        } else if (p.rsvp) {
          tags += '<span class="tag ' + (p.rsvp === 'si' ? 'tag-ok' : p.rsvp === 'no' ? 'tag-err' : 'tag-gold') + '">' + ({ si: 'Ve', no: 'No ve', potser: 'Potser' })[p.rsvp] + (p.rsvp === 'si' && p.rsvp_guests ? ' +' + p.rsvp_guests : '') + '</span>';
        }
        return '<li class="person" data-id="' + p.id + '"><div class="person-main"><span class="avatar">' + esc(p.name.slice(0, 1).toUpperCase()) + '</span>' +
          '<div class="person-txt"><strong>' + esc(p.name) + '</strong><span class="muted">' + esc(p.email || (p.rsvp_note ? '“' + p.rsvp_note + '”' : 'sense correu')) + '</span></div>' +
          '<div class="person-tags">' + tags + '</div><div class="person-actions">' +
          '<button class="icon-btn" type="button" data-act="edit" title="Editar" aria-label="Editar ' + esc(p.name) + '">✏️</button>' +
          (locked ? '<button class="icon-btn" type="button" data-act="resend" title="Reenviar correu" aria-label="Reenviar a ' + esc(p.name) + '">✉️</button>'
            : '<button class="icon-btn" type="button" data-act="remove" title="Treure" aria-label="Treure ' + esc(p.name) + '">🗑️</button>') +
          '</div></div>' + (p.email_status === 'error' ? '<p class="err-detail">No s\'ha pogut enviar. Revisa el correu i torna-ho a provar.</p>' : '') +
          '<form class="edit-form" hidden><input name="name" data-person value="' + esc(p.name) + '"' + (locked ? ' disabled' : '') + ' required aria-label="Nom"><input name="email" type="email" value="' + esc(p.email) + '"' + (amic ? ' required' : '') + ' aria-label="Correu"><button class="btn btn-sm btn-green" type="submit">Desar</button><button class="btn btn-sm btn-ghost-dark" type="button" data-act="cancel">Cancel·lar</button></form></li>';
      }).join('') + '</ul>' : '<div class="empty">' + giftSvg(56) + '<p>Encara no s\'ha apuntat ningú. Comparteix l\'enllaç de dalt! ' + (amic ? '(Calen com a mínim ' + MIN + ' persones.)' : '') + '</p></div>';

      var manual = locked || (amic && g.status !== 'esborrany') ? '' :
        '<details class="bulk"><summary>➕ Apuntar algú jo mateix</summary><form id="addOne" class="add-form"><input name="name" data-person required minlength="2" maxlength="80" placeholder="Nom i cognoms" aria-label="Nom i cognoms" autocomplete="off"><input name="email" type="email" maxlength="254" placeholder="correu@exemple.cat" aria-label="Correu" autocomplete="off"' + (amic ? ' required' : '') + '><button class="btn btn-green" type="submit">Afegir</button></form></details>';

      var side;
      if (amic) {
        var action = '';
        if (g.status === 'esborrany') action = '<p class="muted">' + (g.scheduled_at ? 'També el pots fer ara mateix, sense esperar:' : 'O, si ja hi sou tots, fes-lo ara. Les inscripcions es tancaran soles.') + '</p><button class="btn btn-gold btn-block btn-lg" id="draw"' + (ps.length < MIN ? ' disabled' : '') + '>Fer el sorteig ara ✨</button>';
        else if (g.status === 'sortejat') action =
          '<div class="secret-box"><div class="secret-gifts">' + giftSvg(40) + giftSvg(40, 'var(--red)', 'var(--gold)') + giftSvg(40) + '</div><p><strong>Sorteig fet i guardat en secret.</strong><br>Ningú es regala a si mateix i ningú, ni tu, pot veure les parelles.</p></div>' +
          '<form id="send" class="send-form"><label class="check"><input type="checkbox" name="confirm" required><span>Ho he revisat. Envia els correus i <strong>bloqueja el sorteig</strong>.</span></label>' +
          '<button class="btn btn-red btn-block btn-lg" type="submit"' + (g.verified ? '' : ' disabled title="Primer confirma el teu correu"') + '>Enviar ' + ps.length + ' correus 🎅</button></form>' +
          '<button class="btn btn-ghost-dark btn-block" id="redraw" style="margin-top:8px">🔄 Repetir el sorteig</button>' +
          '<button class="btn btn-ghost-dark btn-block" id="reopen" style="margin-top:8px">✍️ Tornar a obrir inscripcions</button>';
        else action = '<div class="secret-box secret-locked"><p>🔒 <strong>Sorteig enviat el ' + esc(hhmm(g.sent_at)) + '.</strong><br>Ja no es pot repetir. Si algú no ha rebut el correu, corregeix-li l\'adreça i reenvia\'l.</p></div>' +
          (pending ? '<button class="btn btn-red btn-block" id="resendPending" style="margin-top:10px">Reenviar els ' + pending + ' pendents</button>' : '');
        // Programar el sorteig: a l'hora triada es fa el sorteig (si cal) i s'envien els correus sols.
        var sched = '';
        if (g.status !== 'enviat') {
          var minAt = toLocalInput(new Date(Date.now() + 3 * 60e3));
          sched = (g.schedule_error ? '<div class="verify-box">⚠️ <strong>El sorteig programat no s\'ha pogut fer</strong> perquè ' + esc(SCHED_ERR[g.schedule_error] || 'hi ha hagut un error') + '. Revisa-ho i torna\'l a programar.</div>' : '') +
            (g.scheduled_at
              ? '<div class="sched-box on"><strong>⏰ Sorteig programat</strong><p class="sched-when">' + esc(dateTimeCat(g.scheduled_at)) + '</p>' +
                '<p class="muted">A aquesta hora es farà el sorteig i cadascú rebrà el seu correu, encara que no estiguis connectat. Fins aleshores la gent es pot continuar apuntant.</p>' +
                '<button class="btn btn-sm btn-ghost-dark" type="button" id="unschedule">Treure la programació</button></div>'
              : '<form class="sched-box" id="schedule"><strong>⏰ Programar el sorteig</strong>' +
                '<p class="muted">Tria el dia i l\'hora: el sorteig es farà sol i cadascú rebrà el seu correu amb qui li ha tocat.</p>' +
                '<div class="sched-row"><input type="datetime-local" name="at" required min="' + minAt + '" aria-label="Dia i hora del sorteig">' +
                '<button class="btn btn-sm btn-gold" type="submit"' + (g.verified ? '' : ' disabled title="Primer confirma el teu correu"') + '>Programar</button></div></form>');
        }
        side = postal(verifyBox + '<h2 style="color:var(--green)">🎲 Sorteig</h2>' + sched + '<ol class="flow">' +
          '<li class="' + (ps.length >= MIN ? 'done' : 'now') + '"><span class="flow-dot"></span><div><strong>Que s\'apuntin</strong><br><span class="muted">' + (ps.length >= MIN ? ps.length + ' persones apuntades' : 'Falten ' + (MIN - ps.length) + ' persones com a mínim') + '</span></div></li>' +
          '<li class="' + (g.status !== 'esborrany' ? 'done' : ps.length >= MIN ? 'now' : '') + '"><span class="flow-dot"></span><div><strong>Fer el sorteig</strong><br><span class="muted">Aleatori i secret</span></div></li>' +
          '<li class="' + (g.status === 'enviat' ? 'done' : g.status === 'sortejat' ? 'now' : '') + '"><span class="flow-dot"></span><div><strong>Enviar els correus</strong><br><span class="muted">Un correu privat per persona</span></div></li></ol>' + action, { id: 'sorteig' });
      } else {
        var answered = ps.filter(function (p) { return p.rsvp; });
        side = postal('<h2 style="color:var(--green)">🥂 Resum</h2><div class="rsvp-bars">' +
          '<div><span class="dot dot-si"></span> Sí <strong>' + st.si + '</strong></div><div><span class="dot dot-potser"></span> Potser <strong>' + st.potser + '</strong></div>' +
          '<div><span class="dot dot-no"></span> No <strong>' + st.no + '</strong></div><div>👥 Total persones <strong>' + st.persons + '</strong></div></div>' +
          (answered.some(function (p) { return p.rsvp_note; }) ? '<h3 style="color:var(--green);font-size:1.05rem;margin-top:14px">📝 Comentaris</h3><ul class="rsvp-list">' + answered.filter(function (p) { return p.rsvp_note; }).map(function (p) {
            return '<li><span class="dot dot-' + p.rsvp + '"></span><span><strong>' + esc(p.name) + '</strong><br><span class="muted">“' + esc(p.rsvp_note) + '”</span></span></li>';
          }).join('') + '</ul>' : ''), { id: 'resum' });
      }

      app.innerHTML = '<section class="wide">' +
        '<div class="dash-head' + (isFirst ? ' reveal' : '') + '"><div><p class="eyebrow">' + (amic ? '🎁 Amic Invisible' : '🥂 Esdeveniment') + ' · Panell de l\'organitzador</p><h1>' + esc(g.name) + '</h1>' +
        '<p class="meta-line">' + meta.filter(Boolean).map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</p></div><span class="pill pill-' + g.status + '">' + pill + '</span></div>' +
        shareCard +
        '<div class="stats"><div class="stat card"><span class="stat-n">' + st.total + '</span><span class="stat-l">' + who + '</span></div>' +
        (amic ? '<div class="stat card"><span class="stat-n">' + st.sent + '</span><span class="stat-l">correus enviats</span></div><div class="stat card"><span class="stat-n">' + st.seen + '</span><span class="stat-l">han obert el regal</span></div>'
          : '<div class="stat card"><span class="stat-n">' + st.si + '</span><span class="stat-l">vindran</span></div><div class="stat card"><span class="stat-n">' + st.no + '</span><span class="stat-l">no vindran</span></div>') +
        '<div class="stat card"><span class="stat-n">' + (amic ? Math.max(0, MIN - st.total) || '✓' : st.persons) + '</span><span class="stat-l">' + (amic ? (st.total >= MIN ? 'a punt per sortejar' : 'en falten per sortejar') : 'persones en total') + '</span></div></div>' +
        '<div class="dash-grid"><div class="card panel" id="participants"><div class="panel-head"><h2>' + (amic ? '🎅 Apuntats' : '👨‍👩‍👧‍👦 Respostes') + ' <span class="count">' + st.total + '</span></h2></div>' + list + manual + '</div>' +
        '<div class="side">' + side + '</div></div>' +
        '<details class="card panel" id="dades"><summary><h2>⚙️ Dades i enllaç privat</h2></summary>' +
        '<div class="admin-link" style="box-shadow:none;padding:0 0 16px;border:0"><div><strong>🔑 El teu enllaç privat d\'organitzador</strong><p>No el comparteixis: qui el tingui pot gestionar el grup. També el tens al correu.</p></div>' +
        '<div class="copy-row"><input readonly value="' + esc(adminLink) + '" id="adminLink" aria-label="Enllaç d\'organitzador"><button class="btn btn-gold" type="button" id="copyAdmin">Copiar</button></div></div>' +
        '<form id="editGroup">' + groupFields(g, g.kind) + '<div class="form-actions"><button class="btn btn-green" type="submit">Desar canvis</button></div></form>' +
        '<p class="hint"><button class="link-btn" type="button" id="newJoin">🔁 Canviar l\'enllaç per compartir</button> (l\'antic deixarà de funcionar)</p></details>' +
        '</section><div class="draw-overlay" hidden><div class="draw-anim">' + giftSvg(96) + '<p>Barrejant els noms amb pols d\'estrelles…</p></div></div>';

      bind(g, ps, joinLink, adminLink, shareText);
    }

    function bind(g, ps, joinLink, adminLink, shareText) {
      bindEmailCheck(app);
      var $ = function (id) { return document.getElementById(id); };
      $('copyJoin').onclick = function () { copyText(joinLink, this); };
      $('copyAdmin').onclick = function () { copyText(adminLink, this); };
      if ($('nativeShare')) $('nativeShare').onclick = function () { navigator.share({ title: g.name, text: shareText }).catch(function () { }); };
      if ($('toggleOpen')) $('toggleOpen').onclick = function () { run('set_join_open', { open: !g.join_open }, this, g.join_open ? 'Inscripcions tancades ⏸️' : 'Inscripcions obertes ✍️'); };
      $('newJoin').onclick = function () { if (confirm("Segur? L'enllaç que ja has compartit deixarà de funcionar.")) run('new_join_link', {}, this, 'Enllaç nou creat. Torna\'l a compartir.'); };
      if ($('reverify')) $('reverify').onsubmit = function (e) { e.preventDefault(); run('resend_verify', formData(e.target), e.target.querySelector('button'), "T'hem tornat a enviar el correu 📧"); };
      if ($('addOne')) $('addOne').onsubmit = function (e) {
        e.preventDefault(); var f = formData(e.target), btn = e.target.querySelector('button');
        if (f.email.trim() && !EMAIL.test(f.email.trim())) return toast('El correu «' + f.email + '» no sembla vàlid.', false);
        busy(btn, true);
        call('add', { g: token, people: [f] }).then(function (r) {
          (r.errors || []).forEach(function (m) { toast(m, false); });
          if (r.added) toast(f.name + " s'ha apuntat 🎁");
          return reload();
        }, function (er) { busy(btn, false); toast(errText(er), false); });
      };
      app.querySelectorAll('.person').forEach(function (li) {
        var id = li.dataset.id, p = ps.filter(function (x) { return x.id === id; })[0], form = li.querySelector('.edit-form');
        li.querySelectorAll('[data-act]').forEach(function (b) {
          b.onclick = function () {
            var act = b.dataset.act;
            if (act === 'edit') { form.hidden = !form.hidden; if (!form.hidden) form.querySelector('input:not([disabled])').focus(); }
            if (act === 'cancel') { form.hidden = true; form.reset(); }
            if (act === 'remove' && confirm('Segur que vols treure ' + p.name + '?')) run('remove', { id: id }, b, function (r) { return p.name + " s'ha tret." + (r.reset ? " El sorteig s'ha anul·lat: torna'l a fer." : ''); });
            if (act === 'resend') run('resend', { id: id }, b, function (r) { return r.ok ? 'Correu reenviat a ' + p.name + ' ✉️' : "No s'ha pogut enviar a " + p.name + '.'; });
          };
        });
        form.onsubmit = function (e) {
          e.preventDefault(); var f = formData(form);
          run('edit', { id: id, name: f.name || p.name, email: f.email }, form.querySelector('[type=submit]'), 'Desat ✓');
        };
      });
      var overlay = app.querySelector('.draw-overlay');
      function draw(btn) {
        if (!reduce) overlay.hidden = false;
        var t0 = Date.now();
        call('draw', { g: token }).then(function (r) {
          setTimeout(function () { overlay.hidden = true; toast((r.again ? 'Sorteig repetit! ' : 'Sorteig fet! ') + 'Les parelles són secretes ✨'); reload(); }, reduce ? 0 : Math.max(0, 1400 - (Date.now() - t0)));
        }, function (e) { overlay.hidden = true; busy(btn, false); toast(errText(e), false); });
      }
      if ($('draw')) $('draw').onclick = function () { if (confirm('Fer el sorteig ara? Les inscripcions es tancaran.')) { busy(this, true); draw(this); } };
      if ($('redraw')) $('redraw').onclick = function () { if (confirm('Vols repetir el sorteig? Les parelles actuals es perdran.')) { busy(this, true); draw(this); } };
      if ($('reopen')) $('reopen').onclick = function () { if (confirm("Tornar a obrir inscripcions? El sorteig s'anul·larà i l'hauràs de tornar a fer.")) run('reopen', {}, this, 'Inscripcions obertes de nou ✍️'); };
      if ($('send')) $('send').onsubmit = function (e) {
        e.preventDefault();
        if (!e.target.confirm.checked) return toast("Marca la casella per confirmar l'enviament.", false);
        run('send', {}, e.target.querySelector('[type=submit]'), function (r) {
          return r.fail ? "S'han enviat " + r.ok + ' correus, però ' + r.fail + ' han fallat. Revisa\'ls a la llista.' : 'Màgia enviada! ' + r.ok + ' correus individuals 🎅';
        });
      };
      if ($('schedule')) $('schedule').onsubmit = function (e) {
        e.preventDefault();
        var v = e.target.at.value;
        if (!v) return toast('Tria el dia i l\'hora.', false);
        var d = new Date(v);                                       // hora local del dispositiu
        if (isNaN(d) || d.getTime() < Date.now() + 2 * 60e3) return toast(ERR.too_soon, false);
        run('schedule', { at: d.toISOString() }, e.target.querySelector('button'), function (r) { return 'Sorteig programat per ' + dateTimeCat(r.scheduled_at) + ' ⏰'; });
      };
      if ($('unschedule')) $('unschedule').onclick = function () { run('schedule', { at: null }, this, 'Programació treta. El pots fer a mà o tornar-lo a programar.'); };
      if ($('resendPending')) $('resendPending').onclick = function () { run('resend', {}, this, function (r) { return 'Reenviats ' + r.ok + ' correus.'; }); };
      $('editGroup').onsubmit = function (e) { e.preventDefault(); run('update_group', formData(e.target), e.target.querySelector('[type=submit]'), 'Dades desades ✓'); };
    }
  }

  // ======================================================================
  // PÀGINA PERSONAL DEL PARTICIPANT
  // ======================================================================
  function viewMe(token) {
    var isNew = !!Q.get('nou');
    if (isNew) history.replaceState(null, '', './?p=' + token);
    call('reveal', { p: token }).then(function (r) {
      var g = r.group, me = r.me, amic = g.kind === 'amic';
      save('nadal:joined', { p: token, name: g.name, kind: g.kind }, 'p');
      document.title = (amic ? 'El teu Amic Invisible' : g.name) + ' · Junts per Nadal';
      var top;
      if (amic && r.receiver) top = postal('<p class="reveal-intro">La màgia de Nadal ja ha començat! Aquest any t\'ha tocat preparar un regal per a…</p>' +
        '<button type="button" class="gift-btn" id="openGift" aria-label="Obrir el regal i veure el nom"><span class="gift-lid">' + giftSvg(150) + '</span><span class="gift-hint">Toca per obrir 🎁</span></button>' +
        '<div class="reveal-name" hidden><span class="sparkle">✨</span><strong>' + esc(r.receiver.toUpperCase()) + '</strong><span class="sparkle">✨</span></div>' +
        '<div class="reveal-wishes" hidden>' + receiverWishesHtml(r.receiver, r.receiverWishes) + '</div>' +
        factsHtml(g) + msgHtml(g) + '<p class="secret-reminder">Recorda: guarda el secret! 🤫</p>', { cls: 'reveal-card reveal', stamp: true, postmark: 'Amic Invisible' });
      else if (amic) top = postal(giftSvg(96) + '<h2 style="color:var(--green)">' + (isNew ? 'Ja estàs apuntat/da! 🎉' : 'Estàs apuntat/da ✓') + '</h2>' + countdownHtml(g) +
        (g.scheduled_at
          ? '<p class="reveal-intro">⏰ El sorteig es farà el <strong>' + esc(dateTimeCat(g.scheduled_at)) + '</strong>. Aleshores rebràs un correu a <strong>' + esc(me.email) + '</strong> amb la persona a qui has de fer el regal.</p>'
          : '<p class="reveal-intro">Quan ' + esc(g.organizer) + ' faci el sorteig, rebràs un correu a <strong>' + esc(me.email) + '</strong> amb la persona a qui has de fer el regal.</p>') +
        factsHtml(g) + msgHtml(g) + '<p class="hint">💡 Guarda aquesta pàgina: també hi podràs veure el teu Amic Invisible.</p>' +
        (g.status === 'esborrany' ? '<p class="hint"><button class="link-btn" type="button" id="leave">Ja no hi vull participar</button></p>' : ''),
        { cls: 'reveal-card reveal', stamp: true, postmark: 'Amic Invisible' });
      else top = postal('<p class="eyebrow">🥂 Invitació</p><p class="reveal-intro">' + esc(g.organizer) + ' et convida a</p><h2 style="font-size:2rem;color:var(--red)">' + esc(g.name) + '</h2>' + factsHtml(g) + msgHtml(g),
        { cls: 'reveal-card reveal', stamp: true, postmark: 'Invitació' });

      var showRsvp = !amic || g.status === 'enviat';
      var wishForm = amic ? '<form class="card form-card reveal" id="wishForm" style="--d:.15s;margin-top:22px">' + wishInputs(me.wishes, g.budget) +
        '<div class="form-actions"><button class="btn btn-red" type="submit">' + (me.wishes && me.wishes.length ? 'Desar els canvis' : 'Desar els suggeriments') + '</button></div>' +
        '<p class="hint">Els pots canviar quan vulguis, fins i tot després del sorteig: qui et fa el regal veurà sempre els últims.</p></form>' : '';
      app.innerHTML = '<section class="narrow"><div class="page-head reveal"><p class="eyebrow">' + (amic ? '🎁 ' : '🥂 ') + esc(g.name) + '</p><h1>Hola, ' + esc(firstName(me.name)) + '! ' + (amic ? '🎄' : '👋') + '</h1></div>' + top + wishForm +
        (showRsvp ? '<form class="card form-card reveal" id="assistencia" style="--d:.2s;margin-top:22px"><h2>🥂 ' + (amic ? 'Vindràs a la celebració?' : 'La teva resposta') + '</h2>' +
          rsvpControls(me) +
          '<div class="form-actions"><button class="btn btn-green btn-lg" type="submit">' + (me.rsvp ? 'Actualitzar resposta' : 'Confirmar') + '</button></div>' +
          (me.rsvp_at ? '<p class="hint">Última resposta: ' + esc(hhmm(me.rsvp_at)) + '. La pots canviar quan vulguis des d\'aquesta pàgina.</p>' : '') + '</form>' : '') + '</section>';

      if (isNew) { toast(amic ? "T'has apuntat! 🎁" : 'Resposta enviada! Gràcies 🎄'); confetti(); }
      var open = document.getElementById('openGift');
      if (open) open.onclick = function () {
        open.classList.add('opening');
        setTimeout(function () { open.hidden = true; app.querySelector('.reveal-name').hidden = false; app.querySelector('.reveal-wishes').hidden = false; confetti(); }, reduce ? 0 : 550);
      };
      tickCountdowns();
      var wf = document.getElementById('wishForm');
      if (wf) wf.onsubmit = function (e) {
        e.preventDefault(); var btn = wf.querySelector('[type=submit]'), w = readWishes(formData(wf));
        busy(btn, true);
        call('wishes', { p: token, wishes: w }).then(function () {
          busy(btn, false); btn.textContent = 'Desar els canvis';
          toast(w.length ? 'Suggeriments desats! 🎁' : 'Suggeriments esborrats.');
        }, function (er) { busy(btn, false); toast(errText(er), false); });
      };
      var leave = document.getElementById('leave');
      if (leave) leave.onclick = function () {
        if (!confirm('Segur que et vols desapuntar de «' + g.name + '»?')) return;
        call('leave', { p: token }).then(function () { forget('nadal:joined', 'p', token); toast("T'has desapuntat."); setTimeout(function () { location.href = './'; }, 1200); },
          function (e) { toast(errText(e), false); });
      };
      var form = document.getElementById('assistencia');
      if (form) form.onsubmit = function (e) {
        e.preventDefault(); var f = formData(form), btn = form.querySelector('[type=submit]');
        if (!f.rsvp) return toast(ERR.bad_rsvp, false);
        busy(btn, true);
        call('rsvp', Object.assign({ p: token }, f)).then(function () {
          busy(btn, false); btn.textContent = 'Actualitzar resposta';
          toast({ si: "Genial! T'esperem amb molta il·lusió 🎄", no: 'Et trobarem a faltar! Gràcies per avisar ❄️', potser: "D'acord! Quan ho sàpigues, torna aquí i canvia-ho ⭐" }[f.rsvp]);
          if (f.rsvp === 'si') confetti();
        }, function (er) { busy(btn, false); toast(errText(er), false); });
      };
    }, notFound);
  }

  function confetti() {
    if (reduce || !document.body.animate) return;
    var colors = ['#d4a64a', '#b3202a', '#fbf5e9', '#2f8a5f'];
    for (var i = 0; i < 70; i++) {
      var p = document.createElement('span');
      p.style.cssText = 'position:fixed;top:40%;left:50%;width:9px;height:14px;z-index:70;pointer-events:none;border-radius:2px;background:' + colors[i % 4];
      document.body.appendChild(p);
      var a = Math.random() * 6.283, d = 120 + Math.random() * 260;
      p.animate([{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: 'translate(' + Math.cos(a) * d + 'px,' + (Math.sin(a) * d + 260) + 'px) rotate(' + Math.random() * 720 + 'deg)', opacity: 0 }],
        { duration: 1400 + Math.random() * 800, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = (function (el) { return function () { el.remove(); }; })(p);
    }
  }
  function bindEmailCheck(root) {
    root.querySelectorAll('input[type=email]').forEach(function (i) {
      i.addEventListener('blur', function () { i.classList.toggle('invalid', i.value.trim() !== '' && !EMAIL.test(i.value.trim())); });
      i.addEventListener('input', function () { if (EMAIL.test(i.value.trim())) i.classList.remove('invalid'); });
    });
  }

  // ---------- arrencada ----------
  // Noms de persona: sense números ni símbols estranys (el nom del grup sí que pot portar números).
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!(el instanceof HTMLInputElement) || !(el.autocomplete === 'name' || el.hasAttribute('data-person'))) return;
    var clean = el.value.replace(/[0-9_@#$%&*=+<>{}\[\]|\/^~]/g, '').replace(/ {2,}/g, ' ');
    if (clean !== el.value) { var pos = el.selectionStart - (el.value.length - clean.length); el.value = clean; try { el.setSelectionRange(pos, pos); } catch (x) { } }
  }, true);
  forest(); snow();
  var tokenRe = /^[A-Za-z0-9_-]{20,64}$/;
  if (tokenRe.test(Q.get('p') || '')) viewMe(Q.get('p'));
  else if (tokenRe.test(Q.get('j') || '')) viewJoin(Q.get('j'));
  else if (tokenRe.test(Q.get('g') || '')) viewPanel(Q.get('g'));
  else if (Q.get('crear') === 'amic' || Q.get('crear') === 'event') viewCreate(Q.get('crear'));
  else viewHome();
})();
