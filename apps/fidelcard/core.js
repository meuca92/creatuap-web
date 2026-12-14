// FidelCard · nucli compartit entre l'app del client (la targeta) i el panell del negoci.
//
// Model:
//   config.points  = { mode: 'visit' | 'euro', perVisit: 1, perEuro: 1, welcome: 0 }
//   config.rewards = [{ id, emoji, name, points, active }]           premis que es bescanvien amb punts
//   config.coupons = [{ id, emoji, title, desc, until, once, active }] cupons per a tothom (de moment, a la targeta)
//   targeta (record 'card') = { id, num, status, name, email, points, visits, code, log: [...], used: [...], createdAt }
//   El QR de la targeta és "FID:<id>"; al panell s'escaneja i s'hi sumen punts.
//
// Demo (?c=demo): tot es guarda al navegador. App real: servidor (supabase/fidel.sql).

const tr = (field, lang) => (field && (typeof field === 'string' ? field : (field[lang] || field.ca))) || '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtPrice = n => Number(n || 0).toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' });
const normPhone = p => String(p || '').replace(/\D/g, '');
const qrText = card => 'FID:' + card.id;
const pad = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

const rules = c => ({ mode: 'visit', perVisit: 1, perEuro: 1, welcome: 0, ...(c.points || {}) });
// Punts que guanya una compra: per visita (fix) o per euros (arrodonit cap avall).
function pointsFor(c, amount) {
  const r = rules(c);
  if (r.mode === 'euro') return Math.max(0, Math.floor((Number(amount) || 0) * (Number(r.perEuro) || 1)));
  return Math.max(1, Number(r.perVisit) || 1);
}
// Disseny de la targeta (config.cardStyle = { bg, image }): el fons el tria el negoci al panell.
const CARD_FINISHES = {
  brand: { label: 'Color del negoci' },
  cover: { label: 'Foto de portada' },
  image: { label: 'Una altra foto' },
  gold: { label: 'Daurat', css: 'linear-gradient(135deg,#f6e27a 0%,#d4a437 38%,#b8860b 62%,#f3d36b 100%)' },
  black: { label: 'Negre elegant', css: 'linear-gradient(135deg,#2b2b2b 0%,#0d0d0d 60%,#3a3a3a 100%)' },
  navy: { label: 'Blau nit', css: 'linear-gradient(135deg,#1e3a8a 0%,#0b1437 70%,#312e81 100%)' },
  rose: { label: 'Rosa', css: 'linear-gradient(135deg,#fbcfe8 0%,#db2777 70%,#9d174d 100%)' },
  mint: { label: 'Verd menta', css: 'linear-gradient(135deg,#a7f3d0 0%,#059669 70%,#065f46 100%)' }
};
const cssUrl = u => "url('" + String(u).replace(/["'()\\\s]/g, ch => encodeURIComponent(ch)) + "')";
// Fons CSS de la targeta. Amb foto, una capa fosca perquè el text blanc es llegeixi sempre.
function cardBackground(c) {
  const s = c.cardStyle || {}, shade = 'linear-gradient(160deg,rgba(0,0,0,.15),rgba(0,0,0,.55))';
  if (s.bg === 'image' && s.image) return `${shade},${cssUrl(s.image)} center/cover`;
  if (s.bg === 'cover' && c.cover) return `${shade},${cssUrl(c.cover)} center/cover`;
  if (CARD_FINISHES[s.bg] && CARD_FINISHES[s.bg].css) return CARD_FINISHES[s.bg].css;
  const col = s.bg === 'color' && /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : (c.color || '#0f766e');
  return `radial-gradient(circle at 85% -10%,rgba(255,255,255,.28),transparent 45%),linear-gradient(135deg,${col},color-mix(in srgb,${col} 60%,#000))`;
}
// Targeta en HTML (la mateixa a l'app del client i a la vista prèvia del panell).
function cardFace(c, card, opts = {}) {
  const pts = card.points || 0, name = card.name || 'Nom del client';
  const label = opts.lang === 'es' ? 'Tarjeta de puntos' : 'Targeta de punts', word = pts === 1 ? (opts.lang === 'es' ? 'punto' : 'punt') : (opts.lang === 'es' ? 'puntos' : 'punts');
  return `<div class="fcard" ${opts.id ? `id="${opts.id}"` : ''} style="background:${esc(cardBackground(c))}">
    <div class="fc-top"><div class="fc-brand"><span class="fc-logo">${Brand.logo(c)}</span><b>${esc(c.name)}</b></div><span class="fc-tag">⭐ ${label}</span></div>
    <div class="fc-pts"><b>${pts}</b><span>${word}</span></div>
    <div class="fc-bottom"><span class="fc-name">${esc(name)}</span><span class="fc-num">Nº ${String(card.num || 0).padStart(4, '0')}</span></div></div>`;
}
// Estils de la targeta (s'injecten una sola vegada, també al panell).
(function cardCSS() {
  if (typeof document === 'undefined' || document.getElementById('fcard-css')) return;
  const st = document.createElement('style'); st.id = 'fcard-css';
  st.textContent = `.fcard{position:relative;aspect-ratio:1.586/1;width:100%;max-width:460px;margin:18px auto 0;border-radius:20px;padding:18px 20px;color:#fff;overflow:hidden;
    display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 16px 36px rgba(0,0,0,.22),inset 0 0 0 1px rgba(255,255,255,.18);text-shadow:0 1px 6px rgba(0,0,0,.35)}
  .fcard::after{content:'';position:absolute;inset:0;background:linear-gradient(115deg,transparent 40%,rgba(255,255,255,.18) 50%,transparent 60%);pointer-events:none}
  .fc-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
  .fc-brand{display:flex;align-items:center;gap:10px;min-width:0}
  .fc-brand b{font-size:1.05rem;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .fc-logo{width:40px;height:40px;border-radius:11px;background:rgba(255,255,255,.22);display:grid;place-items:center;font-size:1.35rem;overflow:hidden;flex-shrink:0;text-shadow:none}
  .fc-tag{font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;opacity:.9;white-space:nowrap}
  .fc-pts{display:flex;align-items:baseline;gap:8px}
  .fc-pts b{font-size:clamp(2.4rem,11vw,3.4rem);line-height:1;letter-spacing:-.02em}
  .fc-pts span{font-weight:700;opacity:.9}
  .fc-bottom{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:.82rem}
  .fc-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .fc-num{opacity:.85;white-space:nowrap}
  .fcard.bump{animation:fcbump .6s ease}@keyframes fcbump{30%{transform:scale(1.03)}60%{transform:scale(.99)}}`;
  (document.head || document.documentElement).appendChild(st);
})();
const activeRewards = c => (c.rewards || []).filter(r => r.active !== false).sort((a, b) => a.points - b.points);
const couponLive = cp => cp.active !== false && (!cp.until || cp.until >= todayISO());
// Cupons que aquesta targeta encara pot fer servir.
const couponsFor = (c, card) => (c.coupons || []).filter(cp => couponLive(cp) && !(cp.once !== false && (card.used || []).includes(cp.id)));
// El pròxim premi que encara no arriba (per a la barra de progrés).
function nextReward(c, card) {
  const list = activeRewards(c);
  return list.find(r => r.points > (card.points || 0)) || null;
}

const Store = {
  remote: false, config: null, biz: null, cache: [], listeners: [],
  key(slug, what) { return `fidelcard:${slug}:${what}`; },
  read(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } },
  write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} },

  async loadClient(slug) {
    if (typeof Remote !== 'undefined' && Remote.isRemote(slug)) {
      this.remote = true;
      this.config = await Remote.loadPublic(slug);
      return this.config;
    }
    let client;
    if (slug.startsWith('local-')) {
      const raw = localStorage.getItem('creatuapp:draft:' + slug);
      if (!raw) throw new Error('No trobat: ' + slug);
      client = JSON.parse(raw);
    } else {
      const res = await fetch(`clients/${encodeURIComponent(slug)}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error('No trobat: ' + slug);
      client = await res.json();
    }
    const edited = this.read(this.key(slug, 'setup'), null);
    if (edited) Object.assign(client, edited);
    client.slug = slug;
    if (client.demoSeed && localStorage.getItem(this.key(slug, 'cards')) === null) this.write(this.key(slug, 'cards'), demoCards(client));
    this.config = client;
    return client;
  },
  async attachOwner(biz) {
    this.remote = true; this.biz = biz;
    this.config = { ...biz.config, slug: biz.slug, adminPinHash: biz.pin_hash };
    // Totes les targetes, amb el telèfon (per buscar-les al panell): és una dada que només veu el negoci.
    const fetch = async () => {
      const { data, error } = await Remote.client().from('records').select('*').eq('business_id', biz.id).eq('kind', 'card')
        .order('created_at', { ascending: false }).limit(5000);
      if (error) throw new Error(error.message);
      return data.map(r => ({ ...toCard(r), phone: r.phone }));
    };
    this.cache = await fetch();
    Remote.poll(fetch, list => { this.cache = list; this.emit(); }, 6000);
  },

  // ---- Configuració (premis, cupons, regla de punts) des del panell ----
  async saveSetup(slug, patch) {
    Object.assign(this.config, patch);
    if (this.remote) return Remote.saveConfig(this.biz.id, this.config);
    this.write(this.key(slug, 'setup'), { ...this.read(this.key(slug, 'setup'), {}), ...patch });
  },

  // ---- Targetes (panell) ----
  getCards(slug) { return this.remote ? this.cache : this.read(this.key(slug, 'cards'), []); },
  _putLocal(slug, card) { this.write(this.key(slug, 'cards'), this.getCards(slug).map(c => c.id === card.id ? card : c)); return card; },
  _putCache(card) {   // el servidor no torna el telèfon: el conservem
    const old = this.cache.find(c => c.id === card.id) || {};
    card = { ...old, ...card, phone: old.phone };
    this.cache = this.cache.map(c => c.id === card.id ? card : c);
    return card;
  },
  async rpc(fn, args) { return toCard(await Remote.rpc(fn, args)); },

  async addPoints(slug, id, delta, note, amount) {
    if (this.remote) return this._putCache(await this.rpc('fidel_points', { p_id: id, p_delta: delta, p_note: note || null, p_amount: amount ?? null }));
    const c = this.getCards(slug).find(x => x.id === id);
    if (!c) throw new Error('not_found');
    const points = (c.points || 0) + delta;
    if (points < 0) throw new Error('not_enough');
    return this._putLocal(slug, { ...c, points, visits: (c.visits || 0) + (delta > 0 ? 1 : 0), lastVisit: delta > 0 ? Date.now() : c.lastVisit,
      log: logPush(c, { at: Date.now(), d: delta, ...(note ? { note } : {}), ...(amount != null ? { amount } : {}) }) });
  },
  async redeem(slug, id, rewardId) {
    if (this.remote) return this._putCache(await this.rpc('fidel_redeem', { p_id: id, p_reward: rewardId }));
    const c = this.getCards(slug).find(x => x.id === id), r = (this.config.rewards || []).find(x => x.id === rewardId);
    if (!c || !r) throw new Error('not_found');
    if ((c.points || 0) < r.points) throw new Error('not_enough');
    return this._putLocal(slug, { ...c, points: c.points - r.points, log: logPush(c, { at: Date.now(), d: -r.points, reward: r.id, note: tr(r.name, 'ca') }) });
  },
  async useCoupon(slug, id, couponId) {
    if (this.remote) return this._putCache(await this.rpc('fidel_coupon', { p_id: id, p_coupon: couponId }));
    const c = this.getCards(slug).find(x => x.id === id), cp = (this.config.coupons || []).find(x => x.id === couponId);
    if (!c || !cp) throw new Error('not_found');
    if (cp.once !== false && (c.used || []).includes(cp.id)) throw new Error('used');
    return this._putLocal(slug, { ...c, used: [...(c.used || []), cp.id], log: logPush(c, { at: Date.now(), d: 0, coupon: cp.id, note: tr(cp.title, 'ca') }) });
  },
  async remove(slug, id) {
    if (this.remote) { await Remote.rpc('fidel_delete', { p_slug: slug, p_id: id }); this.cache = this.cache.filter(c => c.id !== id); return; }
    this.write(this.key(slug, 'cards'), this.getCards(slug).filter(c => c.id !== id));
  },

  // ---- Client: la meva targeta ----
  mineKey(slug) { return `fidelcard:${slug}:mine`; },
  mineId(slug) { try { return localStorage.getItem(this.mineKey(slug)); } catch (_) { return null; } },
  setMine(slug, id) { try { id ? localStorage.setItem(this.mineKey(slug), id) : localStorage.removeItem(this.mineKey(slug)); } catch (_) {} },
  async join(slug, name, phone, email) {
    if (this.remote) {
      const r = await Remote.rpc('fidel_join', { p_slug: slug, p_name: name, p_phone: phone, p_email: email || null });
      if (r.error) return r;
      const card = toCard(r.card); this.setMine(slug, card.id); return { card };
    }
    const cards = this.getCards(slug);
    if (cards.some(c => normPhone(c.phone) === normPhone(phone))) return { error: 'exists' };
    const welcome = Math.max(0, Number(rules(this.config).welcome) || 0);
    const card = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), num: cards.reduce((m, c) => Math.max(m, c.num || 0), 0) + 1,
      status: 'activa', name, phone, email: email || null, points: welcome, visits: 0, code: Math.random().toString(36).slice(2, 6).toUpperCase(),
      log: welcome ? [{ at: Date.now(), d: welcome, note: 'welcome' }] : [], used: [], createdAt: Date.now() };
    this.write(this.key(slug, 'cards'), [...cards, card]);
    this.setMine(slug, card.id);
    return { card };
  },
  async myCard(slug) {
    const id = this.mineId(slug);
    if (!id) return null;
    if (this.remote) return toCard(await Remote.rpc('fidel_card', { p_slug: slug, p_id: id }));
    return this.getCards(slug).find(c => c.id === id) || null;
  },
  async find(slug, phone, code) {
    let card;
    if (this.remote) card = toCard(await Remote.rpc('fidel_find', { p_slug: slug, p_phone: phone, p_code: code }));
    else card = this.getCards(slug).find(c => normPhone(c.phone) === normPhone(phone) && String(c.code).toUpperCase() === String(code).trim().toUpperCase()) || null;
    if (card) this.setMine(slug, card.id);
    return card;
  },
  async leave(slug) {
    const id = this.mineId(slug);
    if (id) await this.remove(slug, id);
    this.setMine(slug, null);
  },

  emit() { this.listeners.forEach(cb => cb()); },
  onChange(cb) {
    this.listeners.push(cb);
    window.addEventListener('storage', e => { if (e.key && e.key.startsWith('fidelcard:')) cb(); });
  }
};

// Registre del servidor → targeta (el mateix format que a la demo).
function toCard(r) {
  if (!r) return null;
  return { ...(r.data || {}), id: r.id, num: r.num, status: r.status, createdAt: Date.parse(r.created_at) || r.createdAt || Date.now() };
}
function logPush(c, entry) { return [...(c.log || []), entry].slice(-60); }

// Clients d'exemple per a la demo.
function demoCards(client) {
  const people = [['Marta Puig', '600112233', 14, 9], ['Jordi Vila', '611223344', 3, 3], ['Anna Soler', '622334455', 22, 15], ['Pere Roca', '633445566', 7, 6],
    ['Laura Font', '644556677', 1, 1], ['Pol Serra', '666778899', 9, 8], ['Clara Mas', '677889900', 0, 0]];
  const now = Date.now();
  return people.map(([name, phone, points, visits], i) => {
    const log = Array.from({ length: Math.min(visits, 6) }, (_, j) => ({ at: now - (j * 3 + i + 1) * 864e5, d: 1 })).reverse();
    return { id: 'demo' + i, num: i + 1, status: 'activa', name, phone, email: null, points, visits, code: 'D' + (100 + i),
      log, used: [], createdAt: now - (40 - i * 4) * 864e5, lastVisit: log.length ? log[log.length - 1].at : null };
  });
}
