'use client'

import { hoyColombia } from '@/lib/utils/fecha'

/**
 * Exportación de tablas a Excel (.xlsx, generador propio en xlsx-simple.js)
 * y CSV (sin librerías). Reemplaza a `xlsx` (SheetJS 0.18), que tenía
 * vulnerabilidades sin parche.
 */

/**
 * Evita la "inyección de fórmulas": un texto que empieza con = + - @ (o
 * tabulador / retorno) se interpreta como fórmula al abrir el archivo en
 * Excel. Se antepone una comilla simple. Los números se dejan tal cual.
 */
export function celdaSegura(valor) {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'number' || typeof valor === 'boolean' || valor instanceof Date) return valor
  const texto = String(valor)
  return /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto
}

/** Convierte los datos en filas (arreglos) según la definición de columnas. */
export function construirFilas(data, columns) {
  return data.map((item) =>
    columns.map((col) => {
      let value = item[col.key]
      if (col.formatter) value = col.formatter(value, item)
      return celdaSegura(value)
    })
  )
}

/** Escapa una celda para CSV (comillas, comas, saltos de línea). */
function celdaCSV(valor) {
  const texto = valor instanceof Date ? valor.toISOString() : String(valor ?? '')
  return /[",\r\n;]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

/** Genera el texto CSV (encabezados + filas). */
export function generarCSV(data, columns) {
  const lineas = [columns.map((c) => celdaCSV(c.label))]
  construirFilas(data, columns).forEach((fila) => lineas.push(fila.map(celdaCSV)))
  return lineas.map((l) => l.join(',')).join('\r\n')
}

function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = nombre
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const fechaArchivo = () => hoyColombia()

/**
 * Exporta un arreglo de datos a Excel (.xlsx)
 * @param {Array<Object>} data - Arreglo de objetos a exportar
 * @param {Array<{key: string, label: string, formatter?: Function}>} columns - Definición de columnas
 * @param {string} filename - Nombre del archivo (sin extensión)
 * @param {string} title - Nombre opcional de la hoja
 */
export async function exportarExcel(data, columns, filename = 'reporte', title) {
  if (!data || data.length === 0) return

  const { generarXlsx } = await import('./xlsx-simple')
  const contenido = generarXlsx({
    nombreHoja: title || 'Datos',
    encabezados: columns.map((col) => col.label),
    filas: construirFilas(data, columns),
    anchos: columns.map((col) => Math.max(col.label.length * 2, 12)),
  })

  const blob = new Blob([contenido], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  descargar(blob, `${filename}_${fechaArchivo()}.xlsx`)
}

/**
 * Exporta un arreglo de datos a CSV (UTF-8 con BOM para que Excel lea tildes)
 * @param {Array<Object>} data - Arreglo de objetos a exportar
 * @param {Array<{key: string, label: string, formatter?: Function}>} columns - Definición de columnas
 * @param {string} filename - Nombre del archivo (sin extensión)
 */
export async function exportarCSV(data, columns, filename = 'reporte') {
  if (!data || data.length === 0) return
  const csv = generarCSV(data, columns)
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
  descargar(blob, `${filename}_${fechaArchivo()}.csv`)
}

/**
 * Hook-friendly: exporta datos actualmente visibles (ya paginados/filtrados)
 * @param {Array} data - Datos visibles actualmente
 * @param {Array} columns - Definición de columnas
 * @param {string} filename
 */
export function useExportExcel(data, columns, filename) {
  return async () => {
    if (!data || data.length === 0) return
    await exportarExcel(data, columns, filename)
  }
}
