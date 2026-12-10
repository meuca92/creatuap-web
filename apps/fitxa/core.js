// Fitxa · càlcul de jornades a partir dels fitxatges (ho fan servir el treballador i el panell).
// Un fitxatge: { id, kind: 'in'|'pause'|'resume'|'out'|'void', at, source, ref, reason }.
// Els 'void' anul·len el fitxatge que diuen (ref): no compten, però es continuen veient a l'historial.

const FX = (() => {
  const H16 = 16 * 3600e3;
  const ms = v => new Date(v).getTime();

  // Fitxatges que compten, en ordre.
  function effective(list) {
    const voided = new Set(list.filter(p => p.kind === 'void').map(p => p.ref));
    return list.filter(p => p.kind !== 'void' && !voided.has(p.id)).sort((a, b) => ms(a.at) - ms(b.at));
  }

  // Jornades: d'una entrada a la seva sortida, restant les pauses. Si fa més de 16 h que va entrar i
  // no ha sortit, la jornada queda tancada a l'última marca coneguda i es marca "s'ha oblidat de sortir".
  function sessions(list, now = Date.now()) {
    const out = [];
    let cur = null;
    const close = (endAt, forgot) => {
      if (cur.pauseFrom != null) { cur.pauseMs += Math.max(0, endAt - cur.pauseFrom); cur.pauseFrom = null; }
      cur.end = endAt; cur.forgot = !!forgot;
      cur.workedMs = Math.max(0, cur.end - cur.start - cur.pauseMs);
      out.push(cur); cur = null;
    };
    for (const p of effective(list)) {
      const t = ms(p.at);
      if (cur && t - cur.start > H16 && p.kind === 'in') close(cur.last, true);
      if (p.kind === 'in') { if (cur) close(cur.last, true); cur = { start: t, last: t, pauseMs: 0, pauseFrom: null, punches: [p] }; continue; }
      if (!cur) continue;                       // pausa o sortida sense entrada: no compta
      cur.punches.push(p); cur.last = t;
      if (p.kind === 'pause' && cur.pauseFrom == null) cur.pauseFrom = t;
      else if (p.kind === 'resume' && cur.pauseFrom != null) { cur.pauseMs += t - cur.pauseFrom; cur.pauseFrom = null; }
      else if (p.kind === 'out') close(t, false);
    }
    if (cur) {
      if (now - cur.start > H16) close(cur.last, true);
      else {                                    // encara treballant (o en pausa)
        const pausing = cur.pauseFrom != null;
        out.push({ ...cur, end: null, open: true, paused: pausing,
          workedMs: Math.max(0, (pausing ? cur.pauseFrom : now) - cur.start - cur.pauseMs) });
      }
    }
    return out;
  }

  const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hhmm = t => new Date(t).toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' });
  const dur = m => { const min = Math.round(m / 60000); return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`; };
  const hours = m => Math.round(m / 36e3) / 100;   // en hores, amb 2 decimals (per a l'Excel)
  const monthRange = ym => { const [y, mo] = ym.split('-').map(Number); return [new Date(y, mo - 1, 1), new Date(y, mo, 1)]; };
  const thisMonth = () => dayKey(Date.now()).slice(0, 7);
  const KIND = { ca: { in: 'Entrada', pause: 'Pausa', resume: 'Torna de la pausa', out: 'Sortida', void: 'Anul·lat' },
                 es: { in: 'Entrada', pause: 'Pausa', resume: 'Vuelta de la pausa', out: 'Salida', void: 'Anulado' } };

  return { effective, sessions, dayKey, hhmm, dur, hours, monthRange, thisMonth, KIND };
})();
