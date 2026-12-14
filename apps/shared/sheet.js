// Full: llistes cap a Excel i des d'Excel, per als panells.
//   Full.download(nom, files)   → descarrega un .csv que l'Excel obre directament (separat per ; i amb comes decimals)
//   Full.pick()                 → el negoci tria un fitxer (.xlsx, .xls o .csv) i en tornem les files [[...], ...]
//   Full.importProducts({...})  → afegeix/actualitza productes (BotigaExpress) o plats (CartaQR) a partir d'aquestes files
// Els .xlsx es llegeixen amb SheetJS, que només es carrega (des de la seva web oficial, amb integritat) quan cal.
const Full = (() => {
  const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.mini.min.js';
  const XLSX_SRI = 'sha384-NG/W3xvO3ynQEcDQYIOcZTXRtwUs83cLv1FIl9PuqWPDuNhsMRF6wutlNLFwlb71';

  const cell = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const money = n => n == null || n === '' ? '' : String(Math.round(Number(n) * 100) / 100).replace('.', ',');
  function download(name, rows) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // CSV amb ; , o tabulador, i cometes
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((ok, ko) => {
      const s = Object.assign(document.createElement('script'), { src: XLSX_URL, integrity: XLSX_SRI, crossOrigin: 'anonymous' });
      s.onload = () => ok(window.XLSX); s.onerror = () => ko(new Error('xlsx'));
      document.head.appendChild(s);
    });
  }
  async function read(file) {
    if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
      const X = await loadXLSX();
      const wb = X.read(await file.arrayBuffer(), { type: 'array' });
      return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    }
    return parseCSV(await file.text());
  }
  function pick() {
    return new Promise(resolve => {
      const i = Object.assign(document.createElement('input'), { type: 'file', accept: '.xlsx,.xls,.ods,.csv,.txt' });
      i.onchange = async () => { const f = i.files && i.files[0]; if (!f) return resolve(null); try { resolve(await read(f)); } catch (_) { resolve({ error: true }); } };
      i.click();
    });
  }

  // ---------- Productes i plats ----------
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const slug = s => norm(s).replace(/ /g, '-').slice(0, 40) || 'item';
  const tr = (v, l) => v && typeof v === 'object' ? (v[l] ?? v.ca ?? v.es ?? v.en ?? '') : String(v ?? '');
  const num = s => { const t = String(s ?? '').replace(/[^\d,.-]/g, ''); if (!t) return NaN; return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); };
  const yes = s => !/^(no|n|0|false|amagat|oculto|hidden)$/i.test(String(s ?? '').trim());
  // Capçaleres que entenem (en català, castellà o anglès)
  const COLS = {
    cat: ['categoria', 'category', 'seccio', 'seccion'], name: ['nom', 'nombre', 'name', 'producte', 'producto', 'plat', 'plato'],
    desc: ['descripcio', 'descripcion', 'description'], price: ['preu', 'precio', 'price'], emoji: ['emoji', 'icona', 'icono', 'icon'],
    stock: ['estoc', 'stock', 'unitats', 'unidades'], active: ['es ven', 'se vende', 'actiu', 'activo', 'disponible', 'available', 'on sale'],
    allergens: ['al lergens', 'alergens', 'alergenos', 'allergens']
  };

  // Les files que es descarreguen (i que serveixen de plantilla per tornar-les a pujar)
  function productRows(client, kind, lang) {
    const carta = kind === 'carta';
    const head = ['Categoria', 'Nom', 'Descripció', 'Preu', 'Emoji', carta ? 'Al·lèrgens' : 'Estoc', carta ? 'Disponible' : 'Es ven'];
    const rows = [head];
    for (const c of client.categories) for (const p of client.products.filter(x => x.cat === c.id)) {
      rows.push([tr(c.name, lang), tr(p.name, lang), tr(p.desc, lang), money(p.variants && p.variants.length ? p.variants[0].price : p.price), p.emoji || '',
        carta ? (p.allergens || []).join(', ') : (p.stock == null ? '' : p.stock),
        (carta ? p.available !== false : p.active !== false) ? 'Sí' : 'No']);
    }
    return rows;
  }

  // Llegeix les files i diu què canviaria (sense desar res). Mai esborra res: només afegeix i actualitza.
  function planProducts(client, rows, kind, lang, allergenKeys, canAddCategories) {
    const carta = kind === 'carta';
    const head = (rows[0] || []).map(norm);
    const idx = {}; for (const [k, names] of Object.entries(COLS)) idx[k] = head.findIndex(h => names.includes(h));
    if (idx.name < 0) return { error: 'cols' };
    const categories = client.categories.map(c => ({ ...c })), products = client.products.map(p => ({ ...p }));
    const byName = new Map(); products.forEach((p, i) => { for (const v of Object.values(typeof p.name === 'object' ? p.name : { x: p.name })) byName.set(norm(v), i); });
    const catFor = name => {
      if (!String(name ?? '').trim()) return null;
      const n = norm(name);
      let c = categories.find(x => Object.values(typeof x.name === 'object' ? x.name : { x: x.name }).some(v => norm(v) === n));
      if (!c && canAddCategories) { c = { id: uniq(slug(name), categories.map(x => x.id)), name: { [lang]: String(name).trim() } }; categories.push(c); }
      return c ? c.id : null;
    };
    const uniq = (base, used) => { let id = base, k = 2; while (used.includes(id)) id = base + '-' + k++; return id; };
    let added = 0, updated = 0; const skipped = [];
    rows.slice(1).forEach((r, n) => {
      const get = k => idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '';
      const name = get('name'); if (!name) return;
      const price = num(get('price')), cat = catFor(get('cat'));
      const i = byName.get(norm(name));
      if (i == null) {
        if (isNaN(price)) { skipped.push(`Fila ${n + 2}: «${name}» no té preu`); return; }
        const p = { id: uniq(slug(name), products.map(x => x.id)), cat: cat || categories[0].id, emoji: get('emoji') || (carta ? '🍽️' : '🛍️'),
          price, name: { [lang]: name }, desc: get('desc') ? { [lang]: get('desc') } : {} };
        if (carta) { p.available = idx.active >= 0 ? yes(get('active')) : true; p.allergens = alls(get('allergens')); p.tags = []; }
        else { p.active = idx.active >= 0 ? yes(get('active')) : true; p.stock = stockOf(get('stock')); }
        products.push(p); byName.set(norm(name), products.length - 1); added++;
      } else {
        const p = products[i], before = JSON.stringify(p);
        if (!isNaN(price) && !(p.variants && p.variants.length)) p.price = price;
        if (get('desc')) p.desc = { ...(typeof p.desc === 'object' ? p.desc : {}), [lang]: get('desc') };
        if (get('emoji')) p.emoji = get('emoji');
        if (cat) p.cat = cat;
        if (idx.active >= 0 && get('active')) p[carta ? 'available' : 'active'] = yes(get('active'));
        if (carta && idx.allergens >= 0) p.allergens = alls(get('allergens'));
        if (!carta && idx.stock >= 0) p.stock = stockOf(get('stock'));
        if (JSON.stringify(p) !== before) updated++;
      }
    });
    function stockOf(s) { const v = num(s); return isNaN(v) ? null : Math.max(0, Math.round(v)); }
    // Al·lèrgens: s'entenen per la clau (lactosa) o pel nom en qualsevol idioma (Lactis, Lácteos, Milk…)
    function alls(s) {
      const flat = x => norm(x).replace(/ /g, '');
      const src = allergenKeys || [];
      const entries = Array.isArray(src) ? src.map(k => [k, [k]]) : Object.entries(src).map(([k, v]) => [k, [k, v.ca, v.es, v.en].filter(Boolean)]);
      return String(s || '').split(/[,;/]+/).map(flat).filter(Boolean)
        .map(x => (entries.find(([, names]) => names.some(n => flat(n) === x)) || entries.find(([, names]) => names.some(n => flat(n).startsWith(x) || x.startsWith(flat(n)))) || [])[0])
        .filter(Boolean).filter((k, j, a) => a.indexOf(k) === j);
    }
    return { categories, products, added, updated, skipped, newCats: categories.length - client.categories.length };
  }

  // Tot el flux: triar fitxer → resum → confirmar → desar.
  //   o: { client, kind: 'botiga'|'carta', lang, allergenKeys, canAddCategories, save(products, categories), modal, closeModal, toast, done() }
  async function importProducts(o) {
    const rows = await pick();
    if (!rows) return;
    if (rows.error) return o.toast('⚠️ No s\'ha pogut llegir el fitxer.');
    const plan = planProducts(o.client, rows, o.kind, o.lang, o.allergenKeys, o.canAddCategories);
    const what = o.kind === 'carta' ? ['plat', 'plats'] : ['producte', 'productes'];
    if (plan.error) return o.modal(`<h3>📥 Pujar des d'Excel</h3><p>No hem trobat la columna <b>Nom</b>. La primera fila del full ha de tenir els títols: <b>Categoria, Nom, Descripció, Preu</b>…</p>
      <p>El més fàcil: toca <b>«⬇️ Descarregar per a Excel»</b>, omple aquell mateix fitxer i torna'l a pujar.</p><div class="p-row"><button class="p-btn main" onclick="Panel.closeModal()">D'acord</button></div>`);
    if (!plan.added && !plan.updated) return o.modal(`<h3>📥 Pujar des d'Excel</h3><p>No hi ha res per canviar: tot el que hi ha al fitxer ja és igual a l'app.</p>${plan.skipped.length ? `<p style="font-size:.9rem">${plan.skipped.slice(0, 5).map(s => s.replace(/</g, '&lt;')).join('<br>')}</p>` : ''}<div class="p-row"><button class="p-btn main" onclick="Panel.closeModal()">D'acord</button></div>`);
    window.__fullApply = async () => {
      o.closeModal();
      try { await o.save(plan.products, plan.categories); o.toast(`✅ Fet: ${plan.added} nous, ${plan.updated} actualitzats`); o.done(); }
      catch (_) { o.toast('⚠️ No s\'ha pogut desar. Revisa la connexió.'); }
    };
    o.modal(`<h3>📥 Pujar des d'Excel</h3>
      <p>Això és el que canviarà:</p>
      <ul style="margin:8px 0 12px 18px;line-height:1.7">
        ${plan.added ? `<li><b>${plan.added}</b> ${plan.added === 1 ? what[0] + ' nou' : what[1] + ' nous'}</li>` : ''}
        ${plan.updated ? `<li><b>${plan.updated}</b> ${plan.updated === 1 ? what[0] + ' actualitzat' : what[1] + ' actualitzats'} (preu, descripció…)</li>` : ''}
        ${plan.newCats ? `<li><b>${plan.newCats}</b> ${plan.newCats === 1 ? 'categoria nova' : 'categories noves'}</li>` : ''}
      </ul>
      ${plan.skipped.length ? `<p style="font-size:.88rem;color:#b45309">No s'afegiran (${plan.skipped.length}):<br>${plan.skipped.slice(0, 5).map(s => s.replace(/</g, '&lt;')).join('<br>')}${plan.skipped.length > 5 ? '<br>…' : ''}</p>` : ''}
      <p style="font-size:.88rem;opacity:.75">No s'esborra res: el que no surt al fitxer es queda com està. Les fotos es posen des de «✏️ Editar».</p>
      <div class="p-row"><button class="p-btn sec" onclick="Panel.closeModal()">Cancel·lar</button><button class="p-btn main" onclick="__fullApply()">Sí, aplicar</button></div>`);
  }

  return { download, pick, read, parseCSV, productRows, planProducts, importProducts, money };
})();
