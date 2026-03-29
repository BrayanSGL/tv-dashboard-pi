/**
 * Google Apps Script — Web App endpoint para tv-dashboard-pi
 * Hanna Instruments · Servicio Técnico
 *
 * INSTRUCCIONES DE DESPLIEGUE:
 * 1. Abre tu Google Sheet → Extensiones → Apps Script
 * 2. Pega este código en el editor
 * 3. Guardar → Implementar → Nueva implementación
 * 4. Tipo: "Aplicación web"
 *    Ejecutar como: "Yo"
 *    Quién tiene acceso: "Cualquier persona"  ← importante para que fetch() funcione
 * 5. Copia la URL del Web App → ponla en config/.env como GAS_URL
 *
 * ESTRUCTURA ESPERADA DE LAS HOJAS:
 *
 * tblMain (una fila por carga de datos, la más reciente por mes es la que se usa):
 *   Col A: Fecha_registro  (DD/MM/YYYY)
 *   Col B: Mes             (eje: "ene-2026")
 *   Col C: Acumulado       (número)
 *   Col D: calibraciones   (número)
 *   Col E: mantenimientos  (número)
 *
 * tblMetas (una fila por mes):
 *   Col A: Periodo             (DD/MM/YYYY — fecha inicio del mes)
 *   Col B: Mantenimientos_Meta (número)
 *   Col C: Calibraciones_Meta  (número)
 *   Col D: Codigos_Meta        (número)
 *   Col E: Inicio_Mes          (DD/MM/YYYY)
 *   Col F: Fin_Mes             (DD/MM/YYYY)
 */

function doGet(e) {
  try {
    const ss        = SpreadsheetApp.getActiveSpreadsheet();
    const shMain    = ss.getSheetByName('tblMain');
    const shMetas   = ss.getSheetByName('tblMetas');

    if (!shMain || !shMetas) {
      return errorResponse('No se encontraron las hojas tblMain o tblMetas');
    }

    /* ── tblMain: obtener la fila más reciente del mes actual ── */
    const dataMain  = shMain.getDataRange().getValues();
    // dataMain[0] son los encabezados — empezamos desde [1]

    // Determinamos el mes actual en formato "mmm-yyyy" (eje: "ene-2026")
    // pero como la hoja puede tener datos de meses anteriores,
    // simplemente tomamos la última fila con datos (la más reciente).
    const lastRow   = dataMain[dataMain.length - 1];

    const current = {
      fecha_registro: formatFecha(lastRow[0]),
      mes:            lastRow[1],
      acumulado:      Number(lastRow[2]),
      calibraciones:  Number(lastRow[3]),
      mantenimientos: Number(lastRow[4]),
    };

    /* ── tblMetas: buscar la meta que corresponde al mes actual ── */
    const dataMetas = shMetas.getDataRange().getValues();

    // El mes en tblMain viene como "ene-2026".
    // En tblMetas, Periodo viene como fecha Date o "DD/MM/YYYY".
    // Comparamos por el texto del mes para que sea flexible.
    const mesActual = current.mes; // "ene-2026"

    let metaRow = null;
    for (let i = 1; i < dataMetas.length; i++) {
      const fila = dataMetas[i];
      // Convertimos la fecha de Periodo al mismo formato "mmm-yyyy"
      const periodoStr = formatMes(fila[0]);
      if (periodoStr === mesActual) {
        metaRow = fila;
        break;
      }
    }

    // Si no encontramos la meta del mes exacto, usamos la última fila de metas
    if (!metaRow) {
      metaRow = dataMetas[dataMetas.length - 1];
    }

    const metas = {
      periodo:             formatFecha(metaRow[0]),
      mantenimientos_meta: Number(metaRow[1]),
      calibraciones_meta:  Number(metaRow[2]),
      codigos_meta:        Number(metaRow[3]),
      inicio_mes:          formatFecha(metaRow[4]),
      fin_mes:             formatFecha(metaRow[5]),
    };

    /* ── Respuesta ── */
    const payload = JSON.stringify({ current, metas });

    return ContentService
      .createTextOutput(payload)
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return errorResponse(err.message);
  }
}

/* ── Helpers ──────────────────────────────────────────────── */

/**
 * Convierte un valor de fecha de Sheets a string "DD/MM/YYYY".
 * Google Sheets a veces devuelve fechas como objetos Date, a veces como string.
 */
function formatFecha(valor) {
  if (!valor) return '';
  if (valor instanceof Date) {
    const d = valor.getDate().toString().padStart(2, '0');
    const m = (valor.getMonth() + 1).toString().padStart(2, '0');
    const y = valor.getFullYear();
    return `${d}/${m}/${y}`;
  }
  return String(valor);
}

/**
 * Convierte una fecha al formato "mmm-yyyy" en español.
 * Ej: Date(2026, 0, 1) → "ene-2026"
 */
function formatMes(valor) {
  if (!valor) return '';
  const fecha = valor instanceof Date ? valor : new Date(valor);
  const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  return `${meses[fecha.getMonth()]}-${fecha.getFullYear()}`;
}

/**
 * Devuelve una respuesta de error en JSON.
 */
function errorResponse(msg) {
  return ContentService
    .createTextOutput(JSON.stringify({ error: msg }))
    .setMimeType(ContentService.MimeType.JSON);
}
