/* Portal del servidor — reloj y tiempo de Tenerife + estado de servicios */
(() => {
  'use strict';

  const TZ = 'Atlantic/Canary';
  const STATUS_EVERY = 15_000;     // ms
  const WEATHER_EVERY = 10 * 60_000;
  const STALE_AFTER = 90;          // s

  const LOCATIONS = [
    { id: 'sc',  name: 'Santa Cruz',        lat: 28.4636, lon: -16.2518 },
    { id: 'll',  name: 'La Laguna',         lat: 28.4874, lon: -16.3159 },
    { id: 'pc',  name: 'Puerto de la Cruz', lat: 28.4142, lon: -16.5449 },
    { id: 'lc',  name: 'Los Cristianos',    lat: 28.0510, lon: -16.7166 },
    { id: 'td',  name: 'El Teide',          lat: 28.2724, lon: -16.6425 },
  ];

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
  };

  /* ---------- Utilidades de formato ---------- */
  const fmtGB = (b) => (b / 1024 ** 3).toFixed(b >= 10 * 1024 ** 3 ? 0 : 1);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  function fmtDuration(sec) {
    sec = Math.max(0, Math.floor(sec));
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    if (d) return `${d} d ${h} h`;
    if (h) return `${h} h ${m} min`;
    if (m) return `${m} min`;
    return `${sec} s`;
  }
  const ago = (sec) => (sec < 5 ? 'ahora mismo' : `hace ${fmtDuration(sec)}`);

  /* Partes de fecha/hora en Canarias */
  const partsFmt = new Intl.DateTimeFormat('es-ES', {
    timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZoneName: 'shortOffset',
  });
  function canaryNow() {
    const p = Object.fromEntries(partsFmt.formatToParts(new Date()).map((x) => [x.type, x.value]));
    return { ...p, minutes: +p.hour * 60 + +p.minute + +p.second / 60 };
  }
  const hhmmToMin = (iso) => { const [h, m] = iso.slice(11, 16).split(':'); return +h * 60 + +m; };

  /* ---------- Efecto de luz que sigue al ratón ---------- */
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.spot');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  /* ---------- Tema ---------- */
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    $('meta[name="theme-color"]').content = next === 'dark' ? '#070a12' : '#eef2f9';
    store.set('portal-theme', next);
  });

  /* ================= RELOJ ================= */
  let sunTimes = null; // { rise, set, nextRise } en minutos del día

  function tickClock() {
    const n = canaryNow();
    $('#clockHM').textContent = `${n.hour}:${n.minute}`;
    $('#clockS').textContent = n.second;
    $('#clockDate').textContent = `${n.weekday}, ${n.day} de ${n.month} de ${n.year}`;
    const summer = n.timeZoneName && n.timeZoneName !== 'GMT';
    $('#tzLabel').textContent = summer ? 'WEST · UTC+1' : 'WET · UTC+0';
    const h = +n.hour;
    $('#greeting').textContent = h >= 6 && h < 13 ? 'Buenos días' : h >= 13 && h < 20 ? 'Buenas tardes' : 'Buenas noches';
    if (sunTimes) drawSun(n.minutes);
  }

  function drawSun(now) {
    const { rise, set, nextRise } = sunTimes;
    const dot = $('#sunDot');
    const isDay = now >= rise && now <= set;
    let p;
    if (isDay) {
      p = (now - rise) / (set - rise);
      const left = set - now;
      $('#sunStateK').textContent = 'Luz restante';
      $('#sunState').textContent = `${Math.floor(left / 60)} h ${Math.floor(left % 60)} min`;
    } else {
      const nightLen = 1440 - (set - nextRise);
      const since = now > set ? now - set : now + 1440 - set;
      p = Math.min(1, since / nightLen);
      const left = Math.max(0, nightLen - since);
      $('#sunStateK').textContent = 'Amanece en';
      $('#sunState').textContent = `${Math.floor(left / 60)} h ${Math.floor(left % 60)} min`;
    }
    const a = Math.PI * p;
    dot.setAttribute('cx', (150 - 130 * Math.cos(a)).toFixed(1));
    dot.setAttribute('cy', (110 - 90 * Math.sin(a)).toFixed(1));
    dot.classList.toggle('night', !isDay);
    $('#arcFg').style.strokeDasharray = isDay ? `${(p * 100).toFixed(1)} 100` : '0 100';
  }

  tickClock();
  setInterval(tickClock, 1000);

  /* ================= TIEMPO ================= */
  const WX = {
    0: 'Despejado', 1: 'Mayormente despejado', 2: 'Parcialmente nublado', 3: 'Nublado',
    45: 'Niebla', 48: 'Niebla con escarcha',
    51: 'Llovizna ligera', 53: 'Llovizna', 55: 'Llovizna intensa', 56: 'Llovizna helada', 57: 'Llovizna helada',
    61: 'Lluvia ligera', 63: 'Lluvia', 65: 'Lluvia intensa', 66: 'Lluvia helada', 67: 'Lluvia helada',
    71: 'Nieve ligera', 73: 'Nieve', 75: 'Nieve intensa', 77: 'Granizo fino',
    80: 'Chubascos ligeros', 81: 'Chubascos', 82: 'Chubascos fuertes', 85: 'Chubascos de nieve', 86: 'Chubascos de nieve',
    95: 'Tormenta', 96: 'Tormenta con granizo', 99: 'Tormenta con granizo',
  };
  function kind(code) {
    if (code <= 1) return 'clear';
    if (code === 2) return 'partly';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'storm';
    return 'rain';
  }
  function sky(code, isDay) {
    const k = kind(code);
    if (k === 'clear' || k === 'partly') return isDay ? 'clear-day' : 'clear-night';
    if (k === 'fog' || k === 'cloudy') return 'cloudy';
    return k;
  }

  /* Iconos SVG animados */
  const CLOUD = 'M28 74h46a15 15 0 0 0 0-30a20 20 0 0 0-37-6a16 16 0 0 0-9 36z';
  const sunSvg = (cx = 50, cy = 50, r = 17) => `
    <g class="wx-sun-rays" style="transform-origin:${cx}px ${cy}px">${Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4, r1 = r + 7, r2 = r + 14;
      return `<line x1="${cx + r1 * Math.cos(a)}" y1="${cy + r1 * Math.sin(a)}" x2="${cx + r2 * Math.cos(a)}" y2="${cy + r2 * Math.sin(a)}" stroke="#ffc940" stroke-width="4" stroke-linecap="round"/>`;
    }).join('')}</g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffc940" style="filter:drop-shadow(0 0 8px rgba(255,180,60,.7))"/>`;
  const moonSvg = (cx = 50, cy = 50, r = 19) =>
    `<path d="M${cx + r * .35} ${cy - r} a${r} ${r} 0 1 0 ${r * .65} ${r * 1.55} a${r * .85} ${r * .85} 0 0 1 -${r * .65} -${r * 1.55}z" fill="#e5ebff" style="filter:drop-shadow(0 0 8px rgba(190,205,255,.7))"/>`;
  const cloudSvg = (dx = 0, dy = 0, s = 1, back = false) =>
    `<g class="wx-cloud${back ? ' back' : ''}"><path d="${CLOUD}" transform="translate(${dx} ${dy}) scale(${s})" fill="${back ? '#9fb0cf' : '#e9eefb'}" stroke="rgba(60,80,130,.18)" stroke-width="1.2"/></g>`;

  function icon(code, isDay) {
    const k = kind(code);
    const body = (() => {
      switch (k) {
        case 'clear': return isDay ? sunSvg() : moonSvg();
        case 'partly': return (isDay ? sunSvg(38, 38, 14) : moonSvg(40, 36, 15)) + cloudSvg(8, 10, .95);
        case 'cloudy': return cloudSvg(-10, -8, .9, true) + cloudSvg(4, 4, 1);
        case 'fog': return cloudSvg(0, -10, 1) + [70, 80, 90].map((y, i) => `<line x1="${22 + i * 4}" y1="${y}" x2="${80 - i * 4}" y2="${y}" stroke="#b6c3dc" stroke-width="4" stroke-linecap="round"/>`).join('');
        case 'snow': return cloudSvg(0, -12, 1) + `<g>${[36, 52, 68].map((x, i) => `<circle class="wx-drop" cx="${x}" cy="${80 + (i % 2) * 6}" r="3.6" fill="#f2f6ff"/>`).join('')}</g>`;
        case 'storm': return cloudSvg(0, -12, 1, true) + `<path class="wx-bolt" d="M52 64 40 84h10l-6 14 16-22H50l6-12z" fill="#ffd34d"/>`;
        default: return cloudSvg(0, -12, 1) + `<g>${[38, 52, 66].map((x) => `<line class="wx-drop" x1="${x}" y1="74" x2="${x - 4}" y2="86" stroke="#6aa8ff" stroke-width="4" stroke-linecap="round"/>`).join('')}</g>`;
      }
    })();
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
  }

  const windDir = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(deg / 45) % 8];
  const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: 'UTC' });

  let currentLoc = LOCATIONS.find((l) => l.id === store.get('portal-loc')) || LOCATIONS[0];
  const wxCache = new Map();

  function renderTabs() {
    $('#locTabs').innerHTML = LOCATIONS.map((l) =>
      `<button role="tab" data-id="${l.id}" aria-selected="${l.id === currentLoc.id}">${esc(l.name)}</button>`).join('');
  }
  $('#locTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b || b.dataset.id === currentLoc.id) return;
    currentLoc = LOCATIONS.find((l) => l.id === b.dataset.id);
    store.set('portal-loc', currentLoc.id);
    renderTabs();
    loadWeather();
  });

  async function loadWeather(force = false) {
    const loc = currentLoc;
    const cached = wxCache.get(loc.id);
    if (cached && !force && Date.now() - cached.at < WEATHER_EVERY) return renderWeather(cached.data);
    $('#weatherCard').style.opacity = '.75';
    const url = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
      latitude: loc.lat, longitude: loc.lon, timezone: TZ, forecast_days: 7,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m',
      hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max',
    });
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      wxCache.set(loc.id, { at: Date.now(), data });
      if (loc === currentLoc) renderWeather(data);
    } catch (err) {
      $('#wxDesc').textContent = 'No se pudo cargar el tiempo';
      $('#weatherUpdated').textContent = 'Sin conexión';
    } finally {
      $('#weatherCard').style.opacity = '';
    }
  }

  function renderWeather(d) {
    const c = d.current, day = d.daily;
    $('#weatherCard').dataset.sky = sky(c.weather_code, c.is_day);
    $('#wxIcon').innerHTML = icon(c.weather_code, c.is_day);
    $('#wxTemp').textContent = Math.round(c.temperature_2m);
    $('#wxDesc').textContent = WX[c.weather_code] ?? '—';
    $('#wxRange').textContent = `Máx ${Math.round(day.temperature_2m_max[0])}° · Mín ${Math.round(day.temperature_2m_min[0])}°`;
    $('#wxFeels').textContent = `${Math.round(c.apparent_temperature)}°`;
    $('#wxHum').textContent = `${c.relative_humidity_2m}%`;
    $('#wxWind').textContent = `${Math.round(c.wind_speed_10m)} km/h ${windDir(c.wind_direction_10m)}`;
    const uv = day.uv_index_max[0];
    $('#wxUv').textContent = uv == null ? '—' : `${uv.toFixed(0)} ${uv < 3 ? 'bajo' : uv < 6 ? 'moderado' : uv < 8 ? 'alto' : 'muy alto'}`;
    $('#weatherUpdated').textContent = `Actualizado ${c.time.slice(11, 16)}`;

    // Próximas 24 h
    const nowHour = c.time.slice(0, 13);
    let start = d.hourly.time.findIndex((t) => t.slice(0, 13) === nowHour);
    if (start < 0) start = 0;
    $('#hourly').innerHTML = d.hourly.time.slice(start, start + 24).map((t, i) => {
      const k = start + i, pp = d.hourly.precipitation_probability[k];
      return `<div class="hour${i === 0 ? ' now' : ''}">
        <span class="h">${i === 0 ? 'Ahora' : t.slice(11, 16)}</span>
        <span class="i">${icon(d.hourly.weather_code[k], d.hourly.is_day[k])}</span>
        <span class="t">${Math.round(d.hourly.temperature_2m[k])}°</span>
        <span class="p">${pp >= 20 ? `💧${pp}%` : ''}</span>
      </div>`;
    }).join('');

    // 6 días
    const lo = Math.min(...day.temperature_2m_min.slice(0, 6)), hi = Math.max(...day.temperature_2m_max.slice(0, 6));
    $('#daily').innerHTML = day.time.slice(0, 6).map((t, i) => {
      const mn = day.temperature_2m_min[i], mx = day.temperature_2m_max[i];
      const l = ((mn - lo) / (hi - lo || 1)) * 100, w = ((mx - mn) / (hi - lo || 1)) * 100;
      const pp = day.precipitation_probability_max[i];
      return `<div class="day" title="${esc(WX[day.weather_code[i]] ?? '')}${pp ? ` · lluvia ${pp}%` : ''}">
        <span class="d">${i === 0 ? 'Hoy' : dayFmt.format(new Date(t + 'T12:00:00Z')).replace('.', '')}</span>
        <span class="i">${icon(day.weather_code[i], 1)}</span>
        <span class="bar"><i style="left:${l}%;width:${Math.max(w, 6)}%"></i></span>
        <span class="mm"><b>${Math.round(mx)}°</b> ${Math.round(mn)}°</span>
      </div>`;
    }).join('');

    sunTimes = { rise: hhmmToMin(day.sunrise[0]), set: hhmmToMin(day.sunset[0]), nextRise: hhmmToMin(day.sunrise[1] ?? day.sunrise[0]) };
    $('#sunrise').textContent = day.sunrise[0].slice(11, 16);
    $('#sunset').textContent = day.sunset[0].slice(11, 16);
    drawSun(canaryNow().minutes);
  }

  renderTabs();
  loadWeather();
  setInterval(() => loadWeather(true), WEATHER_EVERY);

  /* ================= ESTADO DEL SERVIDOR ================= */
  const ICONS = {
    workflow: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><rect x="15" y="3" width="6" height="6" rx="1.5"/><path d="M9 6h6M18 9v6M6 9v6a3 3 0 0 0 3 3h6"/></svg>',
    shop: '<svg viewBox="0 0 24 24"><path d="M4 7h16l-1.5 11a2 2 0 0 1-2 1.8h-9a2 2 0 0 1-2-1.8z"/><path d="M8.5 7V6a3.5 3.5 0 0 1 7 0v1"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>',
    doc: '<svg viewBox="0 0 24 24"><path d="M6.5 3h7l4 4v14h-11z"/><path d="M13.5 3v4h4M9 12h6M9 16h6"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 10z"/></svg>',
    sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>',
    play: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M10 9v6l5-3z"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    container: '<svg viewBox="0 0 24 24"><path d="M12 3 3.5 7.5v9L12 21l8.5-4.5v-9z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/></svg>',
    db: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/></svg>',
  };
  const arrow = '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></svg>';

  let lastStatus = null, firstRender = true;

  async function loadStatus() {
    try {
      const r = await fetch(`status.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      lastStatus = await r.json();
      renderStatus(lastStatus);
    } catch {
      const g = $('#globalStatus');
      g.dataset.state = 'warn';
      $('.label', g).textContent = 'Sin datos del servidor';
    }
  }

  function badge(state, text, extra = '') {
    return `<span class="badge ${state}"><span class="dot"></span>${esc(text)}${extra}</span>`;
  }

  function setGauge(id, value, sub, subText) {
    const g = $(id);
    g.style.setProperty('--p', Math.min(100, value));
    g.classList.toggle('mid', value >= 70 && value < 88);
    g.classList.toggle('high', value >= 88);
    $('b', g).textContent = Math.round(value);
    $(sub).textContent = subText;
  }

  function renderStatus(s) {
    const host = location.hostname;
    const reveal = firstRender ? ' reveal' : '';

    // Cabecera
    $('#hostname').innerHTML = `${esc(s.host.hostname)}<small>${esc(s.host.ip ?? '')}</small>`;
    document.title = `${s.host.hostname} · Inicio`;

    // Apps
    $('#apps').innerHTML = s.apps.map((a, i) => {
      const url = a.url.replaceAll('{host}', host);
      const st = a.up ? badge('ok', 'En línea', a.ms != null ? ` <span class="ms">${a.ms} ms</span>` : '') : badge('bad', 'Caído');
      return `<a class="card app spot${reveal}" style="--accent:${esc(a.accent || '#6aa8ff')};animation-delay:${i * 60}ms"
                href="${esc(url)}" target="_blank" rel="noopener" data-search="${esc(`${a.name} ${a.description} ${url}`.toLowerCase())}">
        <div class="app-top"><span class="app-icon">${ICONS[a.icon] || ICONS.globe}</span>${st}</div>
        <div><h3>${esc(a.name)}</h3><p>${esc(a.description)}</p></div>
        <div class="app-foot"><span class="app-url">${esc(url.replace(/^https?:\/\//, ''))}</span><span class="open">Abrir ${arrow}</span></div>
      </a>`;
    }).join('');
    const upApps = s.apps.filter((a) => a.up).length;
    $('#appsCount').textContent = `${upApps}/${s.apps.length} en línea`;

    // Recursos
    const sys = s.system, m = sys.mem, dk = sys.disk;
    setGauge('#gCpu', sys.cpu, '#cpuSub', `${sys.cores} núcleos · carga ${sys.load[0].toFixed(2)}${sys.temp != null ? ` · ${sys.temp}°C` : ''}`);
    setGauge('#gMem', pct(m.used, m.total), '#memSub', `${fmtGB(m.used)} / ${fmtGB(m.total)} GB`);
    setGauge('#gDisk', pct(dk.used, dk.total), '#diskSub', `${fmtGB(dk.used)} / ${fmtGB(dk.total)} GB`);
    setGauge('#gSwap', pct(m.swap_used, m.swap_total), '#swapSub', m.swap_total ? `${fmtGB(m.swap_used)} / ${fmtGB(m.swap_total)} GB` : 'sin swap');
    $('#uptime').textContent = fmtDuration(s.host.uptime);
    $('#loadSub').textContent = `${s.host.os} · kernel ${s.host.kernel}`;
    $('#hostMeta').textContent = `${s.host.ip ?? ''}`;

    // Contenedores
    const ctRunning = s.containers.filter((c) => c.state === 'running').length;
    $('#ctCount').textContent = `${ctRunning}/${s.containers.length} activos`;
    $('#containers').innerHTML = s.containers.length ? s.containers.map((c) => {
      const ports = [...new Set([...(c.ports || '').matchAll(/:(\d+)->/g)].map((x) => x[1]))];
      let st;
      if (c.state !== 'running') st = badge(c.state === 'restarting' ? 'warn' : 'bad', c.state === 'restarting' ? 'Reiniciando' : 'Detenido');
      else if (c.health === 'unhealthy') st = badge('warn', 'Con fallos');
      else st = badge('ok', c.health === 'healthy' ? 'Saludable' : 'Activo');
      const mem = c.mem ? c.mem.split('/')[0].trim() : '';
      const isDb = /postgres|mysql|maria|redis|mongo/i.test(c.image);
      return `<div class="row${reveal}" data-search="${esc(`${c.name} ${c.image} docker contenedor`.toLowerCase())}">
        <span class="row-icon">${isDb ? ICONS.db : ICONS.container}</span>
        <div style="min-width:0"><h4>${esc(c.name)}</h4><div class="sub">${esc(c.image.replace(/^docker\.n8n\.io\//, ''))}${ports.length ? ` · :${ports.join(', :')}` : ''}</div></div>
        <div class="right">${st}<span class="res">${esc(mem)}${c.cpu ? ` · CPU ${esc(c.cpu)}` : ''}</span></div>
      </div>`;
    }).join('') : '<div class="row"><div></div><div class="sub">No hay contenedores</div></div>';

    // Servicios systemd
    const now = Date.now() / 1000;
    const svcUp = s.services.filter((x) => x.state === 'active').length;
    $('#svcCount').textContent = `${svcUp}/${s.services.length} activos`;
    $('#services').innerHTML = s.services.map((x) => {
      const cls = x.state === 'active' ? '' : x.state === 'activating' || x.state === 'reloading' ? ' warn' : ' down';
      const when = x.state === 'active' && x.since ? `Activo ${ago(now - x.since)}` : x.state === 'active' ? 'Activo' : `Estado: ${x.state}`;
      return `<div class="card svc spot${cls}${reveal}" title="${esc(x.unit)}.service · ${esc(when)}" data-search="${esc(`${x.name} ${x.unit} ${x.description}`.toLowerCase())}">
        <span class="led"></span>
        <div><h4>${esc(x.name)}</h4><p>${esc(x.description)}</p></div>
      </div>`;
    }).join('');

    // Estado global
    const problems = (s.apps.length - upApps) + (s.containers.length - ctRunning) + (s.services.length - svcUp)
      + s.containers.filter((c) => c.health === 'unhealthy').length;
    const g = $('#globalStatus');
    g.dataset.state = problems ? 'bad' : 'ok';
    $('.label', g).textContent = problems ? `${problems} incidencia${problems > 1 ? 's' : ''}` : 'Todo operativo';

    firstRender = false;
    applySearch();
    tickFooter();
  }

  function tickFooter() {
    if (!lastStatus) return;
    const age = (Date.now() - Date.parse(lastStatus.generated)) / 1000;
    const el = $('#lastUpdate');
    el.classList.toggle('stale', age > STALE_AFTER);
    el.textContent = age > STALE_AFTER
      ? `⚠ Datos del servidor desactualizados (${ago(age)}) — ¿está activo el recolector?`
      : `Servidor actualizado ${ago(age)}`;
  }
  setInterval(tickFooter, 1000);

  loadStatus();
  setInterval(loadStatus, STATUS_EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadStatus(); loadWeather(); } });

  /* ---------- Buscar ---------- */
  const search = $('#search');
  function applySearch() {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll('[data-search]').forEach((el) => {
      const hit = !q || el.dataset.search.includes(q);
      el.classList.toggle('hidden-by-search', !hit);
      if (hit) shown++;
    });
    const empty = $('#emptySearch');
    empty.hidden = !(q && shown === 0);
    $('span', empty).textContent = q;
  }
  search.addEventListener('input', applySearch);
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
    if (e.key === '/' && !typing) { e.preventDefault(); search.focus(); }
    if (e.key === 'Escape' && document.activeElement === search) { search.value = ''; applySearch(); search.blur(); }
  });

  /* ---------- Actualizar ---------- */
  $('#refreshBtn').addEventListener('click', (e) => {
    const b = e.currentTarget;
    b.classList.remove('spinning'); void b.offsetWidth; b.classList.add('spinning');
    loadStatus(); loadWeather(true);
  });
})();
