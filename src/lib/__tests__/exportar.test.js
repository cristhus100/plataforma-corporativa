import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { generarXlsx, letraColumna, escaparXml } from '@/lib/utils/xlsx-simple'
import { celdaSegura, construirFilas, generarCSV, exportarExcel, exportarCSV, useExportExcel } from '@/lib/utils/exportar'

// ── Pruebas originales (comportamiento con datos vacíos) ──────────
describe('exportarExcel', () => {
  it('retorna undefined si data está vacío', async () => {
    expect(await exportarExcel([], [{ key: 'a', label: 'A' }], 'test')).toBeUndefined()
  })

  it('retorna undefined si data es null', async () => {
    expect(await exportarExcel(null, [{ key: 'a', label: 'A' }], 'test')).toBeUndefined()
  })
})

describe('exportarCSV', () => {
  it('retorna undefined si data está vacío', async () => {
    expect(await exportarCSV([], [{ key: 'a', label: 'A' }], 'test')).toBeUndefined()
  })
})

describe('useExportExcel', () => {
  it('retorna una función', () => {
    const fn = useExportExcel([{ a: 1 }], [{ key: 'a', label: 'A' }], 'test')
    expect(typeof fn).toBe('function')
  })
})

// ── Pruebas nuevas (exceljs, CSV propio, inyección de fórmulas) ───

const columnas = [
  { key: 'nombre', label: 'Nombre' },
  { key: 'valor', label: 'Valor', formatter: (v) => v * 2 },
]

describe('celdaSegura()', () => {
  it('neutraliza textos que Excel ejecutaría como fórmula', () => {
    expect(celdaSegura('=HYPERLINK("http://x")')).toBe(`'=HYPERLINK("http://x")`)
    expect(celdaSegura('+57 300')).toBe(`'+57 300`)
    expect(celdaSegura('-1+1')).toBe(`'-1+1`)
    expect(celdaSegura('@SUM(A1)')).toBe(`'@SUM(A1)`)
  })

  it('deja intactos números, textos normales y vacíos', () => {
    expect(celdaSegura(-5)).toBe(-5)
    expect(celdaSegura('Excavadora 320')).toBe('Excavadora 320')
    expect(celdaSegura(null)).toBe('')
    expect(celdaSegura(undefined)).toBe('')
  })
})

describe('construirFilas()', () => {
  it('aplica columnas y formatters en orden', () => {
    expect(construirFilas([{ nombre: 'A', valor: 2 }], columnas)).toEqual([['A', 4]])
  })
})

describe('generarCSV()', () => {
  it('genera encabezados, escapa comas/comillas y usa CRLF', () => {
    const csv = generarCSV([{ nombre: 'Pérez, "Juan"', valor: 1 }], columnas)
    expect(csv).toBe('Nombre,Valor\r\n"Pérez, ""Juan""",2')
  })
})

describe('generarXlsx() (reemplazo de xlsx)', () => {
  const abrir = (bytes) => {
    const archivos = unzipSync(bytes)
    return Object.fromEntries(Object.entries(archivos).map(([k, v]) => [k, strFromU8(v)]))
  }

  it('genera un paquete .xlsx con todas las partes obligatorias', () => {
    const partes = abrir(generarXlsx({ encabezados: ['A'], filas: [[1]] }))
    expect(Object.keys(partes).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels',
      'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml',
    ])
  })

  it('escribe encabezado en negrita, textos, números y escapa XML', () => {
    const filas = construirFilas([{ nombre: 'Pérez & <Hijos>', valor: 3 }, { nombre: '=malo', valor: 1 }], columnas)
    const hoja = abrir(generarXlsx({ nombreHoja: 'Reporte', encabezados: ['Nombre', 'Valor'], filas }))['xl/worksheets/sheet1.xml']
    expect(hoja).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Nombre</t></is></c>')
    expect(hoja).toContain('Pérez &amp; &lt;Hijos&gt;')
    expect(hoja).toContain('<c r="B2"><v>6</v></c>')
    expect(hoja).toContain("&apos;=malo")
  })

  it('limpia el nombre de la hoja (máx. 31, sin caracteres prohibidos)', () => {
    const libro = abrir(generarXlsx({ nombreHoja: 'Nómina: enero/febrero [2026] con nombre largo', encabezados: ['A'], filas: [] }))['xl/workbook.xml']
    const nombre = libro.match(/sheet name="([^"]+)"/)[1]
    expect(nombre.length).toBeLessThanOrEqual(31)
    expect(nombre).not.toMatch(/[:\\/?*[\]]/)
  })

  it('letraColumna() convierte índices a letras de Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(letraColumna)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA'])
  })

  it('escaparXml() quita caracteres de control inválidos', () => {
    expect(escaparXml('a\u0001b"c\'')).toBe('ab&quot;c&apos;')
  })
})
