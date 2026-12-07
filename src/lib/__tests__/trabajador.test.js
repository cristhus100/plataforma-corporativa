import { describe, it, expect, vi } from 'vitest'
import { extraerSalario, guardarSalario } from '@/lib/utils/trabajador'

describe('extraerSalario()', () => {
  it('lee la relación como objeto', () => {
    expect(extraerSalario({ salario: '1500000.00' })).toBe(1500000)
  })

  it('lee la relación como arreglo', () => {
    expect(extraerSalario([{ salario: 2000000 }])).toBe(2000000)
  })

  it('devuelve null sin datos (sin salario o usuario no admin)', () => {
    expect(extraerSalario(null)).toBeNull()
    expect(extraerSalario(undefined)).toBeNull()
    expect(extraerSalario([])).toBeNull()
    expect(extraerSalario({ salario: null })).toBeNull()
  })
})

function crearSupabaseFalso(error = null) {
  const upsert = vi.fn().mockResolvedValue({ error })
  const from = vi.fn(() => ({ upsert }))
  return { supabase: { from }, from, upsert }
}

describe('guardarSalario()', () => {
  it('hace upsert en trabajadores_salario', async () => {
    const { supabase, from, upsert } = crearSupabaseFalso()
    await guardarSalario(supabase, '7', '1300000')
    expect(from).toHaveBeenCalledWith('trabajadores_salario')
    expect(upsert).toHaveBeenCalledWith(
      { trabajador_id: 7, salario: 1300000 },
      { onConflict: 'trabajador_id' }
    )
  })

  it('no guarda salarios vacíos, cero o inválidos', async () => {
    const { supabase, from } = crearSupabaseFalso()
    for (const v of [null, undefined, '', 0, -5, 'abc']) {
      await guardarSalario(supabase, 1, v)
    }
    expect(from).not.toHaveBeenCalled()
  })

  it('propaga el error de la base de datos', async () => {
    const { supabase } = crearSupabaseFalso({ message: 'permiso denegado' })
    await expect(guardarSalario(supabase, 1, 1000)).rejects.toEqual({ message: 'permiso denegado' })
  })
})
