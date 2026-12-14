// SocisGym · nucli compartit entre l'app dels socis i el panell del gimnàs.
//
//   config.classes = [{ id, name, emoji, day 0-6 (0 = diumenge), time 'HH:MM', duration, capacity, coach, active }]
//   config.plans   = [{ id, name, price, desc }]
//   config.rules   = { bookDays: 7, cancelHours: 2, needPaid: true }
//   soci    = { id, num, status 'actiu', name, phone, email, code, planId, paidUntil 'AAAA-MM-DD', visits, lastVisit, payments: [...] }
//   reserva = { id, num, status 'reservada'|'assistit'|'cancel·lada', memberId, classId, date, time, className, name }
//   QR del carnet: "GYM:<id del soci>".
// Demo (?c=demo) i proves de l'assistent (local-…): al navegador. App real: supabase/gym.sql.

const tr = (field, lang) => (field && (typeof field === 'string' ? field : (field[lang] || field.ca))) || '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtPrice = n => Number(n || 0).toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' });
const normPhone = p => String(p || '').replace(/\D/g, '');
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const todayIso = () => isoDate(new Date());
const qrText = m => 'GYM:' + m.id;
const DAY_NAMES = { ca: ['Diumenge', 'Dilluns', 'Dimarts', 'Dimecres', 'Dijous', 'Divendres', 'Dissabte'], es: ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] };

const gymRules = c => ({ bookDays: 7, cancelHours: 2, needPaid: false, ...(c.rules || {}) });
const activeClasses = c => (c.classes || []).filter(k => k.active !== false);
// Classes d'un dia concret (per data), ordenades per hora.
const classesOn = (c, iso) => { const dow = fromIso(iso).getDay(); return activeClasses(c).filter(k => Number(k.day) === dow).sort((a, b) => a.time.localeCompare(b.time)); };
const paidOk = (m, iso = todayIso()) => !!m.paidUntil && m.paidUntil >= iso;
const planOf = (c, m) => (c.plans || []).find(p => p.id === m.planId) || null;
const slotStart = (iso, time) => { const d = fromIso(iso); const [h, mi] = time.split(':').map(Number); d.setHours(h, mi, 0, 0); return d; };
function addMonthsIso(iso, months) { const d = fromIso(iso); const day = d.getDate(); d.setMonth(d.getMonth() + months); if (d.getDate() !== day) d.setDate(0); return isoDate(addDays(d, -1)); }

const Store = {
  remote: false, config: null, biz: null, members: [], bookings: [], listeners: [],
  key(slug, what) { return `socisgym:${slug}:${what}`; },
  read(key, fb) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fb; } catch (_) { return fb; } },
  write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (_) {} },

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
    if (client.demoSeed && localStorage.getItem(this.key(slug, 'members')) === null) {
      const d = demoData(client); this.write(this.key(slug, 'members'), d.members); this.write(this.key(slug, 'bookings'), d.bookings);
    }
    this.config = client;
    return client;
  },
  async attachOwner(biz) {
    this.remote = true; this.biz = biz;
    this.config = { ...biz.config, slug: biz.slug, adminPinHash: biz.pin_hash };
    const fetchAll = async () => {
      const since = isoDate(addDays(new Date(), -60));
      const [m, k] = await Promise.all([
        Remote.client().from('records').select('*').eq('business_id', biz.id).eq('kind', 'member').order('created_at', { ascending: false }).limit(5000),
        Remote.client().from('records').select('*').eq('business_id', biz.id).eq('kind', 'booking').gte('data->>date', since).limit(10000)]);
      if (m.error || k.error) throw new Error('load');
      return { members: m.data.map(r => ({ ...rec(r), phone: r.phone })), bookings: k.data.map(rec) };
    };
    const first = await fetchAll(); this.members = first.members; this.bookings = first.bookings;
    Remote.poll(fetchAll, d => { this.members = d.members; this.bookings = d.bookings; this.emit(); }, 6000);
  },
  async saveSetup(slug, patch) {
    Object.assign(this.config, patch);
    if (this.remote) return Remote.saveConfig(this.biz.id, this.config);
    this.write(this.key(slug, 'setup'), { ...this.read(this.key(slug, 'setup'), {}), ...patch });
  },

  // ---- Panell ----
  getMembers(slug) { return this.remote ? this.members : this.read(this.key(slug, 'members'), []); },
  getBookings(slug) { return this.remote ? this.bookings : this.read(this.key(slug, 'bookings'), []); },
  _putMember(slug, m) {
    if (this.remote) { const old = this.members.find(x => x.id === m.id) || {}; m = { ...old, ...m, phone: old.phone }; this.members = this.members.map(x => x.id === m.id ? m : x); return m; }
    this.write(this.key(slug, 'members'), this.getMembers(slug).map(x => x.id === m.id ? m : x)); return m;
  },
  async pay(slug, id, months, amount) {
    if (this.remote) return this._putMember(slug, rec(await Remote.rpc('gym_pay', { p_member: id, p_months: months, p_amount: amount })));
    const m = this.getMembers(slug).find(x => x.id === id);
    const from = m.paidUntil && m.paidUntil >= todayIso() ? isoDate(addDays(fromIso(m.paidUntil), 1)) : todayIso();
    const until = addMonthsIso(from, months);
    return this._putMember(slug, { ...m, paidUntil: until, payments: [...(m.payments || []), { at: Date.now(), months, amount, from, until }] });
  },
  async checkin(slug, id, bookingId) {
    if (this.remote) {
      const m = this._putMember(slug, rec(await Remote.rpc('gym_checkin', { p_member: id, p_booking: bookingId || null })));
      if (bookingId) this.bookings = this.bookings.map(k => k.id === bookingId ? { ...k, status: 'assistit' } : k);
      return m;
    }
    if (bookingId) this.write(this.key(slug, 'bookings'), this.getBookings(slug).map(k => k.id === bookingId && k.status === 'reservada' ? { ...k, status: 'assistit' } : k));
    const m = this.getMembers(slug).find(x => x.id === id);
    return this._putMember(slug, { ...m, visits: (m.visits || 0) + 1, lastVisit: Date.now() });
  },
  async updateMember(slug, id, patch) {
    if (this.remote) { const cur = this.members.find(x => x.id === id); await Remote.updateRecord(id, patch, stripPhone(cur)); return this._putMember(slug, { ...cur, ...patch }); }
    const m = this.getMembers(slug).find(x => x.id === id); return this._putMember(slug, { ...m, ...patch });
  },
  async removeMember(slug, id) {
    if (this.remote) { await Remote.rpc('gym_delete', { p_slug: slug, p_member: id }); this.members = this.members.filter(x => x.id !== id); this.bookings = this.bookings.filter(k => k.memberId !== id); return; }
    this.write(this.key(slug, 'members'), this.getMembers(slug).filter(x => x.id !== id));
    this.write(this.key(slug, 'bookings'), this.getBookings(slug).filter(k => k.memberId !== id));
  },
  async cancelBooking(slug, booking) {
    if (this.remote) { const r = await Remote.rpc('gym_cancel', { p_slug: slug, p_member: booking.memberId, p_booking: booking.id }); this.bookings = this.bookings.map(k => k.id === booking.id ? { ...k, status: 'cancel·lada' } : k); return r; }
    this.write(this.key(slug, 'bookings'), this.getBookings(slug).map(k => k.id === booking.id ? { ...k, status: 'cancel·lada' } : k));
    return { ok: true };
  },

  // ---- App dels socis ----
  mineId(slug) { try { return localStorage.getItem(this.key(slug, 'mine')); } catch (_) { return null; } },
  setMine(slug, id) { try { id ? localStorage.setItem(this.key(slug, 'mine'), id) : localStorage.removeItem(this.key(slug, 'mine')); } catch (_) {} },
  async join(slug, name, phone, email, planId) {
    if (this.remote) {
      const r = await Remote.rpc('gym_join', { p_slug: slug, p_name: name, p_phone: phone, p_email: email || null, p_plan: planId || null });
      if (r.error) return r;
      const m = rec(r.member); this.setMine(slug, m.id); return { member: m };
    }
    const list = this.getMembers(slug);
    if (list.some(m => normPhone(m.phone) === normPhone(phone))) return { error: 'exists' };
    const m = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), num: list.reduce((n, x) => Math.max(n, x.num || 0), 0) + 1, status: 'actiu',
      name, phone, email: email || null, planId: planId || null, paidUntil: null, visits: 0, code: Math.random().toString(36).slice(2, 6).toUpperCase(), payments: [], createdAt: Date.now() };
    this.write(this.key(slug, 'members'), [...list, m]); this.setMine(slug, m.id);
    return { member: m };
  },
  async me(slug) {
    const id = this.mineId(slug); if (!id) return null;
    if (this.remote) { const r = await Remote.rpc('gym_member', { p_slug: slug, p_id: id }); return r ? { member: rec(r.member), bookings: (r.bookings || []).map(rec) } : null; }
    const m = this.getMembers(slug).find(x => x.id === id); if (!m) return null;
    const since = isoDate(addDays(new Date(), -30));
    return { member: m, bookings: this.getBookings(slug).filter(k => k.memberId === id && k.status !== 'cancel·lada' && k.date >= since).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) };
  },
  async find(slug, phone, code) {
    let id = null;
    if (this.remote) id = await Remote.rpc('gym_find', { p_slug: slug, p_phone: phone, p_code: code });
    else { const m = this.getMembers(slug).find(x => normPhone(x.phone) === normPhone(phone) && String(x.code).toUpperCase() === String(code).trim().toUpperCase()); id = m && m.id; }
    if (id) this.setMine(slug, id);
    return id;
  },
  // Places ocupades: { 'classId|data': n }
  async taken(slug, from, to) {
    if (this.remote) return Remote.rpc('gym_taken', { p_slug: slug, p_from: from, p_to: to });
    const out = {};
    this.getBookings(slug).filter(k => k.status !== 'cancel·lada' && k.date >= from && k.date <= to).forEach(k => { const key = k.classId + '|' + k.date; out[key] = (out[key] || 0) + 1; });
    return out;
  },
  async book(slug, memberId, cls, date) {
    if (this.remote) return Remote.rpc('gym_book', { p_slug: slug, p_member: memberId, p_class: cls.id, p_date: date });
    const c = this.config, rules = gymRules(c), m = this.getMembers(slug).find(x => x.id === memberId);
    if (!m) return { error: 'no_member' };
    if (slotStart(date, cls.time) <= new Date()) return { error: 'past' };
    if (date > isoDate(addDays(new Date(), rules.bookDays))) return { error: 'too_far' };
    if (rules.needPaid && !paidOk(m, date)) return { error: 'unpaid' };
    const all = this.getBookings(slug);
    if (all.some(k => k.memberId === memberId && k.classId === cls.id && k.date === date && k.status !== 'cancel·lada')) return { error: 'already' };
    if (all.filter(k => k.classId === cls.id && k.date === date && k.status !== 'cancel·lada').length >= (cls.capacity || 20)) return { error: 'full' };
    const k = { id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), num: all.length + 1, status: 'reservada', memberId, classId: cls.id, date, time: cls.time, className: cls.name, name: m.name, createdAt: Date.now() };
    this.write(this.key(slug, 'bookings'), [...all, k]);
    return { booking: k };
  },
  async cancelMine(slug, booking) {
    if (this.remote) return Remote.rpc('gym_cancel', { p_slug: slug, p_member: booking.memberId, p_booking: booking.id });
    const rules = gymRules(this.config);
    if (slotStart(booking.date, booking.time) - rules.cancelHours * 3600e3 < Date.now()) return { error: 'late' };
    return this.cancelBooking(slug, booking);
  },
  async leave(slug) {
    const id = this.mineId(slug);
    if (id) { if (this.remote) await Remote.rpc('gym_delete', { p_slug: slug, p_member: id }); else await this.removeMember(slug, id); }
    this.setMine(slug, null);
  },

  emit() { this.listeners.forEach(cb => cb()); },
  onChange(cb) { this.listeners.push(cb); window.addEventListener('storage', e => { if (e.key && e.key.startsWith('socisgym:')) cb(); }); }
};

function rec(r) { if (!r) return null; return { ...(r.data || {}), id: r.id, num: r.num, status: r.status, createdAt: Date.parse(r.created_at) || Date.now() }; }
function stripPhone(m) { const o = { ...m }; delete o.phone; return o; }

// Socis i reserves d'exemple (demo).
function demoData(client) {
  const names = [['Marta Puig', '600112233', 20], ['Jordi Vila', '611223344', 3], ['Anna Soler', '622334455', -5], ['Pere Roca', '633445566', 12], ['Laura Font', '644556677', 25],
    ['Pol Serra', '666778899', -12], ['Clara Mas', '677889900', 7], ['Joan Riera', '688123456', 18]];
  const plans = client.plans || [];
  const members = names.map(([name, phone, days], i) => ({ id: 'dm' + i, num: i + 1, status: 'actiu', name, phone, email: null, planId: plans.length ? plans[i % plans.length].id : null,
    paidUntil: isoDate(addDays(new Date(), days)), visits: 4 + i * 3, lastVisit: Date.now() - (i + 1) * 864e5, code: 'G' + (200 + i), payments: [], createdAt: Date.now() - (90 - i * 7) * 864e5 }));
  const bookings = []; let n = 1;
  for (let d = 0; d < 3; d++) {
    const iso = isoDate(addDays(new Date(), d));
    classesOn(client, iso).forEach((k, ci) => {
      members.filter((_, i) => (i + ci + d) % 3 === 0).slice(0, Math.min(k.capacity - 1, 5)).forEach(m =>
        bookings.push({ id: 'db' + n, num: n++, status: 'reservada', memberId: m.id, classId: k.id, date: iso, time: k.time, className: k.name, name: m.name, createdAt: Date.now() }));
    });
  }
  return { members, bookings };
}
