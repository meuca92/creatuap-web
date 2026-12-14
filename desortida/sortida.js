/* De Sortida (creatuap.com/desortida): organitzar una sortida amb la colla.
   ?s=<token>  la sortida (qui té l'enllaç la pot veure i editar, com un document compartit).
   Dades al servidor (Supabase) amb les funcions sortida_create / sortida_get / sortida_op (supabase/sortida.sql).
   Al mòbil només es guarda: les sortides que has obert (per trobar-les) i qui ets a cada sortida. */
(function () {
  'use strict';
  var RPC = CREATUAPP_CONFIG.supabaseUrl + '/rest/v1/rpc/';
  var KEY = CREATUAPP_CONFIG.supabaseKey;
  var app = document.getElementById('app');
  var TOKEN = new URLSearchParams(location.search).get('s');
  var MINE = 'desortida:mine', ME = 'desortida:me:';
  var S = null, tab = 'menjar', busy = false, editing = false, version = 0;

  var DIETS = [
    ['gluten', '🌾 Sense gluten'], ['lactosa', '🥛 Sense lactosa'], ['vegetaria', '🥕 Vegetarià'], ['vega', '🌱 Vegà'],
    ['fruits-secs', '🥜 Fruits secs'], ['marisc', '🦐 Marisc'], ['ou', '🥚 Ou'], ['porc', '🐷 Sense porc']
  ];
  var DIET = {}; DIETS.forEach(function (d) { DIET[d[0]] = d[1]; });
  var SLOTS = [['esmorzar', '☕ Esmorzar'], ['dinar', '🍝 Dinar'], ['berenar', '🥪 Berenar'], ['sopar', '🌙 Sopar'], ['pica-pica', '🧀 Pica-pica']];
  var SLOT = {}; SLOTS.forEach(function (s) { SLOT[s[0]] = s[1]; });
  var ERR = { not_found: "No hem trobat aquesta sortida. Revisa que l'enllaç estigui sencer.", too_many: 'Massa sortides creades avui des d’aquí. Torna-ho a provar demà.',
    bad_name: 'Falta el nom.', full: 'Ja n’hi ha massa en aquesta llista.', network: 'Sense connexió. Torna-ho a provar.', server: 'Ha fallat alguna cosa. Torna-ho a provar.' };

  // ---------- utilitats ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function rpc(fn, body) {
    return fetch(RPC + fn, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .catch(function () { throw { code: 'network' }; })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) {
          if (!r.ok) { var m = (j && j.message) || ''; throw { code: ERR[m] ? m : 'server' }; }
          return j;
        });
      });
  }
  function toast(msg, bad) {
    var el = document.createElement('div'); el.className = 'toast' + (bad ? ' err' : ''); el.textContent = msg;
    document.querySelector('.toasts').appendChild(el); setTimeout(function () { el.remove(); }, bad ? 6000 : 2600);
  }
  function fail(e) { toast(ERR[e && e.code] || ERR.server, true); }
  function euros(n) { return (Math.round(n * 100) / 100).toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; }
  var MONTHS = ['gen.', 'febr.', 'març', 'abr.', 'maig', 'juny', 'jul.', 'ag.', 'set.', 'oct.', 'nov.', 'des.'];
  var DAYS = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];
  function d(iso) { var p = iso.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function dayName(iso) { var x = d(iso); return DAYS[x.getDay()] + ' ' + x.getDate() + ' ' + MONTHS[x.getMonth()]; }
  function range(t) {
    if (!t.date_from) return '';
    if (!t.date_to || t.date_to === t.date_from) return dayName(t.date_from);
    return dayName(t.date_from) + ' – ' + dayName(t.date_to);
  }
  function tripDays(t) {
    if (!t.date_from) return [];
    var out = [], x = d(t.date_from), end = d(t.date_to || t.date_from);
    for (var i = 0; x <= end && i < 14; i++) { out.push(x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2)); x.setDate(x.getDate() + 1); }
    return out;
  }
  function mine() { try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch (_) { return []; } }
  function remember(tok, name) {
    var l = mine().filter(function (x) { return x.t !== tok; }); l.unshift({ t: tok, n: name, at: Date.now() });
    try { localStorage.setItem(MINE, JSON.stringify(l.slice(0, 20))); } catch (_) {}
  }
  function me() { try { return localStorage.getItem(ME + TOKEN) || ''; } catch (_) { return ''; } }
  function setMe(n) { try { localStorage.setItem(ME + TOKEN, n); } catch (_) {} }
  function names() { return S.people.map(function (p) { return p.name; }); }

  // ---------- portada ----------
  function home() {
    document.title = 'De Sortida · Menjar, compra i despeses de la colla';
    var l = mine();
    app.innerHTML =
      '<section class="hero"><h1>Organitzeu la sortida sense embolics</h1>' +
      '<p>Què menjarem, la llista de la compra, les intoleràncies de cadascú i qui deu què. Sense registrar-se: crees la sortida i passes l’enllaç pel grup de WhatsApp.</p>' +
      '<div class="emojis">🏕️🍝🛒💶</div></section>' +
      '<div class="feat"><div><b>🍽️</b>Proposeu plats i voteu-los</div><div><b>🛒</b>Llista de la compra compartida</div><div><b>🌾</b>Intoleràncies de tothom a la vista</div><div><b>💶</b>Despeses repartides: qui paga a qui</div></div>' +
      (l.length ? '<div class="card"><h2>Les meves sortides</h2><div class="trips">' + l.map(function (x) {
        return '<a href="?s=' + encodeURIComponent(x.t) + '"><span>' + esc(x.n) + '</span><span>→</span></a>'; }).join('') + '</div></div>' : '') +
      '<form class="card" id="new"><h2>Nova sortida</h2>' +
      '<label for="n">Com es diu?</label><input id="n" maxlength="80" placeholder="Cap de setmana amb els cosins" required>' +
      '<label for="pl">On aneu? <span class="muted">(opcional)</span></label><input id="pl" maxlength="120" placeholder="Casa rural a la Cerdanya">' +
      '<div class="row"><div><label for="f">Del</label><input id="f" type="date"></div><div><label for="t">Al</label><input id="t" type="date"></div></div>' +
      '<label for="pp">Qui hi ve? <span class="muted">(opcional, cadascú es pot afegir després)</span></label><input id="pp" placeholder="Els noms, separats per comes">' +
      '<button class="btn btn-sun btn-block" style="margin-top:16px">🎒 Crear la sortida</button></form>';
    $('f').onchange = function () { if (!$('t').value || $('t').value < $('f').value) $('t').value = $('f').value; };
    $('new').onsubmit = function (e) {
      e.preventDefault(); if (busy) return; busy = true;
      var people = $('pp').value.split(/[,\n]/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 40);
      rpc('sortida_create', { p_name: $('n').value, p_place: $('pl').value, p_from: $('f').value || null, p_to: $('t').value || null, p_people: people })
        .then(function (tok) { remember(tok, $('n').value.trim()); location.href = '?s=' + encodeURIComponent(tok) + '&nova=1'; })
        .catch(fail).then(function () { busy = false; });
    };
  }

  // ---------- la sortida ----------
  function load(quiet) {
    var v = version;
    return rpc('sortida_get', { p_token: TOKEN }).then(function (j) {
      // Si mentrestant s'ha canviat res o s'està escrivint, aquesta resposta ja és vella: no es pinta a sobre.
      if (quiet && (v !== version || editing || typing())) return;
      S = j; remember(TOKEN, j.trip.name); render(); })
      .catch(function (e) {
        if (quiet) return;
        app.innerHTML = '<div class="card"><h2>😕 Ups</h2><p>' + esc(ERR[e.code] || ERR.server) + '</p><a class="btn" href="./">Anar a l’inici</a></div>';
      });
  }
  function typing() { var a = document.activeElement; return !!(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)); }
  // Evita apuntar dues vegades el mateix si es toca el botó dos cops seguits.
  function once(btn, fn) {
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    var free = function () { btn.disabled = false; };
    fn().then(free, free);
  }
  function op(name, data) {
    version++;
    return rpc('sortida_op', { p_token: TOKEN, p_op: name, p_d: data || {} }).then(function (j) { version++; S = j; render(); return j; }).catch(function (e) { fail(e); throw e; });
  }
  function share() {
    var url = location.origin + location.pathname + '?s=' + encodeURIComponent(TOKEN);
    var text = '🎒 ' + S.trip.name + ': apunteu aquí què volem menjar, la compra i les despeses 👉 ' + url;
    if (navigator.share) return navigator.share({ title: S.trip.name, text: text }).catch(function () {});
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }
  function copy() {
    var url = location.origin + location.pathname + '?s=' + encodeURIComponent(TOKEN);
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('Enllaç copiat ✅'); }, function () { prompt('Copia l’enllaç:', url); });
  }

  // Desa el que s'estava escrivint als formularis abans de tornar a pintar, i ho torna a posar.
  function keep() {
    var v = {}; app.querySelectorAll('[data-keep]').forEach(function (el) { v[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
    var a = document.activeElement; return { v: v, focus: a && a.id && app.contains(a) ? a.id : null };
  }
  function restore(k) {
    Object.keys(k.v).forEach(function (id) { var el = $(id); if (!el) return; if (el.type === 'checkbox') el.checked = k.v[id]; else el.value = k.v[id]; });
    if (k.focus && $(k.focus)) $(k.focus).focus();
  }

  function render() {
    var k = keep(), t = S.trip, who = me();
    if (who && names().indexOf(who) < 0) { who = ''; setMe(''); }
    document.title = t.name + ' · De Sortida';
    $('mine-link').hidden = false;
    if (!who) return askWho(k);
    var counts = { colla: S.people.length, menjar: S.meals.length, compra: S.items.filter(function (i) { return !i.done; }).length, despeses: S.expenses.length };
    var TABS = [['menjar', '🍽️ Menjar'], ['compra', '🛒 Compra'], ['colla', '👥 Colla'], ['despeses', '💶 Despeses']];
    app.innerHTML =
      '<section class="trip-head"><h1>' + esc(t.name) + '</h1>' +
      '<div class="meta">' + [t.place && '📍 ' + esc(t.place), range(t) && '📅 ' + esc(range(t))].filter(Boolean).join(' · ') + '</div>' +
      '<div class="me">👋 Hola, <b>' + esc(who) + '</b> · <button class="linkbtn" id="not-me">No ets tu?</button></div>' +
      '<div class="acts"><button class="btn btn-sun btn-sm" id="share">📲 Passar l’enllaç a la colla</button><button class="btn btn-ghost btn-sm" id="copy">🔗 Copiar</button>' +
        '<button class="btn btn-ghost btn-sm" id="edit-trip">✏️ Editar</button></div></section>' +
      '<nav class="tabs" role="tablist">' + TABS.map(function (x) {
        return '<button role="tab" data-tab="' + x[0] + '" aria-selected="' + (tab === x[0]) + '">' + x[1] + (counts[x[0]] ? '<span class="n">' + counts[x[0]] + '</span>' : '') + '</button>'; }).join('') + '</nav>' +
      '<div id="pane">' + ({ menjar: paneMeals, compra: paneItems, colla: panePeople, despeses: paneExpenses })[tab](who) + '</div>';

    $('not-me').onclick = function () { setMe(''); render(); };
    $('share').onclick = share; $('copy').onclick = copy; $('edit-trip').onclick = editTrip;
    app.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { tab = b.dataset.tab; history.replaceState(null, '', '?s=' + encodeURIComponent(TOKEN) + '#' + tab); render(); }; });
    ({ menjar: bindMeals, compra: bindItems, colla: bindPeople, despeses: bindExpenses })[tab](who);
    restore(k);
  }

  // El primer cop que algú obre l'enllaç: «Qui ets?». Es guarda al mòbil i no es torna a preguntar.
  function askWho(k) {
    var t = S.trip;
    app.innerHTML =
      '<section class="trip-head"><h1>' + esc(t.name) + '</h1>' +
      '<div class="meta">' + [t.place && '📍 ' + esc(t.place), range(t) && '📅 ' + esc(range(t))].filter(Boolean).join(' · ') + '</div></section>' +
      '<div class="card who-card"><h2>👋 Hola! Qui ets?</h2><p class="muted" style="margin:0 0 12px">Toca el teu nom. Només t’ho preguntarem aquest cop.</p>' +
      (S.people.length ? '<div class="who-list">' + S.people.map(function (p) {
        return '<button class="who-btn" data-iam="' + esc(p.name) + '">🙂 ' + esc(p.name) + '</button>'; }).join('') + '</div>' : '') +
      '<form id="newme" class="row" style="margin-top:14px"><div><label for="wn">' + (S.people.length ? 'No surts a la llista? Escriu el teu nom' : 'Escriu el teu nom') + '</label>' +
      '<input id="wn" data-keep maxlength="40" placeholder="El teu nom" required></div><button class="btn">Sóc jo</button></form></div>';
    app.querySelectorAll('[data-iam]').forEach(function (b) { b.onclick = function () { setMe(b.dataset.iam); render(); }; });
    $('newme').onsubmit = function (e) {
      e.preventDefault();
      var n = $('wn').value.trim(); if (!n) return;
      var same = names().filter(function (x) { return x.toLowerCase() === n.toLowerCase(); })[0];
      if (same) { setMe(same); render(); return; }
      op('people.add', { name: n }).then(function () { setMe(n.slice(0, 40)); render(); toast('Benvingut/da, ' + n + '! 🎒'); });
    };
    restore(k);
  }

  function editTrip() {
    var t = S.trip; editing = true;
    $('pane').innerHTML = '<form class="card" id="tf"><h2>✏️ Editar la sortida</h2>' +
      '<label for="tn">Nom</label><input id="tn" maxlength="80" value="' + esc(t.name) + '">' +
      '<label for="tp">On</label><input id="tp" maxlength="120" value="' + esc(t.place || '') + '">' +
      '<div class="row"><div><label for="tf1">Del</label><input id="tf1" type="date" value="' + (t.date_from || '') + '"></div><div><label for="tt1">Al</label><input id="tt1" type="date" value="' + (t.date_to || '') + '"></div></div>' +
      '<div class="row" style="margin-top:14px"><button class="btn">Desar</button><button type="button" class="btn btn-ghost" id="tcancel">Cancel·lar</button></div></form>';
    $('tcancel').onclick = function () { editing = false; render(); };
    $('tf').onsubmit = function (e) { e.preventDefault(); editing = false; op('trip.edit', { name: $('tn').value, place: $('tp').value, date_from: $('tf1').value, date_to: $('tt1').value }).then(function () { toast('Desat ✅'); }); };
  }

  // ----- avís d'intoleràncies (surt a Menjar i a Compra) -----
  function dietAlert() {
    var by = {};
    S.people.forEach(function (p) { (p.diet || []).forEach(function (x) { (by[x] = by[x] || []).push(p.name); }); });
    var notes = S.people.filter(function (p) { return p.note; });
    var keys = Object.keys(by);
    if (!keys.length && !notes.length) return '';
    return '<div class="alert">⚠️ <b>Compte amb:</b> ' + keys.map(function (x) { return esc(DIET[x] || x) + ' (' + esc(by[x].join(', ')) + ')'; }).join(' · ') +
      (notes.length ? (keys.length ? '<br>' : '') + notes.map(function (p) { return '<b>' + esc(p.name) + ':</b> ' + esc(p.note); }).join(' · ') : '') + '</div>';
  }

  // ----- 🍽️ Menjar -----
  function paneMeals(who) {
    var days = tripDays(S.trip), groups = {}, order = [];
    S.meals.forEach(function (m) { var key = m.day || ''; if (!groups[key]) { groups[key] = []; order.push(key); } groups[key].push(m); });
    order.sort(function (a, b) { return a === '' ? 1 : b === '' ? -1 : a < b ? -1 : 1; });
    var slotIdx = {}; SLOTS.forEach(function (s, i) { slotIdx[s[0]] = i; });
    return dietAlert() +
      '<form class="card" id="mf"><h2>Què volem menjar?</h2><p class="muted" style="margin:0">Proposeu plats i voteu els que més us agradin ❤️. Marqueu amb ✅ els que farem.</p>' +
      '<label for="mt">Plat o idea</label><input id="mt" data-keep maxlength="80" placeholder="Paella, barbacoa, truita de patates…" required>' +
      '<div class="row"><div><label for="md">Dia</label><select id="md" data-keep><option value="">Qualsevol dia</option>' +
        days.map(function (x) { return '<option value="' + x + '">' + esc(dayName(x)) + '</option>'; }).join('') + '</select></div>' +
      '<div><label for="ms">Àpat</label><select id="ms" data-keep><option value="">—</option>' + SLOTS.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select></div>' +
      '<button class="btn">＋ Proposar</button></div></form>' +
      '<div class="card">' + (S.meals.length ? order.map(function (key) {
        var list = groups[key].slice().sort(function (a, b) { return (slotIdx[a.slot] ?? 9) - (slotIdx[b.slot] ?? 9) || (b.votes.length - a.votes.length); });
        return '<div class="day-h">' + (key ? esc(dayName(key)) : 'Sense dia') + '</div>' + list.map(function (m) {
          var on = who && m.votes.indexOf(who) >= 0;
          return '<div class="meal' + (m.chosen ? ' chosen' : '') + '"><button class="pick' + (m.chosen ? ' on' : '') + '" data-choose="' + m.id + '" title="Ho farem" aria-label="Marcar que ho farem">✅</button>' +
            '<div class="grow"><div class="title">' + esc(m.title) + '</div><div class="sub">' + [m.slot && SLOT[m.slot], m.by_name && 'proposat per ' + esc(m.by_name), m.votes.length && '❤️ ' + esc(m.votes.join(', '))].filter(Boolean).join(' · ') + '</div></div>' +
            '<button class="vote' + (on ? ' on' : '') + '" data-vote="' + m.id + '">' + (on ? '❤️' : '🤍') + ' ' + m.votes.length + '</button>' +
            '<button class="x" data-mdel="' + m.id + '" aria-label="Esborrar">🗑️</button></div>';
        }).join('');
      }).join('') : '<p class="empty">Encara no hi ha cap proposta. Sigues el primer! 🍳</p>') + '</div>';
  }
  function bindMeals(who) {
    $('mf').onsubmit = function (e) {
      e.preventDefault();
      op('meals.add', { title: $('mt').value, day: $('md').value, slot: $('ms').value, name: who }).then(function () { $('mt').value = ''; $('mt').focus(); });
    };
    app.querySelectorAll('[data-vote]').forEach(function (b) { b.onclick = function () {
      op('meals.vote', { id: b.dataset.vote, name: who }); }; });
    app.querySelectorAll('[data-choose]').forEach(function (b) { b.onclick = function () { op('meals.choose', { id: b.dataset.choose }); }; });
    app.querySelectorAll('[data-mdel]').forEach(function (b) { b.onclick = function () { if (confirm('Esborrar aquesta proposta?')) op('meals.del', { id: b.dataset.mdel }); }; });
  }

  // ----- 🛒 Compra -----
  function paneItems(who) {
    var pending = S.items.filter(function (i) { return !i.done; }), done = S.items.filter(function (i) { return i.done; });
    function row(i) {
      return '<li class="item' + (i.done ? ' done' : '') + '"><button class="tick" data-done="' + i.id + '" aria-pressed="' + !!i.done + '" aria-label="' + (i.done ? 'Desmarcar' : 'Marcar com a comprat') + '">' + (i.done ? '✓' : '') + '</button>' +
        '<div class="grow" data-done="' + i.id + '"><span>' + esc(i.text) + '</span>' + (i.qty ? ' <span class="sub">· ' + esc(i.qty) + '</span>' : '') + (i.done ? ' <span class="bought">comprat</span>' : '') + '</div>' +
        '<button class="who' + (i.who ? ' set' : '') + '" data-who="' + i.id + '">' + (i.who ? '🙋 ' + esc(i.who) : 'Qui ho porta?') + '</button>' +
        '<button class="x" data-idel="' + i.id + '" aria-label="Esborrar">✕</button></li>';
    }
    return dietAlert() +
      '<form class="card" id="if"><h2>Llista de la compra</h2>' +
      '<div class="row"><div style="flex:3 1 200px"><label for="it">Què cal?</label><input id="it" data-keep maxlength="80" placeholder="Pa, cervesa, carbó…" required></div>' +
      '<div style="flex:1 1 90px"><label for="iq">Quantitat</label><input id="iq" data-keep maxlength="20" placeholder="2 kg"></div>' +
      '<button class="btn">＋</button></div>' +
      '<p class="sub" style="margin:8px 0 0">Truc: pots escriure diverses coses separades per comes. Quan ho tingueu, toqueu el cercle per posar-hi el ✓.</p></form>' +
      '<div class="card">' + (pending.length ? '<ul class="list">' + pending.map(row).join('') + '</ul>' : '<p class="empty">' + (done.length ? 'Tot comprat! 🎉' : 'La llista és buida.') + '</p>') +
      (done.length ? '<div class="day-h">Ja ho tenim (' + done.length + ')</div><ul class="list">' + done.map(row).join('') + '</ul>' +
        '<button class="btn btn-ghost btn-sm" id="iclear" style="margin-top:10px">🧹 Treure el que ja tenim</button>' : '') + '</div>';
  }
  function bindItems(who) {
    $('if').onsubmit = function (e) {
      e.preventDefault();
      var parts = $('it').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 30), qty = $('iq').value;
      var chain = Promise.resolve();
      parts.forEach(function (p) { chain = chain.then(function () { return op('items.add', { text: p, qty: parts.length === 1 ? qty : '' }); }); });
      chain.then(function () { $('it').value = ''; $('iq').value = ''; $('it').focus(); }).catch(function () {});
    };
    app.querySelectorAll('[data-done]').forEach(function (c) { c.onclick = function () {
      var it = S.items.filter(function (i) { return i.id === c.dataset.done; })[0];
      if (it) op('items.edit', { id: it.id, done: !it.done }).then(function () { if (!it.done) toast('✅ ' + it.text + ': comprat'); });
    }; });
    app.querySelectorAll('[data-who]').forEach(function (b) { b.onclick = function () {
      var it = S.items.filter(function (i) { return i.id === b.dataset.who; })[0];
      op('items.edit', { id: it.id, name: it.who === who ? '' : who });
    }; });
    app.querySelectorAll('[data-idel]').forEach(function (b) { b.onclick = function () { op('items.del', { id: b.dataset.idel }); }; });
    if ($('iclear')) $('iclear').onclick = function () { op('items.clear'); };
  }

  // ----- 👥 Colla -----
  function panePeople() {
    return '<div class="card"><h2>Qui hi ve</h2><p class="muted" style="margin:0">Toca les intoleràncies o el que no menja cadascú. Així tothom ho veu quan proposa plats i fa la compra.</p>' +
      (S.people.length ? S.people.map(function (p) {
        return '<div class="person"><div class="name"><span class="grow">🙂 ' + esc(p.name) + '</span><button class="x" data-pdel="' + p.id + '" aria-label="Treure">✕</button></div>' +
          '<div class="chips">' + DIETS.map(function (x) {
            return '<button class="chip" data-diet="' + p.id + '" data-k="' + x[0] + '" aria-pressed="' + ((p.diet || []).indexOf(x[0]) >= 0) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
          '<input class="pnote" data-note="' + p.id + '" maxlength="200" placeholder="Altres: al·lèrgia a…, no li agrada…" value="' + esc(p.note || '') + '" style="margin-top:8px">' +
          '</div>';
      }).join('') : '<p class="empty">Encara no hi ha ningú.</p>') +
      '<form id="pf" class="row" style="margin-top:12px"><div><label for="pn">Afegir algú</label><input id="pn" data-keep maxlength="40" placeholder="Nom" required></div><button class="btn">＋ Afegir</button></form></div>';
  }
  function bindPeople() {
    $('pf').onsubmit = function (e) {
      e.preventDefault();
      var n = $('pn').value.trim().toLowerCase();
      if (names().some(function (x) { return x.toLowerCase() === n; })) { toast('Ja hi ha algú amb aquest nom. Afegeix-hi el cognom.', true); return; }
      op('people.add', { name: $('pn').value }).then(function () { $('pn').value = ''; $('pn').focus(); }); };
    function save(id, patch) {
      var p = S.people.filter(function (x) { return x.id === id; })[0];
      return op('people.edit', Object.assign({ id: id, name: p.name, diet: p.diet || [], note: p.note || '' }, patch));
    }
    app.querySelectorAll('[data-diet]').forEach(function (b) { b.onclick = function () {
      var p = S.people.filter(function (x) { return x.id === b.dataset.diet; })[0], d = (p.diet || []).slice(), i = d.indexOf(b.dataset.k);
      if (i >= 0) d.splice(i, 1); else d.push(b.dataset.k);
      save(p.id, { diet: d });
    }; });
    app.querySelectorAll('[data-note]').forEach(function (inp) { inp.onchange = function () { save(inp.dataset.note, { note: inp.value }).then(function () { toast('Desat ✅'); }); }; });
    app.querySelectorAll('[data-pdel]').forEach(function (b) { b.onclick = function () {
      var p = S.people.filter(function (x) { return x.id === b.dataset.pdel; })[0];
      var used = S.expenses.some(function (e) { return e.paid_by === p.name || (e.split || []).indexOf(p.name) >= 0; });
      if (used) { toast(p.name + ' surt en alguna despesa: esborra-la primer, o els comptes no quadrarien.', true); return; }
      if (confirm('Treure ' + p.name + ' de la sortida?')) op('people.del', { id: p.id });
    }; });
  }

  // ----- 💶 Despeses -----
  function balances() {
    var all = names(), bal = {}, paid = {}, owed = {}, total = 0;
    all.forEach(function (n) { bal[n] = 0; paid[n] = 0; owed[n] = 0; });
    S.expenses.forEach(function (e) {
      var amt = Number(e.amount), pay = e.kind === 'pagament';
      var among = (e.split && e.split.length ? e.split : all).filter(function (n) { return n in bal; });
      if (!among.length) return;
      if (e.paid_by in bal) bal[e.paid_by] += amt;
      var share = amt / among.length;
      among.forEach(function (n) { bal[n] -= share; if (!pay) owed[n] += share; });
      if (!pay) { total += amt; if (e.paid_by in paid) paid[e.paid_by] += amt; }
    });
    // Qui paga a qui: els que deuen paguen als que han avançat diners (amb el mínim de pagaments).
    // Els cèntims solts de dividir (10 € entre 3) no són cap deute.
    var cred = [], debt = [], moves = [], tiny = Math.max(0.011, all.length * 0.005 + 0.001);
    all.forEach(function (n) { if (Math.abs(bal[n]) < tiny) bal[n] = 0; });
    Object.keys(bal).forEach(function (n) { var v = Math.round(bal[n] * 100) / 100; if (v > 0.004) cred.push([n, v]); else if (v < -0.004) debt.push([n, -v]); });
    cred.sort(function (a, b) { return b[1] - a[1]; }); debt.sort(function (a, b) { return b[1] - a[1]; });
    var i = 0, j = 0;
    while (i < debt.length && j < cred.length) {
      var x = Math.round(Math.min(debt[i][1], cred[j][1]) * 100) / 100;
      if (x > 0.004) moves.push([debt[i][0], cred[j][0], x]);
      debt[i][1] -= x; cred[j][1] -= x;
      if (debt[i][1] < 0.005) i++; if (cred[j][1] < 0.005) j++;
    }
    return { bal: bal, paid: paid, owed: owed, total: total, moves: moves };
  }
  // Gràfica: una barra per persona amb el que ha pagat, i una marca amb el que li toca pagar.
  function chart(b) {
    var all = names(), max = 0;
    all.forEach(function (n) { max = Math.max(max, b.paid[n], b.owed[n]); });
    if (!(max > 0)) return '';
    return '<div class="card"><h2>📊 Qui ha pagat què</h2>' +
      '<div class="legend"><span><i class="lg-bar"></i>Ha pagat</span><span><i class="lg-tick"></i>Li toca</span></div>' +
      '<div class="chart" role="img" aria-label="Quant ha pagat cadascú i quant li toca">' + all.map(function (n) {
        var pw = b.paid[n] / max * 100, ow = b.owed[n] / max * 100;
        var tip = n + ': ha pagat ' + euros(b.paid[n]) + ', li toca ' + euros(b.owed[n]);
        return '<div class="ch-row" title="' + esc(tip) + '" tabindex="0"><div class="ch-name">' + esc(n) + '</div>' +
          '<div class="ch-track"><div class="ch-bar" style="width:' + pw.toFixed(1) + '%"></div>' +
          (b.owed[n] > 0 ? '<div class="ch-tick" style="left:' + ow.toFixed(1) + '%"></div>' : '') + '</div>' +
          '<div class="ch-val">' + euros(b.paid[n]) + '<span class="sub">de ' + euros(b.owed[n]) + '</span></div></div>';
      }).join('') + '</div></div>';
  }
  function paneExpenses(who) {
    var b = balances(), all = names();
    var spends = S.expenses.filter(function (e) { return e.kind !== 'pagament'; }), pays = S.expenses.filter(function (e) { return e.kind === 'pagament'; });
    return '<form class="card" id="ef"><h2>Afegir una despesa</h2>' +
      '<div class="row"><div style="flex:2 1 180px"><label for="et">Concepte</label><input id="et" data-keep maxlength="80" placeholder="Súper, gasolina, casa…" required></div>' +
      '<div><label for="ea">Import (€)</label><input id="ea" data-keep type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0,00" required></div></div>' +
      '<label for="ep">Qui ha pagat?</label><select id="ep" data-keep required><option value="">Tria…</option>' + all.map(function (n) { return '<option' + (n === who ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' +
      '<label>Entre qui es reparteix?</label><div class="splits">' + all.map(function (n, i) {
        return '<label><input type="checkbox" id="es-' + esc(S.people[i].id) + '" data-keep data-split value="' + esc(n) + '" checked>' + esc(n) + '</label>'; }).join('') + '</div>' +
      '<button class="btn btn-block" style="margin-top:14px">＋ Afegir la despesa</button></form>' +
      (spends.length ?
        '<div class="card"><div class="total"><span>Total de la sortida</span><span>' + euros(b.total) + '</span></div>' +
        '<p class="sub" style="margin:2px 0 0">' + (all.length ? 'Uns ' + euros(b.total / all.length) + ' per persona si es reparteix entre tothom.' : '') + '</p></div>' +
        chart(b) +
        '<div class="card"><h2>🤝 Per quedar en paus</h2>' + (b.moves.length ? '<p class="sub" style="margin:0 0 6px">Quan algú hagi fet el Bizum, toqueu «Pagat».</p><ul class="list settle">' + b.moves.map(function (m, i) {
          return '<li><span class="grow">' + esc(m[0]) + ' → ' + esc(m[1]) + '</span><span class="amount">' + euros(m[2]) + '</span>' +
            '<button class="btn btn-sm" data-settle="' + i + '">✅ Pagat</button></li>'; }).join('') + '</ul>' : '<p class="empty">Esteu en paus! 🙌</p>') +
        (pays.length ? '<div class="day-h">Ja pagat</div><ul class="list">' + pays.slice().reverse().map(function (e) {
          return '<li class="paid-row"><span class="grow">✅ ' + esc(e.paid_by) + ' → ' + esc((e.split || [])[0] || '') + '</span><span class="amount">' + euros(Number(e.amount)) + '</span>' +
            '<button class="x" data-edel="' + e.id + '" data-pay="1" aria-label="Desfer">↩️</button></li>'; }).join('') + '</ul>' : '') +
        '<div class="day-h">Com està cadascú</div>' + all.map(function (n) {
          var v = Math.round(b.bal[n] * 100) / 100;
          return '<div class="bal"><span>' + esc(n) + '</span><span class="' + (v > 0 ? 'pos' : v < 0 ? 'neg' : '') + '">' + (v > 0 ? 'li deuen ' + euros(v) : v < 0 ? 'deu ' + euros(-v) : 'en paus ✓') + '</span></div>'; }).join('') + '</div>' +
        '<div class="card"><h2>Despeses</h2><ul class="list">' + spends.slice().reverse().map(function (e) {
          return '<li><div class="grow"><b>' + esc(e.title) + '</b><div class="sub">Ha pagat ' + esc(e.paid_by) + ' · ' + (e.split && e.split.length && e.split.length < all.length ? 'entre ' + esc(e.split.join(', ')) : 'entre tothom') + '</div></div>' +
            '<span class="amount">' + euros(Number(e.amount)) + '</span><button class="x" data-edel="' + e.id + '" aria-label="Esborrar">🗑️</button></li>'; }).join('') + '</ul></div>'
        : '<div class="card"><p class="empty">Encara no hi ha despeses. Quan algú pagui alguna cosa, apunteu-la aquí i us direm qui ha de pagar a qui. 💶</p></div>');
  }
  function bindExpenses() {
    $('ef').onsubmit = function (e) {
      e.preventDefault();
      var split = [].slice.call(app.querySelectorAll('[data-split]')).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
      if (!split.length) { toast('Tria entre qui es reparteix', true); return; }
      var amount = parseFloat(String($('ea').value).replace(',', '.'));
      if (!(amount > 0)) { toast('Posa l’import', true); return; }
      once($('ef').querySelector('.btn-block'), function () {
        return op('expenses.add', { title: $('et').value, amount: amount, name: $('ep').value, split: split.length === S.people.length ? [] : split })
          .then(function () {
            $('et').value = ''; $('ea').value = '';
            app.querySelectorAll('[data-split]').forEach(function (c) { c.checked = true; });   // la següent, entre tothom
            toast('Despesa afegida ✅');
          });
      });
    };
    app.querySelectorAll('[data-edel]').forEach(function (b) { b.onclick = function () {
      if (confirm(b.dataset.pay ? 'Desfer aquest pagament? Tornarà a sortir com a pendent.' : 'Esborrar aquesta despesa?')) op('expenses.del', { id: b.dataset.edel });
    }; });
    var moves = balances().moves;
    app.querySelectorAll('[data-settle]').forEach(function (b) { b.onclick = function () {
      var m = moves[Number(b.dataset.settle)];
      if (!m || !confirm(m[0] + ' ja ha pagat ' + euros(m[2]) + ' a ' + m[1] + '?')) return;
      once(b, function () {
        return op('expenses.add', { kind: 'pagament', title: 'Pagament', amount: m[2], name: m[0], split: [m[1]] }).then(function () { toast('✅ Apuntat: ' + m[0] + ' → ' + m[1]); });
      });
    }; });
  }

  // ---------- inici ----------
  if (!TOKEN) { home(); return; }
  var h = location.hash.slice(1); if (['menjar', 'compra', 'colla', 'despeses'].indexOf(h) >= 0) tab = h;
  load().then(function () {
    if (/[?&]nova=1/.test(location.search)) {
      history.replaceState(null, '', '?s=' + encodeURIComponent(TOKEN));
      toast('Sortida creada! Ara passa l’enllaç a la colla 📲');
    }
  });
  // Es va actualitzant sola: el que apunten els altres apareix en uns segons.
  setInterval(function () {
    if (document.hidden || !S || editing) return;
    if (typing()) return;
    load(true);
  }, 8000);
})();
