// Editar l'app des de la mateixa app: si el PROPIETARI (amb la sessió iniciada en aquest mòbil) toca un text,
// una icona, un preu o una foto, al costat hi surt un botonet «✏️ Editar» i ho canvia allà mateix, sense
// tornar a passar per tot l'assistent de crear l'app. Si torna a tocar el mateix, fa el que faria normalment
// (obrir el servei, el producte…). Els clients no veuen res de tot això.
// Cada app marca el que es pot editar amb data-ed="camí.dins.de.la.config" i data-et="tipus":
//   text · tr (text en cada idioma de l'app) · long (text llarg, en cada idioma) · price · number · emoji · image · logo
// i crida InlineEdit.start({ slug, get: () => config, apply: config => {…repintar…} }) un cop carregada.
const InlineEdit = (() => {
  let biz = null, uid = null, opts = null, armed = null, chip = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LANGS = { ca: 'Català', es: 'Castellà', en: 'Anglès', fr: 'Francès' };
  const EMOJIS = ['✂️', '💈', '🧔‍♂️', '🧔', '💇‍♂️', '💇‍♀️', '💇', '👨', '🪒', '💅', '💆', '💆‍♂️', '🧴', '💄', '🧖', '💪', '🏋️', '🧘', '🦷', '🩺', '🐶', '🐱', '📸', '🎨', '🔧', '🚗', '🧹', '👶', '⭐', '✨', '❤️', '🔥', '🌿', '🌸', '☕', '🍰', '🍕', '🍷', '🎁', '📅', '🙋', '🙋‍♀️', '👩', '🧑', '👨‍🦱', '👩‍🦰', '🧑‍🎨', '🍞', '🥐', '🥖', '🧁', '🎂', '🍩', '🍪', '🥗', '🍔', '🍝', '🍣', '🥘', '🍤', '🥩', '🍳', '🥪', '🍺', '🍹', '🧃', '🍦', '👕', '👟', '👜', '💍', '🕯️', '🪴', '📚', '🧸', '🎟️', '🎤', '🎸', '🎭', '🎉', '🏆', '⚽', '🎶'];

  const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function set(o, path, v) {
    const ks = path.split('.');
    const last = ks.pop();
    // Crea el que falti pel camí (p. ex. la primera foto de la galeria: gallery.0)
    const parent = ks.reduce((a, k, i) => (a[k] ??= /^\d+$/.test(ks[i + 1] ?? last) ? [] : {}), o);
    const empty = v === undefined || v === null || v === '';
    if (Array.isArray(parent) && /^\d+$/.test(last)) { if (empty) parent.splice(Number(last), 1); else parent[Number(last)] = v; }
    else if (empty) delete parent[last]; else parent[last] = v;
  }

  const css = `
    .ie-chip-row{position:fixed;z-index:9000;display:flex;gap:6px;animation:ie-pop .15s ease}
    .ie-chip-row .ie-chip{position:static;animation:none}
    .ie-chip.del{background:#b91c1c}
    .ie-del{background:#b91c1c;color:#fff}
    .ie-emojis button.on{outline:3px solid #111;background:#fff}
    .ie-chip{position:fixed;z-index:9000;display:flex;align-items:center;gap:5px;padding:9px 14px;border-radius:999px;border:0;font:800 .95rem system-ui,sans-serif;background:#111;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.35);cursor:pointer;animation:ie-pop .15s ease;white-space:nowrap}
    @keyframes ie-pop{from{transform:scale(.7);opacity:0}to{transform:none;opacity:1}}
    .ie-armed{outline:3px solid #111;outline-offset:2px;border-radius:12px}
    .ie-owner [data-ed]:empty{display:inline-block;min-width:60px;min-height:1.2em}
    .ie-modal{position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;font-family:system-ui,sans-serif}
    .ie-sheet{background:#fff;color:#111;width:100%;max-width:520px;border-radius:22px 22px 0 0;padding:20px 18px calc(18px + env(safe-area-inset-bottom));max-height:88vh;overflow:auto;animation:ie-up .2s ease}
    @keyframes ie-up{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}
    .ie-sheet h3{font-size:1.15rem;margin:0 0 12px}
    .ie-sheet label{display:block;font-size:.85rem;font-weight:700;margin:12px 0 6px;color:#444}
    .ie-sheet input,.ie-sheet textarea{width:100%;box-sizing:border-box;font:inherit;font-size:1.05rem;padding:12px;border:1px solid #ddd;border-radius:12px;background:#fafafa;color:#111}
    .ie-row{display:flex;gap:10px;margin-top:16px}
    .ie-row button{flex:1;padding:15px;border-radius:14px;border:0;font:800 1rem system-ui,sans-serif;cursor:pointer}
    .ie-save{background:#111;color:#fff}.ie-cancel{background:#eee;color:#111}
    .ie-emojis{display:grid;grid-template-columns:repeat(8,1fr);gap:6px;margin-top:10px}
    .ie-emojis button{font-size:1.5rem;padding:6px 0;border-radius:10px;border:1px solid #eee;background:#fafafa;cursor:pointer}
    .ie-prev{width:100%;height:150px;border-radius:14px;background:#eee center/cover no-repeat;margin-bottom:10px}
    .ie-prev.sq{width:110px;height:110px}
    .ie-file{display:block;text-align:center;padding:14px;border-radius:14px;border:2px dashed #bbb;font-weight:800;cursor:pointer}
    .ie-link{background:none;border:0;color:#b91c1c;font-weight:700;margin-top:12px;cursor:pointer;font-size:.95rem}
    .ie-err{color:#b91c1c;font-size:.9rem;margin-top:8px}
    .ie-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:9600;background:#111;color:#fff;padding:12px 18px;border-radius:999px;font:700 .95rem system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3)}
  `;

  // Els botons només del propietari («📷 Foto de portada»…) amagats sempre per als clients.
  { const st = document.createElement('style'); st.textContent = '.ie-only{display:none!important}.ie-owner .ie-only{display:inline-flex!important}.ie-addbtn{width:100%;justify-content:center;align-items:center;gap:6px;padding:13px;margin:2px 0 14px;border-radius:14px;border:1.5px solid rgba(0,0,0,.12);background:rgba(0,0,0,.035);color:inherit;font-family:inherit;font-weight:800;font-size:1rem;cursor:pointer}.ie-pill{align-items:center;gap:6px;margin-top:10px;padding:7px 13px;border-radius:999px;background:rgba(255,255,255,.22);color:#fff;font-weight:700;font-size:.85rem;text-shadow:none}'; (document.head || document.documentElement).appendChild(st); }

  function toast(msg, ms = 2200) {
    const el = document.createElement('div');
    el.className = 'ie-toast'; el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  async function start(o) {
    opts = o;
    if (typeof Remote === 'undefined' || !Remote.isRemote(o.slug)) return;
    try {
      const s = await Remote.session();
      if (!s) return;
      const b = await Remote.ownerBusiness(o.slug);
      if (!b || b.owner_id !== s.user.id) return;     // l'equip pot gestionar, però canviar l'app és del propietari
      biz = b; uid = s.user.id;
    } catch (_) { return; }
    // Només en MODE EDITAR: s'hi entra des del panell del negoci («✏️ Editar l'app» → ?edita=1) i dura mentre
    // no se surti (o es tanqui la pestanya). Fora d'aquest mode, el propietari fa servir l'app com un client més.
    const KEY = 'creatuapp:edita:' + o.slug;
    try { if (new URLSearchParams(location.search).get('edita') === '1') sessionStorage.setItem(KEY, '1'); } catch (_) {}
    let on = false; try { on = sessionStorage.getItem(KEY) === '1'; } catch (_) {}
    if (!on) return;
    editBar(o.slug, KEY);
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    document.body.classList.add('ie-owner');
    // El primer cop, una pista perquè el propietari sàpiga que pot tocar les coses per canviar-les
    try {
      if (!localStorage.getItem('creatuapp:ie-hint')) {
        localStorage.setItem('creatuapp:ie-hint', '1');
        setTimeout(() => toast('✏️ Toca un text, una icona o una foto per canviar-ho', 4500), 800);
      }
    } catch (_) {}
    document.addEventListener('click', e => {
      if (chip && e.target instanceof Node && chip.contains(e.target)) return;     // el propi botonet
      const add = e.target instanceof Element && e.target.closest('[data-ie-add]');
      if (add) { e.preventDefault(); e.stopPropagation(); hideChip(); addItem(add.dataset.ieAdd, add.dataset.cat, add.dataset.kind); return; }
      const el = e.target instanceof Element && e.target.closest('[data-ed]');
      if (!el || el === armed) { hideChip(); return; }   // segon toc al mateix: fa el que faria normalment
      e.preventDefault(); e.stopPropagation();
      // Els botons que només veu el propietari («📷 Foto de portada», «Afegir l'adreça») ja són per editar
      if (el.classList.contains('ie-only')) { hideChip(); edit(el.dataset.ed, el.dataset.et || 'text', el.dataset.label || ''); return; }
      showChip(el);
    }, true);
    addEventListener('scroll', hideChip, { passive: true });
    addEventListener('resize', hideChip);
  }

  // Barra de dalt del mode editar: tornar al panell, l'assistent (horaris, equip…) o sortir.
  function editBar(slug, KEY) {
    const bar = document.createElement('div');
    bar.className = 'ie-bar';
    const q = encodeURIComponent(slug);
    bar.innerHTML = `<span>✏️ <b>Mode editar</b> · toca el que vulguis canviar</span><a href="admin.html?c=${q}">🛠️ Panell</a><a href="../../crea/?editar=${q}">⚙️ Més opcions</a><button type="button">Sortir</button>`;
    bar.querySelector('button').onclick = () => { try { sessionStorage.removeItem(KEY); } catch (_) {} location.href = location.pathname + '?c=' + q; };
    const st = document.createElement('style');
    st.textContent = '.ie-bar{position:fixed;top:0;left:0;right:0;z-index:8999;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;padding-top:calc(8px + env(safe-area-inset-top));background:#111;color:#fff;font:600 .9rem system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3)}'
      + '.ie-bar span{flex:1 1 180px}.ie-bar a,.ie-bar button{padding:7px 12px;border-radius:999px;border:0;background:rgba(255,255,255,.16);color:#fff;font:700 .85rem system-ui,sans-serif;text-decoration:none;cursor:pointer}'
      + '.ie-bar button{background:#fff;color:#111}';
    document.head.appendChild(st);
    document.body.appendChild(bar);
    // Deixar lloc a dalt perquè la barra no tapi res (al mòbil pot fer dues línies)
    const fit = () => { document.body.style.paddingTop = bar.offsetHeight + 'px'; };
    fit(); addEventListener('resize', fit);
  }

  // El botonet «✏️ Editar» just al costat del que s'ha tocat (a la dreta, o a sota si no hi cap).
  function showChip(el) {
    hideChip();
    armed = el;
    const mk = (cls, text, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.textContent = text;
      b.onclick = e => { e.preventDefault(); e.stopPropagation(); const t = armed; hideChip(); fn(t); };
      return b;
    };
    const editBtn = mk('ie-chip', '✏️ Editar', t => edit(t.dataset.ed, t.dataset.et || 'text', t.dataset.label || ''));
    editBtn.setAttribute('aria-label', 'Editar: ' + (el.dataset.label || ''));
    // Un servei, plat, producte o tipus d'entrada també es pot esborrar
    const item = /^(services|products)\.(\d+)\./.exec(el.dataset.ed || '');
    if (item) {
      chip = document.createElement('div');
      chip.className = 'ie-chip-row';
      chip.append(editBtn, mk('ie-chip del', '🗑️ Esborrar', () => removeItem(item[1], Number(item[2]))));
    } else chip = editBtn;
    document.body.appendChild(chip);
    el.classList.add('ie-armed');
    // Mida del text de dins (no de tota la caixa): així el botó queda just al final de la paraula
    let r = el.getBoundingClientRect();
    const w = chip.offsetWidth, h = chip.offsetHeight, vw = innerWidth, vh = innerHeight;
    let left, top;
    if ((el.dataset.et || '') === 'emoji' || (el.dataset.et || '') === 'image' || (el.dataset.et || '') === 'logo') {
      // Requadre del dibuix (o foto): el botó just a sota del requadre, enganxat, no a l'altra punta de la pantalla
      left = Math.min(Math.max(8, r.left), vw - w - 8); top = r.bottom + 6;
    } else {
      try { const rg = document.createRange(); rg.selectNodeContents(el); const tr = rg.getBoundingClientRect(); if (tr.width && tr.height) r = tr; } catch (_) {}
      left = r.right + 8; top = r.top + r.height / 2 - h / 2;
      if (left + w > vw - 8) { left = Math.min(Math.max(8, r.left), vw - w - 8); top = r.bottom + 6; }
    }
    if (top + h > vh - 8) top = r.top - h - 6;
    chip.style.left = Math.round(left) + 'px'; chip.style.top = Math.round(Math.max(8, top)) + 'px';
  }
  function hideChip() { if (chip) chip.remove(); if (armed) armed.classList.remove('ie-armed'); chip = null; armed = null; }

  function modal(html, focus = true) {
    close();
    const m = document.createElement('div');
    m.className = 'ie-modal'; m.id = 'ie-modal';
    m.innerHTML = `<div class="ie-sheet" role="dialog" aria-modal="true">${html}</div>`;
    m.addEventListener('click', e => { if (e.target === m) close(); });
    document.body.appendChild(m);
    const f = focus && m.querySelector('input,textarea'); if (f && f.type !== 'file') setTimeout(() => f.focus(), 50);
    return m;
  }
  function close() { const m = document.getElementById('ie-modal'); if (m) m.remove(); }
  const buttons = `<p class="ie-err" id="ie-err"></p><div class="ie-row"><button type="button" class="ie-cancel" onclick="InlineEdit.close()">Cancel·lar</button><button type="button" class="ie-save" id="ie-save">Desar</button></div>`;

  // Desa el canvi a la configuració del negoci i el mostra a l'app (sense recarregar).
  async function save(changes) {
    const cfg = JSON.parse(JSON.stringify(biz.config || {}));
    for (const [path, v] of changes) set(cfg, path, v);
    const b = document.getElementById('ie-save');
    if (b) { b.disabled = true; b.textContent = 'Desant…'; }
    try {
      await Remote.saveConfig(biz.id, cfg);
    } catch (_) {
      if (b) { b.disabled = false; b.textContent = 'Desar'; }
      const err = document.getElementById('ie-err'); if (err) err.textContent = "No s'ha pogut desar. Revisa la connexió i torna-ho a provar.";
      return;
    }
    biz.config = cfg;
    const live = opts.get();
    for (const [path, v] of changes) set(live, path, v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
    close();
    opts.apply(live);
    toast('✅ Desat');
  }

  function edit(path, type, label) {
    const cfg = biz.config || {};
    const cur = get(cfg, path);
    const langs = (cfg.languages && cfg.languages.length ? cfg.languages : ['ca']);
    const title = label || 'Canviar';
    if (type === 'tr' || type === 'long') {
      const obj = cur && typeof cur === 'object' ? cur : { [langs[0]]: cur || '' };
      const field = l => type === 'long'
        ? `<textarea id="ie-${l}" rows="3">${esc(obj[l] || '')}</textarea>`
        : `<input id="ie-${l}" value="${esc(obj[l] || '')}" maxlength="140">`;
      modal(`<h3>${esc(title)}</h3>${langs.map(l => (langs.length > 1 ? `<label for="ie-${l}">${LANGS[l] || l}</label>` : '') + field(l)).join('')}${buttons}`);
      document.getElementById('ie-save').onclick = () => {
        const v = {}; langs.forEach(l => { const x = document.getElementById('ie-' + l).value.trim(); if (x) v[l] = x; });
        save([[path, Object.keys(v).length ? v : null]]);
      };
    } else if (type === 'price' || type === 'number') {
      modal(`<h3>${esc(title)}</h3><input id="ie-v" type="number" inputmode="decimal" min="0" step="${type === 'price' ? '0.5' : '5'}" value="${esc(cur ?? '')}">${buttons}`);
      document.getElementById('ie-save').onclick = () => {
        const n = Number(String(document.getElementById('ie-v').value).replace(',', '.'));
        if (!isFinite(n) || n < 0 || (type === 'number' && n < 5)) { document.getElementById('ie-err').textContent = type === 'number' ? 'Posa els minuts (5 o més).' : 'Posa un preu vàlid.'; return; }
        save([[path, type === 'number' ? Math.round(n) : Math.round(n * 100) / 100]]);
      };
    } else if (type === 'emoji') {
      emojiModal(title, cur, v => save([[path, v]]));
    } else if (type === 'logo') {
      // El logo pot ser una foto o una icona: si hi ha foto, mana la foto.
      modal(`<h3>Logo o icona</h3>
        ${cfg.logoImg ? `<div class="ie-prev sq" style="background-image:url('${esc(cfg.logoImg)}')"></div>` : ''}
        <label class="ie-file">🖼️ ${cfg.logoImg ? 'Canviar el logo' : 'Pujar el logo'}<input type="file" accept="image/*" id="ie-file" hidden></label>
        ${cfg.logoImg ? `<button type="button" class="ie-link" id="ie-rm">Treure el logo i fer servir una icona</button>` : `<label>O tria una icona</label><div class="ie-emojis">${EMOJIS.map(e => `<button type="button" data-e="${e}">${e}</button>`).join('')}</div>`}
        <p class="ie-err" id="ie-err"></p><div class="ie-row"><button type="button" class="ie-cancel" onclick="InlineEdit.close()">Tancar</button></div>`);
      document.getElementById('ie-file').onchange = e => upload(e.target.files[0], 'logoImg', { max: 320, square: true });
      const rm = document.getElementById('ie-rm'); if (rm) rm.onclick = () => save([['logoImg', null]]);
      document.querySelectorAll('.ie-emojis button').forEach(b => { b.onclick = () => save([['logo', b.dataset.e]]); });
    } else if (type === 'image') {
      modal(`<h3>${esc(title)}</h3>
        ${cur ? `<div class="ie-prev" style="background-image:url('${esc(cur)}')"></div>` : ''}
        <label class="ie-file">📷 ${cur ? 'Canviar la foto' : 'Pujar una foto'}<input type="file" accept="image/*" id="ie-file" hidden></label>
        ${cur ? `<button type="button" class="ie-link" id="ie-rm">Treure la foto</button>` : ''}
        <p class="ie-err" id="ie-err"></p><div class="ie-row"><button type="button" class="ie-cancel" onclick="InlineEdit.close()">Tancar</button></div>`);
      document.getElementById('ie-file').onchange = e => upload(e.target.files[0], path, { max: 1400, square: false });
      const rm = document.getElementById('ie-rm'); if (rm) rm.onclick = () => save([[path, null]]);
    } else {
      modal(`<h3>${esc(title)}</h3><input id="ie-v" value="${esc(cur ?? '')}" maxlength="140">${buttons}`);
      document.getElementById('ie-save').onclick = () => {
        const v = document.getElementById('ie-v').value.trim();
        if (!v && path === 'name') { document.getElementById('ie-err').textContent = 'El nom no pot quedar buit.'; return; }
        save([[path, v || null]]);
      };
    }
  }

  const nameOf = it => { const n = it && it.name; return n && typeof n === 'object' ? (n.ca || Object.values(n)[0] || '') : String(n || ''); };

  // Esborrar un servei / plat / producte / tipus d'entrada (amb confirmació).
  function removeItem(list, idx) {
    const cfg = biz.config || {};
    const it = (cfg[list] || [])[idx];
    if (!it) return;
    modal(`<h3>Esborrar «${esc(nameOf(it))}»?</h3><p style="margin:0;color:#555">Els clients ja no el veuran. Les reserves i comandes que ja s'han fet no canvien.</p>
      <p class="ie-err" id="ie-err"></p><div class="ie-row"><button type="button" class="ie-cancel" onclick="InlineEdit.close()">Cancel·lar</button><button type="button" class="ie-del" id="ie-save">🗑️ Esborrar</button></div>`, false);
    document.getElementById('ie-save').onclick = () => {
      const changes = [[list, (cfg[list] || []).filter((_, i) => i !== idx)]];
      // Tanda: treure'l també de la llista de serveis de cada persona de l'equip
      if (list === 'services' && Array.isArray(cfg.staff)) changes.push(['staff', cfg.staff.map(p => ({ ...p, services: (p.services || []).filter(id => id !== it.id) }))]);
      save(changes).then(() => toast('🗑️ Esborrat'));
    };
  }

  // Afegir-ne un de nou a una secció: nom, preu (i durada si és un servei) i un dibuix.
  const KINDS = {
    service: { title: 'Nou servei', base: () => ({ active: true, duration: 30 }), emoji: '✂️' },
    dish: { title: 'Nou plat', base: () => ({ available: true, allergens: [], tags: [] }), emoji: '🍽️' },
    product: { title: 'Nou producte', base: () => ({ stock: null, active: true }), emoji: '🛍️' },
    ticket: { title: "Nou tipus d'entrada", base: () => ({ stock: 100, active: true }), emoji: '🎟️' }
  };
  function addItem(list, cat, kind) {
    if (list !== 'services' && list !== 'products') return;
    const K = KINDS[kind] || KINDS.product;
    let pick = K.emoji;
    modal(`<h3>${K.title}</h3>
      <label for="ie-n">Nom</label><input id="ie-n" maxlength="80" autocomplete="off">
      <div style="display:flex;gap:10px"><div style="flex:1"><label for="ie-p">Preu (€)</label><input id="ie-p" type="number" inputmode="decimal" min="0" step="0.5"></div>
      ${kind === 'service' ? '<div style="flex:1"><label for="ie-d">Durada (minuts)</label><input id="ie-d" type="number" inputmode="numeric" min="5" step="5" value="30"></div>' : ''}</div>
      ${kind === 'ticket' ? '' : `<label>Dibuix</label><div class="ie-emojis">${EMOJIS.map(e => `<button type="button" data-e="${e}" class="${e === pick ? 'on' : ''}">${e}</button>`).join('')}</div>`}
      ${buttons}`);
    document.querySelectorAll('.ie-emojis button').forEach(b => { b.onclick = () => { pick = b.dataset.e; document.querySelectorAll('.ie-emojis button').forEach(x => x.classList.toggle('on', x === b)); }; });
    document.getElementById('ie-save').onclick = () => {
      const err = document.getElementById('ie-err');
      const name = document.getElementById('ie-n').value.trim();
      const price = Number(String(document.getElementById('ie-p').value).replace(',', '.'));
      const dur = kind === 'service' ? Math.round(Number(document.getElementById('ie-d').value)) : 0;
      if (!name) { err.textContent = 'Posa-li un nom.'; return; }
      if (!isFinite(price) || price < 0 || document.getElementById('ie-p').value === '') { err.textContent = 'Posa el preu (pot ser 0).'; return; }
      if (kind === 'service' && !(dur >= 5)) { err.textContent = 'Posa la durada en minuts (5 o més).'; return; }
      const cfg = biz.config || {};
      const langs = cfg.languages && cfg.languages.length ? cfg.languages : ['ca'];
      const tx = v => Object.fromEntries(langs.map(l => [l, v]));
      const it = { ...K.base(), id: 'n' + Date.now().toString(36), cat, emoji: kind === 'ticket' ? '🎟️' : pick, price: Math.round(price * 100) / 100, name: tx(name), desc: tx('') };
      if (kind === 'service') it.duration = dur;
      const changes = [[list, [...(cfg[list] || []), it]]];
      // Tanda: el servei nou el pot fer tot l'equip (es pot ajustar des del panell)
      if (list === 'services' && Array.isArray(cfg.staff)) changes.push(['staff', cfg.staff.map(p => ({ ...p, services: [...(p.services || []), it.id] }))]);
      save(changes);
    };
  }

  // Dibuix (icona): un toc i ja està. Sense obrir el teclat, que a l'iPhone tapava els dibuixos.
  function emojiModal(title, cur, done) {
    modal(`<h3>${esc(title)}</h3><p style="margin:0 0 4px;color:#555">Ara: <span style="font-size:1.6rem;vertical-align:middle">${esc(cur || '—')}</span> · Toca el dibuix nou:</p>
      <div class="ie-emojis">${EMOJIS.map(e => `<button type="button" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}</div>
      <label for="ie-v">O escriu-ne un des del teclat del mòbil (botó 😀)</label>
      <div style="display:flex;gap:8px"><input id="ie-v" maxlength="8" style="font-size:1.5rem;text-align:center" aria-label="Dibuix"><button type="button" class="ie-save" id="ie-save" style="border:0;border-radius:12px;padding:0 18px;font-weight:800">Desar</button></div>
      <p class="ie-err" id="ie-err"></p><div class="ie-row"><button type="button" class="ie-cancel" onclick="InlineEdit.close()">Cancel·lar</button></div>`, false);
    document.querySelectorAll('.ie-emojis button').forEach(b => { b.onclick = () => done(b.dataset.e); });
    document.getElementById('ie-save').onclick = () => { const v = document.getElementById('ie-v').value.trim(); if (v) done(v); };
  }

  // Foto: es fa petita al mòbil mateix i es puja a l'espai del negoci (com a l'assistent de crear l'app).
  async function upload(file, path, { max, square }) {
    if (!file) return;
    const err = document.getElementById('ie-err');
    err.textContent = '⏳ Pujant la foto…'; err.style.color = '#444';
    try {
      const dataUrl = await shrink(file, { max, square });
      const blob = await (await fetch(dataUrl)).blob();
      const name = `${uid}/${opts.slug}/${path.replace(/\W/g, '')}-${Date.now()}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
      const bucket = Remote.client().storage.from('media');
      const { error } = await bucket.upload(name, blob, { contentType: blob.type, upsert: true });
      if (error) throw error;
      await save([[path, bucket.getPublicUrl(name).data.publicUrl]]);
    } catch (_) {
      err.style.color = ''; err.textContent = "No s'ha pogut pujar la foto. Prova'n una altra o torna-ho a provar.";
    }
  }
  function shrink(file, { max, square }) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
        if (square) { const m = Math.min(sw, sh); sx = (sw - m) / 2; sy = (sh - m) / 2; sw = sh = m; }
        const scale = Math.min(1, max / Math.max(sw, sh));
        const c = document.createElement('canvas');
        c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
        const ctx = c.getContext('2d');
        if (!square) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(square && file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }

  return { start, close };
})();
