import { describe, it, expect, beforeEach } from 'vitest'
import {
  limiteExcedido,
  reiniciarLimite,
  _resetAll,
} from '@/lib/seguridad/rate-limit'

// ─── Rate limiter ────────────────────────────────────────────────

describe('rate-limit', () => {
  beforeEach(() => _resetAll())

  it('permite hasta `max` intentos y luego bloquea', () => {
    for (let i = 0; i < 10; i++) {
      expect(limiteExcedido('login:1.2.3.4', 10, 60_000)).toBe(false)
    }
    expect(limiteExcedido('login:1.2.3.4', 10, 60_000)).toBe(true)
  })

  it('cada clave tiene su propio contador', () => {
    for (let i = 0; i < 10; i++) limiteExcedido('login:1.1.1.1', 10, 60_000)
    expect(limiteExcedido('login:1.1.1.1', 10, 60_000)).toBe(true)
    expect(limiteExcedido('login:2.2.2.2', 10, 60_000)).toBe(false)
  })

  it('reiniciarLimite rehabilita la clave', () => {
    for (let i = 0; i < 10; i++) limiteExcedido('login:1.2.3.4', 10, 60_000)
    expect(limiteExcedido('login:1.2.3.4', 10, 60_000)).toBe(true)
    reiniciarLimite('login:1.2.3.4')
    expect(limiteExcedido('login:1.2.3.4', 10, 60_000)).toBe(false)
  })

  it('la ventana expira y vuelve a permitir', async () => {
    for (let i = 0; i < 10; i++) limiteExcedido('login:1.2.3.4', 10, 5)
    expect(limiteExcedido('login:1.2.3.4', 10, 5)).toBe(true)
    // Esperar a que la ventana de 5ms expire
    await new Promise((r) => setTimeout(r, 10))
    expect(limiteExcedido('login:1.2.3.4', 10, 5)).toBe(false)
  })
})

// ─── Cabeceras de seguridad ──────────────────────────────────────

describe('next.config — cabeceras de seguridad', () => {
  it('define Content-Security-Policy y las cabeceras base', async () => {
    const config = (await import('../../../next.config.mjs')).default
    const headers = await config.headers()
    const global = headers.find((h) => h.source === '/(.*)')
    expect(global).toBeDefined()

    const mapa = Object.fromEntries(global.headers.map((h) => [h.key, h.value]))

    expect(mapa['Content-Security-Policy']).toBeDefined()
    expect(mapa['Content-Security-Policy']).toContain("default-src 'self'")
    expect(mapa['Content-Security-Policy']).toContain("frame-ancestors 'none'")
    expect(mapa['X-Frame-Options']).toBe('DENY')
    expect(mapa['X-Content-Type-Options']).toBe('nosniff')
    expect(mapa['Strict-Transport-Security']).toContain('max-age=')
  })
})