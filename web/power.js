/* Reiniciar / apagar el servidor desde el portal (con PIN) */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const btn = $('#powerBtn'), menu = $('#powerMenu'), note = $('#powerNote');
  const dlg = $('#powerDialog'), form = $('#powerForm'), pin = $('#pdPin'), err = $('#pdError'), go = $('#pdGo');
  const overlay = $('#powerOverlay');
  const items = [...menu.querySelectorAll('[role="menuitem"]')];

  const TEXT = {
    reboot: {
      title: '¿Reiniciar el servidor?', go: 'Reiniciar',
      text: 'Se cortarán n8n y este portal durante 1–2 minutos. Las automatizaciones en curso se interrumpirán. El portal se recargará solo cuando vuelva.',
    },
    poweroff: {
      title: '¿Apagar el servidor?', go: 'Apagar',
      text: 'Todo dejará de funcionar y no podrás volver a encenderlo desde aquí: habrá que pulsar el botón de encendido de la máquina.',
    },
  };
  let action = null;

  /* ---------- Menú desplegable ---------- */
  function openMenu() {
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    items[0].focus();
    checkStatus();
  }
  function closeMenu(focusBtn) {
    if (menu.hidden) return;
    menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
    if (focusBtn) btn.focus();
  }
  btn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  document.addEventListener('click', (e) => { if (!e.target.closest('#power')) closeMenu(); });
  menu.addEventListener('keydown', (e) => {
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Tab') closeMenu();
  });
  items.forEach((it) => it.addEventListener('click', () => { closeMenu(); ask(it.dataset.action); }));

  async function checkStatus() {
    try {
      const r = await fetch('api/power/status', { cache: 'no-store' });
      const d = await r.json();
      if (r.status === 503 || d.installed === false) return showNote('Aún no está activado. En el servidor: sudo ~/portal/energia/instalar.sh');
      if (!d.configured) return showNote('Falta el PIN. En el servidor: sudo ~/portal/energia/instalar.sh');
      if (d.locked_seconds > 0) return showNote(`Bloqueado por PIN incorrectos: ${Math.ceil(d.locked_seconds / 60)} min.`);
      showNote('');
    } catch { showNote('No se pudo comprobar el servicio.'); }
  }
  function showNote(t) { note.textContent = t; note.hidden = !t; }

  /* ---------- Confirmación con PIN ---------- */
  function ask(a) {
    action = a;
    const t = TEXT[a];
    $('#pdTitle').textContent = t.title;
    $('#pdText').textContent = t.text;
    go.textContent = t.go;
    dlg.dataset.action = a;
    pin.value = ''; setError('');
    go.disabled = false;
    dlg.showModal();
    setTimeout(() => pin.focus(), 50);
  }
  function setError(t) { err.textContent = t; err.hidden = !t; }
  $('#pdCancel').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // clic fuera = cancelar
  dlg.addEventListener('close', () => { pin.value = ''; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pin.value) return;
    go.disabled = true; setError('');
    const label = go.textContent; go.textContent = 'Comprobando…';
    try {
      const r = await fetch('api/power', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, pin: pin.value }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 202 && d.ok) { dlg.close(); return waitFor(action); }
      setError(d.error || `Error ${r.status}`);
      pin.select();
    } catch {
      setError('No se pudo contactar con el servidor.');
    }
    go.textContent = label; go.disabled = false;
  });

  /* ---------- Pantalla de espera ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function alive() {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(`status.json?ping=${Date.now()}`, { cache: 'no-store', signal: ctl.signal });
      clearTimeout(t);
      return r.ok;
    } catch { return false; }
  }
  function screen(title, text, done) {
    overlay.hidden = false;
    overlay.classList.toggle('done', !!done);
    $('#poTitle').textContent = title;
    $('#poText').textContent = text;
  }

  async function waitFor(a) {
    const off = a === 'poweroff';
    screen(off ? 'Apagando…' : 'Reiniciando…', 'El servidor recibirá la orden en 3 segundos.');
    const start = Date.now();
    let wentDown = false;
    for (;;) {
      await sleep(3000);
      const up = await alive();
      const secs = Math.round((Date.now() - start) / 1000);
      if (!up) wentDown = true;
      if (off) {
        if (wentDown) return screen('Servidor apagado', 'Para volver a encenderlo, pulsa el botón de encendido de la máquina. Puedes cerrar esta página.', true);
        screen('Apagando…', `Cerrando servicios… (${secs} s)`);
      } else {
        if (wentDown && up) { screen('¡Ya está de vuelta!', 'Recargando el portal…', true); await sleep(1200); return location.reload(); }
        screen('Reiniciando…', wentDown ? `Arrancando de nuevo… (${secs} s). El portal se recargará solo.` : `Cerrando servicios… (${secs} s)`);
        if (secs > 300) return screen('Está tardando demasiado', 'Lleva más de 5 minutos sin responder. Revisa la máquina o recarga esta página más tarde.', true);
      }
    }
  }
})();
