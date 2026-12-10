// XatBot: la finestreta de xat amb l'assistent del negoci (IA). Un sol fitxer per a tres usos:
//   1) dins de les apps de CreaTuApp: remote.js el carrega sol si el negoci té el bot activat (config.bot.enabled)
//   2) pàgina pròpia del XatBot independent (apps/xatbot/index.html): XatBot.mount({ ..., full: true })
//   3) a la web de qualsevol negoci, enganxant:
//        <script src="https://creatuap.com/apps/shared/bot.js" data-c="ADREÇA-DEL-NEGOCI" async></script>
// Tot va dins d'un "shadow DOM", perquè els estils de la web on s'enganxa no el desfacin (ni ell a la web).
// Les respostes les dona la funció del servidor bot-chat (supabase/functions/bot-chat).
(function () {
  if (window.XatBot) return;
  const API = 'https://yakopwhkkvpjffisdfkk.supabase.co';
  const KEY = 'sb_publishable_z1sWB4b5NH1Ao5FzNvLc_Q_Rj_h22Ka';   // clau pública (la mateixa que config.js)
  const T = {
    ca: { hello: n => `Hola! 👋 Soc l'assistent de ${n}. En què et puc ajudar?`, ph: 'Escriu la teva pregunta…', send: 'Enviar', open: 'Obrir el xat', close: 'Tancar el xat',
      by: 'Assistent automàtic · pot equivocar-se', err: "Ara mateix no puc respondre. Torna-ho a provar d'aquí a una estona.", off: "L'assistent no està disponible ara mateix.",
      limit: 'Has fet moltes preguntes seguides. Torna-ho a provar més tard.', reset: 'Nova conversa', call: "Si ho necessites ara, truca'ns:",
      ideas: ['Quin horari teniu?', 'On sou?', 'Quins preus teniu?'] },
    es: { hello: n => `¡Hola! 👋 Soy el asistente de ${n}. ¿En qué te puedo ayudar?`, ph: 'Escribe tu pregunta…', send: 'Enviar', open: 'Abrir el chat', close: 'Cerrar el chat',
      by: 'Asistente automático · puede equivocarse', err: 'Ahora mismo no puedo responder. Vuelve a probarlo dentro de un rato.', off: 'El asistente no está disponible ahora mismo.',
      limit: 'Has hecho muchas preguntas seguidas. Vuelve a probarlo más tarde.', reset: 'Nueva conversación', call: 'Si lo necesitas ahora, llámanos:',
      ideas: ['¿Qué horario tenéis?', '¿Dónde estáis?', '¿Qué precios tenéis?'] },
    en: { hello: n => `Hi! 👋 I'm ${n}'s assistant. How can I help?`, ph: 'Type your question…', send: 'Send', open: 'Open chat', close: 'Close chat',
      by: 'Automated assistant · may make mistakes', err: "I can't answer right now. Please try again in a while.", off: 'The assistant is not available right now.',
      limit: "You've asked a lot of questions in a row. Please try again later.", reset: 'New conversation', call: 'If you need it now, call us:',
      ideas: ['What are your opening hours?', 'Where are you?', 'What are your prices?'] }
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const okColor = c => /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#7c3aed';

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    .bubble { position: fixed; right: 16px; bottom: var(--xb-bottom, 88px); width: 60px; height: 60px; border-radius: 50%; border: 0; cursor: pointer;
      background: var(--xb-c); color: #fff; font-size: 28px; box-shadow: 0 10px 30px rgba(0,0,0,.28); z-index: 2147483000; display: grid; place-items: center; }
    .panel { position: fixed; right: 16px; bottom: var(--xb-bottom, 88px); width: min(380px, calc(100vw - 32px)); height: min(560px, calc(100vh - 120px));
      background: #fff; color: #111827; border-radius: 20px; box-shadow: 0 24px 70px rgba(0,0,0,.3); z-index: 2147483001; display: none; flex-direction: column; overflow: hidden; }
    .panel.open { display: flex; }
    .full { position: static; display: flex; width: 100%; max-width: 640px; height: 100%; margin: 0 auto; border-radius: 0; box-shadow: none; }
    .top { background: var(--xb-c); color: #fff; padding: 14px 16px; display: flex; align-items: center; gap: 10px; }
    .top .lg { width: 38px; height: 38px; border-radius: 50%; background: rgba(255,255,255,.22); display: grid; place-items: center; font-size: 20px; overflow: hidden; flex-shrink: 0; }
    .top .lg img { width: 100%; height: 100%; object-fit: cover; }
    .top b { display: block; font-size: 15px; } .top small { font-size: 12px; opacity: .85; }
    .top .sp { flex: 1; min-width: 0; }
    .top button { background: rgba(255,255,255,.18); color: #fff; border: 0; border-radius: 10px; padding: 7px 10px; cursor: pointer; font-size: 13px; }
    .msgs { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 8px; background: #f6f7f9; }
    .m { max-width: 85%; padding: 9px 13px; border-radius: 16px; font-size: 15px; line-height: 1.4; white-space: pre-wrap; word-wrap: break-word; }
    .m.u { align-self: flex-end; background: var(--xb-c); color: #fff; border-bottom-right-radius: 4px; }
    .m.b { align-self: flex-start; background: #fff; border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; }
    .m.e { align-self: center; background: #fef3c7; color: #92400e; font-size: 13px; }
    .m.e a { color: #92400e; font-weight: 700; white-space: nowrap; }
    .m.t { color: #9ca3af; letter-spacing: 2px; }
    .ideas { display: flex; flex-wrap: wrap; gap: 8px; align-self: flex-start; }
    .ideas button { border: 1.5px solid var(--xb-c); color: var(--xb-c); background: #fff; border-radius: 999px; padding: 8px 12px; font-size: 14px; font-weight: 600; cursor: pointer; }
    form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e5e7eb; background: #fff; }
    input { flex: 1; min-width: 0; border: 1px solid #d1d5db; border-radius: 12px; padding: 11px 12px; font-size: 16px; color: #111827; background: #fff; }
    input:focus { outline: 2px solid var(--xb-c); border-color: transparent; }
    form button { border: 0; border-radius: 12px; padding: 0 16px; background: var(--xb-c); color: #fff; font-weight: 700; cursor: pointer; font-size: 15px; }
    form button:disabled { opacity: .5; }
    .foot { text-align: center; font-size: 11px; color: #9ca3af; padding: 0 0 8px; background: #fff; }
    @media (max-width: 480px) { .panel:not(.full) { right: 8px; left: 8px; width: auto; bottom: 8px; height: calc(100vh - 16px); } }`;

  function mount(o) {
    if (!o || !o.slug || document.getElementById('xatbot-host')) return;
    const lang = ['ca', 'es', 'en'].includes(o.lang) ? o.lang : 'ca', L = T[lang];
    const name = String(o.name || '');
    const key = 'xatbot:' + o.slug;
    let msgs = [];
    try { msgs = JSON.parse(sessionStorage.getItem(key) || '[]'); } catch (_) {}
    const save = () => { try { sessionStorage.setItem(key, JSON.stringify(msgs.slice(-30))); } catch (_) {} };

    const host = document.createElement('div');
    host.id = 'xatbot-host';
    if (o.full && o.into) o.into.appendChild(host); else document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style>
      ${o.full ? '' : `<button class="bubble" aria-label="${esc(L.open)}">💬</button>`}
      <section class="panel ${o.full ? 'full open' : ''}" role="dialog" aria-label="${esc(name)}">
        <div class="top"><span class="lg">${o.logoImg ? `<img src="${esc(o.logoImg)}" alt="">` : esc(o.logo || '💬')}</span>
          <span class="sp"><b>${esc(name)}</b><small>${esc(L.by)}</small></span>
          <button class="rs" type="button" title="${esc(L.reset)}" aria-label="${esc(L.reset)}">↺</button>${o.full ? '' : `<button class="cl" type="button" aria-label="${esc(L.close)}">✕</button>`}</div>
        <div class="msgs" aria-live="polite"></div>
        <form><input maxlength="600" placeholder="${esc(L.ph)}" aria-label="${esc(L.ph)}"><button type="submit">${esc(L.send)}</button></form>
        <div class="foot">XatBot · CreaTuApp</div>
      </section>`;
    host.style.setProperty('--xb-c', okColor(o.color));
    if (o.bottom != null) host.style.setProperty('--xb-bottom', o.bottom + 'px');
    const $ = s => root.querySelector(s);
    const panel = $('.panel'), list = $('.msgs'), input = $('input'), btn = $('form button');

    function draw(extra) {
      list.innerHTML = `<div class="m b">${esc(L.hello(name))}</div>`
        + msgs.map(m => `<div class="m ${m.role === 'user' ? 'u' : 'b'}">${esc(m.text)}</div>`).join('') + (extra || '')
        // Preguntes suggerides abans de començar (per a qui no sap què escriure)
        + (!msgs.length && !extra ? `<div class="ideas">${L.ideas.map(q => `<button type="button">${esc(q)}</button>`).join('')}</div>` : '');
      list.querySelectorAll('.ideas button').forEach(b => b.addEventListener('click', () => { if (!btn.disabled) send(b.textContent); }));
      list.scrollTop = list.scrollHeight;
    }
    async function send(text) {
      msgs.push({ role: 'user', text }); save();
      draw('<div class="m b t">•••</div>');
      btn.disabled = true;
      let res = null;
      try {
        const r = await fetch(API + '/functions/v1/bot-chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY },
          body: JSON.stringify({ slug: o.slug, lang, messages: msgs.slice(-12) })
        });
        res = await r.json();
      } catch (_) { res = { error: 'network' }; }
      btn.disabled = false;
      if (res && res.reply) { msgs.push({ role: 'assistant', text: res.reply }); save(); draw(); }
      else {
        msgs.pop(); save();   // la pregunta no ha tingut resposta: es pot tornar a enviar
        const why = res && (res.error === 'ip' || res.error === 'month') ? L.limit : res && (res.error === 'off' || res.error === 'not_live') ? L.off : L.err;
        // Si el negoci té telèfon, el donem: el client no es queda penjat encara que el bot no pugui respondre.
        const tel = res && res.phone ? ` ${esc(L.call)} <a href="tel:${esc(String(res.phone).replace(/\s/g, ''))}">${esc(res.phone)}</a>` : '';
        draw(`<div class="m u">${esc(text)}</div><div class="m e">${esc(why)}${tel}</div>`);
      }
      input.focus();
    }
    $('form').addEventListener('submit', e => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || btn.disabled) return;
      input.value = ''; send(text);
    });
    $('.rs').addEventListener('click', () => { msgs = []; save(); draw(); input.focus(); });
    if (!o.full) {
      const bubble = $('.bubble');
      bubble.addEventListener('click', () => { panel.classList.add('open'); bubble.style.display = 'none'; draw(); setTimeout(() => input.focus(), 50); });
      $('.cl').addEventListener('click', () => { panel.classList.remove('open'); bubble.style.display = ''; });
    } else { draw(); }
  }

  // Ús 3: enganxat a una web externa amb data-c="adreça del negoci"
  async function auto(slug) {
    try {
      const r = await fetch(API + '/rest/v1/rpc/get_business', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body: JSON.stringify({ p_slug: slug }) });
      const b = await r.json();
      if (!b || !b.live || !b.config || (b.app !== 'xatbot' && !(b.config.bot && b.config.bot.enabled))) return;
      const c = b.config, pageLang = (document.documentElement.lang || navigator.language || 'ca').slice(0, 2);
      const langs = c.languages || ['ca'];
      mount({ slug, name: c.name, color: c.color, logo: c.logo, logoImg: c.logoImg, lang: langs.includes(pageLang) ? pageLang : langs[0], bottom: 20 });
    } catch (_) { /* si no es pot carregar, la web continua igual */ }
  }

  window.XatBot = { mount };
  const me = document.currentScript;
  if (me && me.dataset && me.dataset.c) {
    const go = () => auto(me.dataset.c);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }
})();
