import { describe, it, expect } from 'vitest'
import { rutaSegura } from '@/lib/utils/ruta-segura'

describe('rutaSegura() (anti open-redirect)', () => {
  it('acepta rutas relativas del sitio', () => {
    expect(rutaSegura('/maquinaria')).toBe('/maquinaria')
    expect(rutaSegura('/auth/callback', '/x')).toBe('/auth/callback')
    expect(rutaSegura('/nomina?mes=3#a')).toBe('/nomina?mes=3#a')
  })

  it('rechaza dominios externos y esquemas', () => {
    for (const malo of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', 'evil.com', 'data:text/html,x']) {
      expect(rutaSegura(malo, '/')).toBe('/')
    }
  })

  it('rechaza valores vacíos, no texto, muy largos o con caracteres de control', () => {
    expect(rutaSegura(null, '/d')).toBe('/d')
    expect(rutaSegura(undefined)).toBe('/')
    expect(rutaSegura('', '/d')).toBe('/d')
    expect(rutaSegura(42, '/d')).toBe('/d')
    expect(rutaSegura('/' + 'a'.repeat(600), '/d')).toBe('/d')
    expect(rutaSegura('/\t/evil.com', '/d')).toBe('/d')
    expect(rutaSegura('/a\nb', '/d')).toBe('/d')
  })
})
