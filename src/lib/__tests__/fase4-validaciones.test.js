import { describe, it, expect, vi } from 'vitest'
import { itemsFacturaSchema, reciboCajaSchema } from '@/lib/validaciones/facturacion'
import { lineasComprobanteSchema } from '@/lib/validaciones/contabilidad'
import { errorDeRpc, leerJsonValidado } from '@/lib/servidor/rpc'

describe('itemsFacturaSchema', () => {
  const item = { descripcion: 'Alquiler', cantidad: 2, valor_unitario: 1000 }

  it('acepta ítems válidos y convierte textos numéricos', () => {
    const r = itemsFacturaSchema.parse([{ ...item, cantidad: '2', descuento_item: '500', porcentaje_iva: '0' }])
    expect(r[0].cantidad).toBe(2)
    expect(r[0].descuento_item).toBe(500)
    expect(r[0].porcentaje_iva).toBe(0)
  })

  it('rechaza lista vacía', () => {
    expect(itemsFacturaSchema.safeParse([]).success).toBe(false)
  })

  it('rechaza cantidad 0, valor negativo e IVA > 100', () => {
    expect(itemsFacturaSchema.safeParse([{ ...item, cantidad: 0 }]).success).toBe(false)
    expect(itemsFacturaSchema.safeParse([{ ...item, valor_unitario: -1 }]).success).toBe(false)
    expect(itemsFacturaSchema.safeParse([{ ...item, porcentaje_iva: 101 }]).success).toBe(false)
  })

  it('rechaza descuento mayor al valor del ítem', () => {
    expect(itemsFacturaSchema.safeParse([{ ...item, descuento_item: 2001 }]).success).toBe(false)
    expect(itemsFacturaSchema.safeParse([{ ...item, descuento_item: 2000 }]).success).toBe(true)
  })

  it('rechaza más de 200 ítems', () => {
    expect(itemsFacturaSchema.safeParse(Array(201).fill(item)).success).toBe(false)
  })
})

describe('reciboCajaSchema.forma_pago', () => {
  const base = { factura_id: 1, valor_pagado: 100 }
  it('acepta consignación (permitida en la base de datos)', () => {
    expect(reciboCajaSchema.safeParse({ ...base, forma_pago: 'consignacion' }).success).toBe(true)
  })
  it('rechaza "otro" (la base de datos no lo permite)', () => {
    expect(reciboCajaSchema.safeParse({ ...base, forma_pago: 'otro' }).success).toBe(false)
  })
})

describe('lineasComprobanteSchema', () => {
  const deb = { cuenta_id: '1', tercero_id: '', descripcion: '', naturaleza: 'debito', valor: '100' }
  const cre = { ...deb, naturaleza: 'credito' }

  it('acepta las líneas tal como las envía el formulario (tercero vacío → null)', () => {
    const r = lineasComprobanteSchema.parse([deb, cre])
    expect(r[0].tercero_id).toBeNull()
    expect(r[0].valor).toBe(100)
  })

  it('exige al menos dos líneas', () => {
    expect(lineasComprobanteSchema.safeParse([deb]).success).toBe(false)
  })

  it('rechaza valor 0 o naturaleza inválida', () => {
    expect(lineasComprobanteSchema.safeParse([{ ...deb, valor: '0' }, cre]).success).toBe(false)
    expect(lineasComprobanteSchema.safeParse([{ ...deb, naturaleza: 'x' }, cre]).success).toBe(false)
  })
})

describe('leerJsonValidado()', () => {
  it('lanza error legible si el JSON está mal formado', () => {
    expect(() => leerJsonValidado('{no', itemsFacturaSchema, 'ítems')).toThrow('Formato inválido en ítems')
  })

  it('indica la fila con error', () => {
    const texto = JSON.stringify([
      { descripcion: 'ok', cantidad: 1, valor_unitario: 1 },
      { descripcion: 'mal', cantidad: 0, valor_unitario: 1 },
    ])
    expect(() => leerJsonValidado(texto, itemsFacturaSchema)).toThrow(/^Fila 2: /)
  })
})

describe('errorDeRpc()', () => {
  it('muestra los mensajes de negocio de nuestras funciones (P0001)', () => {
    expect(errorDeRpc({ code: 'P0001', message: 'El pago supera el saldo' }).message).toBe('El pago supera el saldo')
  })

  it('oculta errores internos de la base de datos', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const e = errorDeRpc({ code: '23505', message: 'duplicate key value violates unique constraint "x"' })
    expect(e.message).not.toMatch(/duplicate|constraint/)
    spy.mockRestore()
  })
})
