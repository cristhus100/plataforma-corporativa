import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

import { mensajeParaUsuario, validate } from '@/actions/helpers'
import { hashClave, limiteGlobal, ipDeCabeceras, _resetAll } from '@/lib/seguridad/rate-limit'
import { z } from 'zod'

describe('mensajeParaUsuario()', () => {
  it('muestra los mensajes de nuestro código', () => {
    expect(mensajeParaUsuario(new Error('Seleccione un cliente'))).toBe('Seleccione un cliente')
  })

  it('muestra los mensajes de negocio de las funciones de Postgres (P0001)', () => {
    expect(mensajeParaUsuario({ code: 'P0001', message: 'El pago supera el saldo' })).toBe('El pago supera el saldo')
  })

  it('traduce errores conocidos sin revelar detalles de la base', () => {
    const msg = mensajeParaUsuario({ code: '23505', message: 'duplicate key value violates unique constraint "facturas_pkey"' })
    expect(msg).toBe('Ya existe un registro con esos datos.')
    expect(msg).not.toMatch(/constraint|facturas/)
  })

  it('usa un mensaje genérico para errores desconocidos de la base', () => {
    const msg = mensajeParaUsuario({ code: '42P01', message: 'relation "public.x" does not exist' })
    expect(msg).not.toMatch(/relation|public/)
  })
})

describe('validate()', () => {
  it('devuelve un mensaje en español con el campo', async () => {
    const r = await validate(z.object({ nombre: z.string().min(2, 'muy corto') }), { nombre: 'a' })
    expect(r.success).toBe(false)
    expect(r.error).toBe('Revisa los datos: nombre: muy corto')
  })
})

describe('trabajadorSchema con los datos reales de las pantallas', () => {
  it('acepta el formulario de CREAR con campos opcionales vacíos ("")', async () => {
    const { trabajadorSchema } = await import('@/lib/validaciones/trabajador')
    const r = trabajadorSchema.safeParse({
      tipo_documento: 'CC', cedula: '1012345678', primer_apellido: 'Pérez', segundo_apellido: '',
      nombre: 'Ana', fecha_nacimiento: '', lugar_nacimiento: '', genero: '', estado_civil: '',
      rh: '', telefono: '', email: '', direccion: '', ciudad: '', departamento: '',
      cargo_id: '', departamento_id: '', frente_trabajo_id: '', fecha_ingreso: '', tipo_contrato: '',
      salario: '', eps: '', arl: '', fondo_pension: '', caja_compensacion: '',
      contacto_emergencia_nombre: '', contacto_emergencia_telefono: '', contacto_emergencia_parentesco: '',
      activo: true,
    })
    expect(r.success).toBe(true)
    expect(r.data.genero).toBeNull()
    expect(r.data.fecha_nacimiento).toBeNull()
  })

  it('acepta los valores de los desplegables (PA, femenino, unión libre)', async () => {
    const { trabajadorSchema } = await import('@/lib/validaciones/trabajador')
    const r = trabajadorSchema.safeParse({
      tipo_documento: 'PA', cedula: 'X1', primer_apellido: 'Ruiz', nombre: 'Leo',
      genero: 'femenino', estado_civil: 'Union Libre', telefono: '300 123 4567', tipo_cuenta: 'ahorros',
    })
    expect(r.success).toBe(true)
    expect(r.data.estado_civil).toBe('union_libre')
    expect(r.data.telefono).toBe('3001234567')
  })

  it('conserva los campos del formulario de EDITAR que antes se perdían', async () => {
    const { trabajadorSchema } = await import('@/lib/validaciones/trabajador')
    const r = trabajadorSchema.parse({
      cedula: '1', primer_apellido: 'A', nombre: 'B',
      afp: 'Porvenir', banco: 'Bancolombia', numero_cuenta: '123', profesion: 'Operador',
      observaciones: 'x', contacto_emergencia: 'Madre', telefono_emergencia: '3001234567',
    })
    expect(r.afp).toBe('Porvenir')
    expect(r.banco).toBe('Bancolombia')
    expect(r.contacto_emergencia).toBe('Madre')
  })

  it('cédula vacía sigue siendo obligatoria', async () => {
    const { trabajadorSchema } = await import('@/lib/validaciones/trabajador')
    const r = trabajadorSchema.safeParse({ cedula: '', primer_apellido: 'A', nombre: 'B' })
    expect(r.success).toBe(false)
    expect(r.error.issues[0].path).toEqual(['cedula'])
  })
})

describe('rate limit global', () => {
  const envOriginal = { ...process.env }
  beforeEach(() => _resetAll())
  afterEach(() => { process.env = { ...envOriginal } })

  it('hashClave no deja la IP en claro y es estable', () => {
    const h = hashClave('login:1.2.3.4')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(h).not.toContain('1.2.3.4')
    expect(hashClave('login:1.2.3.4')).toBe(h)
  })

  it('sin service role usa el contador en memoria como respaldo', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    for (let i = 0; i < 3; i++) expect(await limiteGlobal('t:1', 3, 60_000)).toBe(false)
    expect(await limiteGlobal('t:1', 3, 60_000)).toBe(true)
  })

  it('ipDeCabeceras toma la primera IP de x-forwarded-for', () => {
    const h = new Headers({ 'x-forwarded-for': '9.9.9.9, 10.0.0.1' })
    expect(ipDeCabeceras(h)).toBe('9.9.9.9')
    expect(ipDeCabeceras(new Headers())).toBe('desconocida')
  })
})
