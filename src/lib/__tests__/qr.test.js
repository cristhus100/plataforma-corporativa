import { describe, it, expect } from 'vitest'
import { urlQrCabina, urlQrMantenimiento, esOrigenLocal, dominioQr } from '@/lib/utils/qr'

const sinEnv = { sitio: '', vercelProd: '' }

describe('urlQrCabina()', () => {
  it('arma la URL del QR único (checklist) con el dominio dado', () => {
    expect(urlQrCabina(6, 'https://plataforma-corporativa.vercel.app', sinEnv))
      .toBe('https://plataforma-corporativa.vercel.app/mantenimiento/checklist/6')
  })

  it('tolera barra final en el dominio', () => {
    expect(urlQrCabina('6', 'https://ejemplo.com/', sinEnv)).toBe('https://ejemplo.com/mantenimiento/checklist/6')
  })

  it('devuelve vacío si falta el dominio o el id', () => {
    expect(urlQrCabina(6, '', sinEnv)).toBe('')
    expect(urlQrCabina(null, 'https://ejemplo.com', sinEnv)).toBe('')
  })
})

describe('urlQrMantenimiento()', () => {
  it('apunta a la pantalla de cambio de aceite y filtros (distinta al checklist)', () => {
    expect(urlQrMantenimiento(6, 'https://plataforma-corporativa-3fgs.vercel.app', sinEnv))
      .toBe('https://plataforma-corporativa-3fgs.vercel.app/mantenimiento/cambio-aceite/6')
    expect(urlQrMantenimiento(6, 'https://x.app', sinEnv)).not.toBe(urlQrCabina(6, 'https://x.app', sinEnv))
  })
})

describe('dominioQr()', () => {
  const preview = 'https://plataforma-corporativa-jn1glnumh-cristh.vercel.app'

  it('desde una URL de despliegue usa el dominio de producción de Vercel', () => {
    expect(dominioQr(preview, { sitio: '', vercelProd: 'plataforma-corporativa.vercel.app' }))
      .toBe('https://plataforma-corporativa.vercel.app')
  })

  it('NEXT_PUBLIC_SITE_URL tiene prioridad si no es localhost', () => {
    expect(dominioQr(preview, { sitio: 'https://app.serviequipos.co/', vercelProd: 'x.vercel.app' }))
      .toBe('https://app.serviequipos.co')
  })

  it('ignora NEXT_PUBLIC_SITE_URL de localhost', () => {
    expect(dominioQr(preview, { sitio: 'http://localhost:3000', vercelProd: 'plataforma-corporativa.vercel.app' }))
      .toBe('https://plataforma-corporativa.vercel.app')
  })

  it('en local sin variables de Vercel usa el origen (y se puede avisar)', () => {
    expect(dominioQr('http://localhost:3000', { sitio: 'http://localhost:3000', vercelProd: '' }))
      .toBe('http://localhost:3000')
  })
})

describe('esOrigenLocal()', () => {
  it('detecta localhost', () => {
    expect(esOrigenLocal('http://localhost:3000')).toBe(true)
    expect(esOrigenLocal('http://127.0.0.1:3000/mantenimiento/checklist/6')).toBe(true)
  })

  it('no marca dominios públicos', () => {
    expect(esOrigenLocal('https://plataforma-corporativa.vercel.app')).toBe(false)
    expect(esOrigenLocal('')).toBe(false)
  })
})
