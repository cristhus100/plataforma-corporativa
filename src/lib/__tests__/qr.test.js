import { describe, it, expect } from 'vitest'
import { urlQrCabina, esOrigenLocal } from '@/lib/utils/qr'

describe('urlQrCabina()', () => {
  it('arma la URL del QR único (checklist) con el dominio dado', () => {
    expect(urlQrCabina(6, 'https://plataforma-corporativa.vercel.app'))
      .toBe('https://plataforma-corporativa.vercel.app/mantenimiento/checklist/6')
  })

  it('tolera barra final en el dominio', () => {
    expect(urlQrCabina('6', 'https://ejemplo.com/')).toBe('https://ejemplo.com/mantenimiento/checklist/6')
  })

  it('devuelve vacío si falta el dominio o el id', () => {
    expect(urlQrCabina(6, '')).toBe('')
    expect(urlQrCabina(null, 'https://ejemplo.com')).toBe('')
  })
})

describe('esOrigenLocal()', () => {
  it('detecta localhost', () => {
    expect(esOrigenLocal('http://localhost:3000')).toBe(true)
    expect(esOrigenLocal('http://127.0.0.1:3000')).toBe(true)
  })

  it('no marca dominios públicos', () => {
    expect(esOrigenLocal('https://plataforma-corporativa.vercel.app')).toBe(false)
    expect(esOrigenLocal('')).toBe(false)
  })
})
