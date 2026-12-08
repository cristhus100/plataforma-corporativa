/**
 * Generador mínimo de archivos .xlsx (Office Open XML) sin dependencias
 * pesadas: arma el XML de una hoja y lo comprime con fflate.
 *
 * Soporta: una hoja, encabezado en negrita, ancho de columnas, textos,
 * números y booleanos. Es todo lo que necesita la exportación de tablas.
 * Reemplaza a `xlsx` (SheetJS 0.18, vulnerable y sin parche).
 */

import { zipSync, strToU8 } from 'fflate'

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

// Caracteres de control que no son válidos en XML 1.0
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g

export function escaparXml(valor) {
  return String(valor)
    .replace(CONTROL, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Índice de columna (0 → A, 25 → Z, 26 → AA). */
export function letraColumna(indice) {
  let n = indice + 1
  let letras = ''
  while (n > 0) {
    const resto = (n - 1) % 26
    letras = String.fromCharCode(65 + resto) + letras
    n = Math.floor((n - 1) / 26)
  }
  return letras
}

function celdaXml(valor, ref, estilo) {
  const s = estilo ? ` s="${estilo}"` : ''
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return `<c r="${ref}"${s}><v>${valor}</v></c>`
  }
  if (typeof valor === 'boolean') {
    return `<c r="${ref}"${s} t="b"><v>${valor ? 1 : 0}</v></c>`
  }
  const texto = valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor ?? '')
  if (texto === '') return ''
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escaparXml(texto)}</t></is></c>`
}

/**
 * Genera el contenido binario de un .xlsx.
 * @param {{ nombreHoja?: string, encabezados: string[], filas: any[][], anchos?: number[] }} opciones
 * @returns {Uint8Array}
 */
export function generarXlsx({ nombreHoja = 'Datos', encabezados, filas, anchos = [] }) {
  // Excel: máximo 31 caracteres y sin : \ / ? * [ ]
  const hoja = String(nombreHoja).replace(/[:\\/?*[\]]/g, ' ').slice(0, 31).trim() || 'Datos'

  const todas = [encabezados, ...filas]
  const filasXml = todas.map((fila, i) => {
    const r = i + 1
    const celdas = fila.map((valor, j) => celdaXml(valor, `${letraColumna(j)}${r}`, i === 0 ? 1 : 0)).join('')
    return `<row r="${r}">${celdas}</row>`
  }).join('')

  const colsXml = encabezados.length
    ? `<cols>${encabezados.map((_, j) => {
      const ancho = anchos[j] || 12
      return `<col min="${j + 1}" max="${j + 1}" width="${ancho}" customWidth="1"/>`
    }).join('')}</cols>`
    : ''

  const archivos = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS}" xmlns:r="${NS_REL}"><sheets><sheet name="${escaparXml(hoja)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS}">${colsXml}<sheetData>${filasXml}</sheetData></worksheet>`,
  }

  const entradas = {}
  for (const [ruta, contenido] of Object.entries(archivos)) entradas[ruta] = strToU8(contenido)
  return zipSync(entradas, { level: 6 })
}
