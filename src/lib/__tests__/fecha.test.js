import { describe, it, expect } from 'vitest'
import { hoyColombia, diasEntre, validarFechaTurno, sumarDias } from '@/lib/utils/fecha'

describe('hoyColombia()', () => {
  it('a las 8 p. m. de Colombia sigue siendo el mismo día (en UTC ya es mañana)', () => {
    // 2026-12-07 20:00 en Bogotá = 2026-12-08 01:00 UTC
    expect(hoyColombia(new Date('2026-12-08T01:00:00Z'))).toBe('2026-12-07')
  })

  it('a las 7 a. m. de Colombia es el día correcto', () => {
    expect(hoyColombia(new Date('2026-12-07T12:00:00Z'))).toBe('2026-12-07')
  })
})

describe('diasEntre()', () => {
  it('cuenta días entre fechas', () => {
    expect(diasEntre('2026-12-01', '2026-12-07')).toBe(6)
    expect(diasEntre('2026-12-07', '2026-12-07')).toBe(0)
    expect(diasEntre('2026-12-08', '2026-12-07')).toBe(-1)
  })
})

describe('validarFechaTurno()', () => {
  const ahora = new Date('2026-12-08T01:00:00Z') // 7 dic, 8 p. m. en Colombia

  it('acepta hoy y días recientes', () => {
    expect(validarFechaTurno('2026-12-07', 7, ahora)).toBeNull()
    expect(validarFechaTurno('2026-11-30', 7, ahora)).toBeNull()
  })

  it('rechaza fechas futuras (incluido el "mañana" de UTC)', () => {
    expect(validarFechaTurno('2026-12-08', 7, ahora)).toMatch(/futura/)
  })

  it('rechaza fechas muy antiguas', () => {
    expect(validarFechaTurno('2026-11-29', 7, ahora)).toMatch(/7 días/)
  })

  it('rechaza formatos inválidos', () => {
    expect(validarFechaTurno('07/12/2026', 7, ahora)).toBe('Fecha inválida')
    expect(validarFechaTurno(undefined, 7, ahora)).toBe('Fecha inválida')
    expect(validarFechaTurno('2026-13-45', 7, ahora)).toBe('Fecha inválida')
  })
})

describe('sumarDias()', () => {
  it('suma días cruzando fin de mes y de año', () => {
    expect(sumarDias('2026-12-28', 7)).toBe('2027-01-04')
    expect(sumarDias('2028-02-27', 2)).toBe('2028-02-29')
  })

  it('resta con valores negativos', () => {
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28')
  })
})