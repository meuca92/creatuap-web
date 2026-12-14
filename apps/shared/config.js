// Connexió al servidor de CreaTuApp (Supabase, projecte "forja digital", Irlanda).
// La clau "publishable" està pensada per anar al navegador: només deixa fer el que
// permeten les regles de seguretat (RLS) de cada taula. La clau secreta MAI va aquí.
const CREATUAPP_CONFIG = {
  supabaseUrl: 'https://yakopwhkkvpjffisdfkk.supabase.co',
  supabaseKey: 'sb_publishable_z1sWB4b5NH1Ao5FzNvLc_Q_Rj_h22Ka'
};
// Dins l'app de CreaTuApp (App Store) no es paga cap quota ni servei digital: Apple ho prohibeix fora
// de les seves compres. Els pagaments de la quota es fan només al web. Els clients sí que paguen
// comandes i serveis reals (no digitals) amb Stripe.
const IN_APP = /CreaTuAppApp/i.test(navigator.userAgent || '');
if (IN_APP) {
  document.documentElement.classList.add('in-app');
  const st = document.createElement('style');
  st.textContent = '.in-app .no-app,.in-app .demo-back{display:none!important}';   // demo-back: «Tornar a CreaTuApp / Crear la meva app» de les demos
  (document.head || document.documentElement).appendChild(st);
  // Dins l'app no hi ha pestanyes: els enllaços de creatuap.com que obrien una pestanya nova
  // (panell, veure l'app…) s'obren a la mateixa pantalla, i l'app hi posa el botó de tornar.
  document.addEventListener('click', e => {
    const a = e.target instanceof Element && e.target.closest('a[target="_blank"]');
    if (a && a.href && new URL(a.href, location.href).origin === location.origin) a.target = '_self';
  }, true);
  // Dins l'app no hi ha descàrregues (cita al calendari, Excel, QR…): el fitxer es passa a l'app,
  // que obre la fulla de compartir del mòbil (Desar a Fitxers, Calendari, WhatsApp…).
  const nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    const href = this.href || '';
    if (!this.hasAttribute('download') || !window.ReactNativeWebView || !/^(blob|data):/.test(href)) return nativeClick.call(this);
    const name = this.getAttribute('download') || 'fitxer';
    fetch(href).then(r => r.blob()).then(b => new Promise((ok, ko) => {
      const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = ko; fr.readAsDataURL(b);
    })).then(data => window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'download', name, data })))
      .catch(() => nativeClick.call(this));
  };
}
