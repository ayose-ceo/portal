/* Mascota que parpadea + chat con Claude (streaming) */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const buddy = $('#buddy'), panel = $('#chatPanel'), body = $('#chatBody');
  const form = $('#chatForm'), input = $('#chatText'), send = $('#chatSend'), state = $('#chatState');
  const KEY = 'portal-chat';
  const SUGGESTIONS = ['¿Cómo está el servidor?', 'Ideas de automatizaciones con n8n', '¿Cómo hago una copia de seguridad?', 'Explícame qué hace Docker aquí'];

  let history = load();          // [{role, content}]
  let ready = null;              // ¿hay clave de API?
  let busy = false;

  /* ---------- Parpadeo natural (intervalos aleatorios, a veces doble) ---------- */
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function blinkOnce() {
    document.querySelectorAll('.buddy-img').forEach((el) => el.classList.add('blinking'));
    setTimeout(() => document.querySelectorAll('.buddy-img').forEach((el) => el.classList.remove('blinking')), 140);
  }
  (function scheduleBlink() {
    setTimeout(() => {
      blinkOnce();
      if (Math.random() < 0.3) setTimeout(blinkOnce, 260);   // doble parpadeo
      scheduleBlink();
    }, 2200 + Math.random() * 3800);
  })();
  // Saludo al cargar la página
  if (!reduced) setTimeout(() => { buddy.classList.add('hello'); setTimeout(() => buddy.classList.remove('hello'), 3200); }, 1500);

  /* ---------- Abrir / cerrar ---------- */
  function open() {
    panel.classList.add('is-open'); panel.setAttribute('aria-hidden', 'false');
    buddy.setAttribute('aria-expanded', 'true');
    render();
    checkReady();
    setTimeout(() => input.focus(), 250);
  }
  function close() {
    panel.classList.remove('is-open'); panel.setAttribute('aria-hidden', 'true');
    buddy.setAttribute('aria-expanded', 'false');
    buddy.focus({ preventScroll: true });
  }
  buddy.addEventListener('click', open);
  $('#chatClose').addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.classList.contains('is-open')) close(); });
  $('#chatNew').addEventListener('click', () => { if (busy) return; history = []; save(); render(); input.focus(); });

  /* ---------- Estado del backend ---------- */
  function setState(s, txt) { state.dataset.state = s; $('.txt', state).textContent = txt; }
  async function checkReady() {
    try {
      const r = await fetch('api/chat/status', { cache: 'no-store' });
      const d = await r.json();
      ready = !!d.ready;
      setState(ready ? 'ok' : 'warn', ready ? 'En línea' : 'Sin configurar');
    } catch {
      ready = false; setState('bad', 'Servicio de chat no disponible');
    }
    if (!history.length) render();
    updateSend();
  }

  /* ---------- Markdown seguro (escapa todo y añade formato básico) ---------- */
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function inline(s) {
    return s
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  function md(src) {
    const blocks = [];
    let s = esc(src).replace(/```[\w-]*\n?([\s\S]*?)(```|$)/g, (_, code) => {
      blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
      return `\u0000${blocks.length - 1}\u0000`;
    });
    const out = [];
    let list = null;
    const flush = () => { if (list) { out.push(`<${list.type}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.type}>`); list = null; } };
    let para = [];
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join('<br>'))}</p>`); para = []; } };
    for (const line of s.split('\n')) {
      const ul = line.match(/^\s*[-*•]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
      const code = line.match(/^\u0000(\d+)\u0000$/);
      if (ul || ol) {
        flushPara();
        const type = ul ? 'ul' : 'ol';
        if (!list || list.type !== type) { flush(); list = { type, items: [] }; }
        list.items.push((ul || ol)[1]);
      } else if (code) { flushPara(); flush(); out.push(blocks[+code[1]]); }
      else if (h) { flushPara(); flush(); out.push(`<p><strong>${inline(h[1])}</strong></p>`); }
      else if (!line.trim()) { flushPara(); flush(); }
      else { flush(); para.push(line); }
    }
    flushPara(); flush();
    return out.join('').replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
  }

  /* ---------- Pintar la conversación ---------- */
  function bubble(role, html, cls = '') {
    const el = document.createElement('div');
    el.className = `msg ${role} ${cls}`.trim();
    el.innerHTML = html;
    body.appendChild(el);
    return el;
  }
  const scrollDown = () => { body.scrollTop = body.scrollHeight; };

  function render() {
    body.innerHTML = '';
    if (!history.length) {
      const w = document.createElement('div');
      w.className = 'welcome';
      w.innerHTML = `<h4>¡Hola! Soy Claude 👋</h4>
        <p>Pregúntame lo que quieras: el estado del servidor, ideas para n8n, comandos, o cualquier otra cosa.</p>
        ${ready === false ? `<div class="setup"><strong>Aún no estoy activado.</strong> Conéctame con tu suscripción de Claude (en el servidor):
          <ol><li><code>cd ~/portal && docker compose run --rm chat claude setup-token</code> e inicia sesión en el navegador.</li>
          <li>Copia el token que aparece en <code>~/portal/chat.env</code> tras <code>CLAUDE_CODE_OAUTH_TOKEN=</code></li>
          <li>Ejecuta <code>docker compose up -d chat</code></li></ol></div>`
          : `<div class="chips">${SUGGESTIONS.map((s) => `<button type="button">${esc(s)}</button>`).join('')}</div>`}`;
      body.appendChild(w);
      w.querySelectorAll('.chips button').forEach((b) => b.addEventListener('click', () => submit(b.textContent)));
      return;
    }
    for (const m of history) bubble(m.role === 'user' ? 'user' : 'bot', m.role === 'user' ? esc(m.content) : md(m.content));
    scrollDown();
  }

  /* ---------- Enviar ---------- */
  function updateSend() { send.disabled = busy || !input.value.trim() || ready === false; }
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    updateSend();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(input.value); });

  async function submit(text) {
    text = (text || '').trim();
    if (!text || busy || ready === false) return;
    busy = true;
    input.value = ''; input.style.height = 'auto'; updateSend();
    if (!history.length) body.innerHTML = '';
    history.push({ role: 'user', content: text });
    bubble('user', esc(text));
    const typing = bubble('bot', '<span class="typing"><i></i><i></i><i></i></span>');
    typing.style.padding = '0';
    scrollDown();
    panel.classList.add('thinking');

    let answer = '', el = null, raf = 0, failed = null;
    const paint = () => { raf = 0; el.innerHTML = md(answer); scrollDown(); };

    try {
      const res = await fetch('api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `Error ${res.status}`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          if (!chunk.startsWith('data: ')) continue;
          const ev = JSON.parse(chunk.slice(6));
          if (ev.t === 'delta') {
            if (!el) { typing.remove(); el = bubble('bot', '', 'streaming'); }
            answer += ev.text;
            if (!raf) raf = requestAnimationFrame(paint);
          } else if (ev.t === 'notice') {
            bubble('notice', esc(ev.text));
          } else if (ev.t === 'error') {
            failed = ev.text;
          }
        }
      }
    } catch (err) {
      failed = err.message || 'No se pudo enviar el mensaje.';
    }

    typing.remove();
    if (raf) cancelAnimationFrame(raf);
    if (el) { el.classList.remove('streaming'); el.innerHTML = md(answer); }
    panel.classList.remove('thinking');

    if (answer.trim()) {
      history.push({ role: 'assistant', content: answer });
    } else {
      history.pop();                         // el mensaje no obtuvo respuesta: lo devolvemos al cuadro de texto
      input.value = text; input.dispatchEvent(new Event('input'));
    }
    if (failed) bubble('error', esc(failed));
    save();
    busy = false; updateSend(); scrollDown();
    input.focus();
  }

  /* ---------- Guardar la conversación (solo en esta pestaña) ---------- */
  function load() { try { return JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { return []; } }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(history.slice(-40))); } catch { /* sin almacenamiento */ } }

  checkReady();
})();
