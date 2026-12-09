import { describe, it, expect } from 'vitest'
import { formatDate, getSemanaActual, getDiasSemana, navegarSemana } from '@/lib/utils/turnos'

// Antes formatDate usaba toISOString() (UTC): de noche en Colombia daba el día
// siguiente y corría la semana de turnos. Estas pruebas usan fechas locales,
// así que valen en cualquier zona horaria.
describe('formatDate (fecha local, no UTC)', () => {
  it('a las 11:30 p. m. sigue siendo el mismo día', () => {
    expect(formatDate(new Date(2026, 11, 8, 23, 30))).toBe('2026-12-08')
  })
  it('un texto AAAA-MM-DD se devuelve tal cual', () => {
    expect(formatDate('2026-03-01')).toBe('2026-03-01')
    expect(formatDate('2026-03-01T00:00:00Z')).toBe('2026-03-01')
  })
})

describe('semana de turnos', () => {
  it('de noche un martes la semana sigue siendo lunes a domingo', () => {
    // martes 8 de diciembre de 2026, 9 p. m.
    expect(getSemanaActual(new Date(2026, 11, 8, 21, 0))).toEqual({ inicio: '2026-12-07', fin: '2026-12-13' })
  })
  it('un domingo pertenece a la semana que empezó el lunes anterior', () => {
    expect(getSemanaActual(new Date(2026, 11, 13, 22, 0))).toEqual({ inicio: '2026-12-07', fin: '2026-12-13' })
  })
  it('getDiasSemana devuelve 7 días consecutivos', () => {
    expect(getDiasSemana('2026-12-07').map((d) => d.dateStr)).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
    ])
  })
  it('navegarSemana salta al lunes de la semana siguiente o anterior', () => {
    expect(navegarSemana('2026-12-07', 1)).toBe('2026-12-14')
    expect(navegarSemana('2026-12-07', -1)).toBe('2026-11-30')
  })
})
