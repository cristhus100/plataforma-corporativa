import { describe, it, expect } from 'vitest'
import { extensionSegura, rutaArchivoUnica } from '@/lib/utils/archivos'

describe('extensionSegura()', () => {
  it('devuelve la extensión en minúsculas', () => {
    expect(extensionSegura('Factura.PDF')).toBe('pdf')
    expect(extensionSegura('foto.final.jpeg')).toBe('jpeg')
  })

  it('usa "bin" si no hay extensión válida', () => {
    expect(extensionSegura('sin_extension')).toBe('bin')
    expect(extensionSegura('malo.ph<p')).toBe('bin')
    expect(extensionSegura('x.../../etc')).toBe('bin')
    expect(extensionSegura(null)).toBe('bin')
  })
})

describe('rutaArchivoUnica()', () => {
  it('arma carpeta/marca-azar.ext', () => {
    expect(rutaArchivoUnica('maquinaria/6', 'soat.pdf')).toMatch(/^maquinaria\/6\/\d+-[a-z0-9]{1,6}\.pdf$/)
  })

  it('limpia barras sobrantes de la carpeta', () => {
    expect(rutaArchivoUnica('/12/', 'a.png')).toMatch(/^12\/\d+-[a-z0-9]{1,6}\.png$/)
  })

  it('dos llamadas seguidas no repiten nombre', () => {
    expect(rutaArchivoUnica('x', 'a.pdf')).not.toBe(rutaArchivoUnica('x', 'a.pdf'))
  })
})
