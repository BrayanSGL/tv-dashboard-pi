/* ═══════════════════════════════════════════════════════════
   display.js — Lógica del dashboard TV
   Hanna Instruments · Servicio Técnico

   Responsabilidades:
     1. Reloj en tiempo real (cada segundo)
     2. Fetch de KPIs desde Google Apps Script (cada 5 min)
     3. Polling del estado de Spotify (cada 5 seg)
     4. Controles de Spotify (play/pause/siguiente/anterior)
   ═══════════════════════════════════════════════════════════ */

'use strict';

/* ── Configuración ────────────────────────────────────────── */

// La GAS_URL se lee desde una variable global inyectada por el servidor,
// o en desarrollo puedes pegarla directamente aquí como fallback.
// En producción la Pi sirve el HTML y puede inyectarla; por ahora
// la leemos de window.__CONFIG__ si existe, o usamos una constante.
const GAS_URL = (window.__CONFIG__ && window.__CONFIG__.GAS_URL) || '';
const PROXY_URL = 'http://localhost:3001';   // Spotify proxy (corre en la misma Pi)

const REFRESH_INTERVAL_KPI     = 5 * 60 * 1000;   // 5 minutos en ms
const REFRESH_INTERVAL_SPOTIFY = 5 * 1000;          // 5 segundos en ms

/* ── Utilidades de formato ────────────────────────────────── */

/**
 * Formatea un número como moneda colombiana.
 * Ej: 26815820 → "$26.815.820"
 */
function formatCOP(valor) {
  if (valor === null || valor === undefined || isNaN(valor)) return '—';
  return '$' + Number(valor).toLocaleString('es-CO');
}

/**
 * Calcula el porcentaje y lo redondea a 1 decimal.
 * Previene división por cero.
 */
function calcPct(real, meta) {
  if (!meta || meta === 0) return 0;
  return Math.min((real / meta) * 100, 999);  // cap en 999% para no romper el layout
}

/**
 * Determina el color semáforo basado en el % de cumplimiento.
 * Verde: ≥ 90%  |  Ámbar: 70–89%  |  Rojo: < 70%
 */
function getStatus(pct) {
  if (pct >= 90) return 'green';
  if (pct >= 70) return 'amber';
  return 'red';
}

/**
 * Devuelve cuántos días han pasado desde el inicio del mes
 * y cuántos días tiene el mes en total.
 * Se usa para proyectar el cierre del mes.
 */
function infoMes(inicioStr, finStr) {
  // Las fechas vienen en formato "DD/MM/YYYY" desde Google Sheets
  const parse = str => {
    const [d, m, y] = str.split('/').map(Number);
    return new Date(y, m - 1, d);
  };
  const hoy  = new Date();
  const ini  = parse(inicioStr);
  const fin  = parse(finStr);

  const totalDias      = Math.round((fin - ini) / 86400000) + 1;
  const diasTranscurr  = Math.min(Math.round((hoy - ini) / 86400000) + 1, totalDias);

  return { totalDias, diasTranscurr };
}

/**
 * Proyecta el valor al cierre del mes basándose en el ritmo actual.
 * proyectado = real / diasTranscurridos * totalDias
 */
function proyectar(real, diasTranscurr, totalDias) {
  if (diasTranscurr === 0) return 0;
  return Math.round((real / diasTranscurr) * totalDias);
}

/* ── Reloj en tiempo real ─────────────────────────────────── */

function actualizarReloj() {
  const ahora = new Date();

  // Fecha: lunes 29 de marzo de 2026
  const fecha = ahora.toLocaleDateString('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // Hora: HH:MM:SS
  const hora = ahora.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  // Capitalizar primera letra de la fecha
  document.getElementById('js-fecha').textContent =
    fecha.charAt(0).toUpperCase() + fecha.slice(1);
  document.getElementById('js-hora').textContent = hora;
}

// Arrancamos el reloj inmediatamente y lo actualizamos cada segundo
actualizarReloj();
setInterval(actualizarReloj, 1000);

/* ── KPI: actualizar DOM ──────────────────────────────────── */

/**
 * Recibe los datos parseados de GAS y actualiza todas las
 * tarjetas del dashboard.
 *
 * @param {Object} datos  - { current, metas } devuelto por GAS
 */
function renderKPIs(datos) {
  const c = datos.current;   // fila más reciente de tblMain
  const m = datos.metas;     // fila de metas del mes actual

  /* ── Info de periodo ── */
  document.getElementById('js-periodo').textContent      = c.mes       || '—';
  document.getElementById('js-ultimo-dato').textContent  = c.fecha_registro || '—';

  const { totalDias, diasTranscurr } = infoMes(m.inicio_mes, m.fin_mes);
  document.getElementById('js-dias').textContent =
    `${diasTranscurr} de ${totalDias}`;

  /* ── Helper para renderizar una card ── */
  function renderCard({ cardId, barId, pctId, proyId, realId, metaId, real, meta }) {
    const pct     = calcPct(real, meta);
    const estado  = getStatus(pct);
    const proy    = proyectar(real, diasTranscurr, totalDias);

    // Montos
    document.getElementById(realId).textContent = formatCOP(real);
    document.getElementById(metaId).textContent = formatCOP(meta);

    // Porcentaje
    document.getElementById(pctId).textContent = pct.toFixed(1) + '%';

    // Proyectado
    const diffProy = proy - meta;
    const signo    = diffProy >= 0 ? '+' : '';
    document.getElementById(proyId).textContent =
      `Proyectado: ${formatCOP(proy)} (${signo}${formatCOP(diffProy)} vs meta)`;

    // Barra de progreso (cap en 100% visualmente)
    const barEl = document.getElementById(barId);
    barEl.style.width = Math.min(pct, 100) + '%';
    barEl.className   = `progress-bar bar--${estado}`;

    // Semáforo en la card
    const cardEl = document.getElementById(cardId);
    cardEl.className = `kpi-card status--${estado}`;

    // El color del % se controla por CSS usando la clase de la card
  }

  renderCard({
    cardId: 'card-calibraciones',
    barId:  'js-cal-bar',
    pctId:  'js-cal-pct',
    proyId: 'js-cal-proyectado',
    realId: 'js-cal-real',
    metaId: 'js-cal-meta',
    real:   Number(c.calibraciones),
    meta:   Number(m.calibraciones_meta),
  });

  renderCard({
    cardId: 'card-mantenimientos',
    barId:  'js-mant-bar',
    pctId:  'js-mant-pct',
    proyId: 'js-mant-proyectado',
    realId: 'js-mant-real',
    metaId: 'js-mant-meta',
    real:   Number(c.mantenimientos),
    meta:   Number(m.mantenimientos_meta),
  });

  renderCard({
    cardId: 'card-acumulado',
    barId:  'js-acu-bar',
    pctId:  'js-acu-pct',
    proyId: 'js-acu-proyectado',
    realId: 'js-acu-real',
    metaId: 'js-acu-meta',
    real:   Number(c.acumulado),
    meta:   Number(m.codigos_meta),
  });

  /* ── Estado de datos ── */
  document.getElementById('js-status-text').textContent = '✓ Datos actualizados desde Google Sheets';
  const ahora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('js-last-refresh').textContent = `Último refresh: ${ahora}`;
}

/* ── KPI: fetch desde Google Apps Script ──────────────────── */

async function fetchKPIs() {
  if (!GAS_URL) {
    document.getElementById('js-status-text').textContent =
      '⚠ GAS_URL no configurada — revisa config/.env y el servidor proxy';
    return;
  }

  document.getElementById('js-status-text').textContent = 'Actualizando datos...';

  try {
    // fetch() usa CORS. El Web App de GAS debe estar publicado como
    // "Cualquier persona, incluso anónima" para que esto funcione.
    const resp = await fetch(GAS_URL);

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
    }

    const datos = await resp.json();
    renderKPIs(datos);

  } catch (err) {
    console.error('[KPI] Error al cargar datos:', err);
    document.getElementById('js-status-text').textContent =
      `✗ Error al cargar datos: ${err.message}`;
  }
}

// Primera carga al abrir el navegador, luego cada 5 minutos
fetchKPIs();
setInterval(fetchKPIs, REFRESH_INTERVAL_KPI);

/* ── Spotify: polling del estado ──────────────────────────── */

let spotifyPlaying = false;   // estado local para alternar el ícono

async function fetchSpotify() {
  try {
    const resp = await fetch(`${PROXY_URL}/now-playing`);

    // Si el proxy no responde o devuelve 204 (no hay nada sonando)
    if (!resp.ok || resp.status === 204) {
      ocultarSpotify();
      return;
    }

    const data = await resp.json();

    if (!data || !data.item) {
      ocultarSpotify();
      return;
    }

    mostrarSpotify(data);

  } catch (err) {
    // El proxy no está corriendo — ocultamos el widget silenciosamente
    ocultarSpotify();
  }
}

function mostrarSpotify(data) {
  const widget   = document.getElementById('js-spotify-widget');
  const track    = data.item;
  const progress = data.progress_ms;
  const duration = track.duration_ms;

  document.getElementById('js-sp-song').textContent   = track.name;
  document.getElementById('js-sp-artist').textContent =
    track.artists.map(a => a.name).join(', ');

  const coverUrl = track.album?.images?.[0]?.url || '';
  document.getElementById('js-sp-cover').src = coverUrl;

  // Barra de progreso de la canción
  const pct = duration > 0 ? (progress / duration) * 100 : 0;
  document.getElementById('js-sp-progress').style.width = pct + '%';

  // Ícono play/pause
  spotifyPlaying = data.is_playing;
  document.getElementById('js-sp-playpause').innerHTML =
    spotifyPlaying ? '&#9646;&#9646;' : '&#9654;';

  // Mostrar widget
  widget.classList.add('visible');
}

function ocultarSpotify() {
  document.getElementById('js-spotify-widget').classList.remove('visible');
}

// Arranca polling de Spotify
fetchSpotify();
setInterval(fetchSpotify, REFRESH_INTERVAL_SPOTIFY);

/* ── Spotify: controles ───────────────────────────────────── */

/**
 * Envía un comando al proxy de Spotify.
 * El proxy habla con la Spotify Web API usando el token guardado.
 *
 * @param {'toggle'|'next'|'previous'} accion
 */
async function spotifyControl(accion) {
  try {
    const resp = await fetch(`${PROXY_URL}/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: accion }),
    });

    if (!resp.ok) {
      console.warn('[Spotify] Error en control:', resp.status);
      return;
    }

    // Actualizamos el estado inmediatamente sin esperar el siguiente poll
    setTimeout(fetchSpotify, 500);

  } catch (err) {
    console.error('[Spotify] No se pudo enviar comando:', err);
  }
}

// Exponemos spotifyControl globalmente para que los onclick del HTML funcionen
window.spotifyControl = spotifyControl;
