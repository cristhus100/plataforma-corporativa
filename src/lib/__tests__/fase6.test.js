import { describe, it, expect, vi } from 'vitest'
import { ocultarDatosSensibles } from '@/lib/utils/historial'
import { extraerBancario, guardarDatosBancarios } from '@/lib/utils/trabajador'

describe('ocultarDatosSensibles', () => {
  it('oculta salario y datos bancarios, deja el resto', () => {
    const d = 'Cargo: "A" → "B" | Salario: "1000" → "2000" | Banco: "X" → "Y" | Número de Cuenta: "1" → "2" | Tipo de Cuenta: "ahorros" → "corriente"'
    expect(ocultarDatosSensibles(d)).toBe(
      'Cargo: "A" → "B" | Salario: (actualizado) | Banco: (actualizado) | Número de Cuenta: (actualizado) | Tipo de Cuenta: (actualizado)'
    )
  })
  it('tolera textos sin campos y valores no texto', () => {
    expect(ocultarDatosSensibles('Trabajador creado')).toBe('Trabajador creado')
    expect(ocultarDatosSensibles(null)).toBe('')
  })
})

describe('extraerBancario', () => {
  it('acepta objeto, arreglo o nada', () => {
    expect(extraerBancario({ banco: 'B', tipo_cuenta: 'ahorros', numero_cuenta: '9' }))
      .toEqual({ banco: 'B', tipo_cuenta: 'ahorros', numero_cuenta: '9' })
    expect(extraerBancario([{ banco: 'B' }])).toEqual({ banco: 'B', tipo_cuenta: null, numero_cuenta: null })
    expect(extraerBancario(null)).toEqual({ banco: null, tipo_cuenta: null, numero_cuenta: null })
  })
})

describe('guardarDatosBancarios', () => {
  const crear = (error = null) => {
    const upsert = vi.fn().mockResolvedValue({ error })
    return { supabase: { from: vi.fn(() => ({ upsert })) }, upsert }
  }
  it('no escribe si no llegó ningún campo bancario', async () => {
    const { supabase, upsert } = crear()
    await guardarDatosBancarios(supabase, 5, { banco: undefined })
    expect(upsert).not.toHaveBeenCalled()
  })
  it('hace upsert solo con los campos enviados y "" como null', async () => {
    const { supabase, upsert } = crear()
    await guardarDatosBancarios(supabase, '5', { banco: 'Bancolombia', numero_cuenta: '' })
    expect(supabase.from).toHaveBeenCalledWith('trabajadores_bancario')
    const [fila, opts] = upsert.mock.calls[0]
    expect(fila).toMatchObject({ trabajador_id: 5, banco: 'Bancolombia', numero_cuenta: null })
    expect(fila).not.toHaveProperty('tipo_cuenta')
    expect(opts).toEqual({ onConflict: 'trabajador_id' })
  })
  it('propaga el error de la base', async () => {
    const { supabase } = crear({ message: 'x' })
    await expect(guardarDatosBancarios(supabase, 1, { banco: 'B' })).rejects.toEqual({ message: 'x' })
  })
})
