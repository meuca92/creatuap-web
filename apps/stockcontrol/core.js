// StockControl · nucli del panell d'inventari (no hi ha app per a clients: index.html porta al panell).
//
// Inventari (privat, mai a la configuració pública):
//   items     [{ id, name, barcode, unit, stock, min, cost, supplierId, cat }]
//   suppliers [{ id, name, phone, email }]
//   moves     [{ at, item, name, d, after, reason, po? }]
//   orders    [{ id, num, at, supplierId, lines: [{ item, name, unit, qty }], status 'enviada'|'rebuda'|'cancel·lada' }]
// Demo (?c=demo) i proves de l'assistent (local-…): es guarda al navegador i es fa la mateixa lògica que el servidor.
// App real: funcions stock_* del servidor (supabase/stock.sql), que bloquegen el negoci a cada canvi.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtPrice = n => Number(n || 0).toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' });
const fmtQty = n => { const v = Math.round(Number(n || 0) * 1000) / 1000; return v.toLocaleString('ca-ES', { maximumFractionDigits: 3 }); };
const uid = () => Math.random().toString(36).slice(2, 10);
const isLow = it => it.min > 0 && Number(it.stock || 0) <= Number(it.min);
const isOut = it => Number(it.stock || 0) <= 0;
// Quantitat suggerida per a la comanda: fins al doble del mínim (com a mínim 1).
const suggestQty = it => Math.max(1, Math.ceil(Number(it.min || 0) * 2 - Number(it.stock || 0)));

const Store = {
  remote: false, config: null, biz: null, stock: null, listeners: [],
  key(slug) { return `stockcontrol:${slug}:stock`; },
  readLocal(slug) { try { return JSON.parse(localStorage.getItem(this.key(slug))); } catch (_) { return null; } },
  writeLocal(slug, s) { try { localStorage.setItem(this.key(slug), JSON.stringify(s)); } catch (_) {} },
  empty() { return { items: [], suppliers: [], moves: [], orders: [] }; },

  async loadClient(slug) {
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
    client.slug = slug;
    // Primer cop: l'inventari d'exemple (demo) o el de l'assistent (stockSeed).
    // A l'assistent (local-…), mentre no s'hi hagi fet cap moviment, l'inventari segueix el que s'hi escriu.
    const cur = this.readLocal(slug);
    if (!cur || (slug.startsWith('local-') && client.stockSeed && !(cur.moves || []).length)) this.writeLocal(slug, { ...this.empty(), ...(client.stockSeed || {}), ...(client.demoSeed ? demoMoves(client.stockSeed) : {}) });
    this.stock = this.readLocal(slug);
    this.config = client;
    return client;
  },
  async attachOwner(biz) {
    this.remote = true; this.biz = biz;
    this.config = { ...biz.config, slug: biz.slug, adminPinHash: biz.pin_hash };
    const get = () => Remote.rpc('stock_get', { p_business: biz.id });
    this.stock = await get();
    Remote.poll(get, s => { this.stock = s; this.emit(); }, 8000);
  },
  get() { return this.stock || this.empty(); },
  async run(fn, args, local) {
    if (this.remote) { this.stock = await Remote.rpc(fn, { p_business: this.biz.id, ...args }); return this.stock; }
    const s = JSON.parse(JSON.stringify(this.get()));
    local(s);
    s.moves = s.moves.slice(-500); s.orders = s.orders.slice(-200);
    this.stock = s; this.writeLocal(this.config.slug, s);
    return s;
  },

  move(itemId, delta, reason) {
    return this.run('stock_move', { p_item: itemId, p_delta: delta, p_reason: reason || null }, s => applyMove(s, itemId, delta, reason));
  },
  count(itemId, value) {
    return this.run('stock_count', { p_item: itemId, p_value: value }, s => {
      const it = s.items.find(x => x.id === itemId); if (!it) throw new Error('no_item');
      const d = value - Number(it.stock || 0); if (d) applyMove(s, itemId, d, 'Recompte');
    });
  },
  save(items, suppliers) {
    return this.run('stock_save', { p_items: items, p_suppliers: suppliers }, s => {
      const old = new Map(s.items.map(x => [x.id, x]));
      s.items = items.map(x => ({ ...x, stock: old.has(x.id) ? old.get(x.id).stock : Math.max(0, Number(x.stock) || 0) }));
      s.suppliers = suppliers;
    });
  },
  order(supplierId, lines) {
    return this.run('stock_order', { p_supplier: supplierId || '', p_lines: lines }, s => {
      const num = s.orders.reduce((m, o) => Math.max(m, o.num || 0), 0) + 1;
      s.orders.push({ id: uid(), num, at: Date.now(), supplierId: supplierId || null, status: 'enviada',
        lines: lines.filter(l => l.qty > 0).map(l => { const it = s.items.find(x => x.id === l.item); return { item: l.item, name: it.name, unit: it.unit, qty: l.qty }; }) });
    });
  },
  receive(orderId, qty) {
    return this.run('stock_receive', { p_order: orderId, p_qty: qty || null }, s => {
      const o = s.orders.find(x => x.id === orderId); if (!o || o.status !== 'enviada') throw new Error('done');
      o.lines.forEach(l => { const q = qty && qty[l.item] != null ? Number(qty[l.item]) : l.qty; if (q > 0 && s.items.some(x => x.id === l.item)) applyMove(s, l.item, q, `Comanda #${o.num} rebuda`, { po: o.id }); });
      o.status = 'rebuda'; o.receivedAt = Date.now();
    });
  },
  cancel(orderId) {
    return this.run('stock_cancel', { p_order: orderId }, s => { const o = s.orders.find(x => x.id === orderId); if (o && o.status === 'enviada') o.status = 'cancel·lada'; });
  },

  emit() { this.listeners.forEach(cb => cb()); },
  onChange(cb) {
    this.listeners.push(cb);
    window.addEventListener('storage', e => { if (e.key && e.key.startsWith('stockcontrol:')) { this.stock = this.readLocal(this.config.slug); cb(); } });
  }
};

function applyMove(s, itemId, delta, reason, extra) {
  const it = s.items.find(x => x.id === itemId);
  if (!it) throw new Error('no_item');
  it.stock = Math.round((Number(it.stock || 0) + delta) * 1000) / 1000;
  s.moves.push({ at: Date.now(), item: it.id, name: it.name, d: delta, after: it.stock, ...(reason ? { reason } : {}), ...(extra || {}) });
}

// Moviments d'exemple dels últims dies (demo).
function demoMoves(seed) {
  if (!seed || !seed.items) return {};
  const now = Date.now(), moves = [];
  seed.items.forEach((it, i) => {
    moves.push({ at: now - (3 + i % 3) * 864e5, item: it.id, name: it.name, d: 12, after: it.stock + 9, reason: 'Comanda #1 rebuda' });
    moves.push({ at: now - (1 + i % 2) * 864e5 - i * 3600e3, item: it.id, name: it.name, d: -9, after: it.stock, reason: 'Venda' });
  });
  return { moves: moves.sort((a, b) => a.at - b.at) };
}
