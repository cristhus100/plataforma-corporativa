'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { headers } from 'next/headers'
import { limiteGlobal, reiniciarLimiteGlobal, ipDeCabeceras } from '@/lib/seguridad/rate-limit'
import { rutaSegura } from '@/lib/utils/ruta-segura'

/** Dominio público del sitio para los enlaces de los correos. */
async function urlSitio() {
  const sitio = process.env.NEXT_PUBLIC_SITE_URL
  if (sitio) return sitio.replace(/\/+$/, '')
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL
  if (prod) return `https://${prod}`
  const h = await headers()
  const host = h.get('x-forwarded-host') || h.get('host') || 'localhost:3000'
  const proto = h.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

async function claveCliente(accion) {
  return `${accion}:${ipDeCabeceras(await headers())}`
}

export async function login(formData) {
  const email = String(formData.get('email') || '').trim().toLowerCase()
  const password = String(formData.get('password') || '')
  if (!email || !password) return { error: 'Escribe tu correo y tu contraseña.' }

  // Límite por IP (10/min) y por cuenta (20 cada 15 min, aunque cambie la IP).
  // Contador global en la base: vale para todas las instancias de Vercel.
  const clave = await claveCliente('login')
  const claveCuenta = `login-cuenta:${email}`
  if (await limiteGlobal(clave, 10, 60_000)) {
    return { error: 'Demasiados intentos de inicio de sesión. Espera un minuto e intenta de nuevo.' }
  }
  if (await limiteGlobal(claveCuenta, 20, 15 * 60_000)) {
    return { error: 'Demasiados intentos para esta cuenta. Espera 15 minutos e intenta de nuevo.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    // Mensaje genérico: no revelar si el correo existe ni detalles internos
    if (error.code === 'email_not_confirmed') {
      return { error: 'Tu cuenta aún no está confirmada. Revisa tu correo o avisa al administrador.' }
    }
    if (error.status !== 400) console.error('[login]', error.status, error.code)
    return { error: 'Correo o contraseña incorrectos.' }
  }

  await Promise.all([reiniciarLimiteGlobal(clave), reiniciarLimiteGlobal(claveCuenta)])

  revalidatePath('/', 'layout')

  // Redirigir a la ruta original si venía de un redirect del middleware.
  // Validar que sea una ruta relativa del mismo origen para evitar Open Redirect.
  redirect(rutaSegura(formData.get('redirect'), '/'))
}

// El registro público está deshabilitado: las cuentas las crea/invita un
// administrador desde Supabase (Authentication → Users → Invite user).

export async function resetPassword(formData) {
  const clave = await claveCliente('reset')
  if (await limiteGlobal(clave, 5, 60_000)) {
    return { error: 'Demasiados intentos. Espera un minuto e intenta de nuevo.' }
  }

  const supabase = await createClient()

  const email = formData.get('email')

  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { error: 'Escribe un correo válido.' }
  }

  // El enlace del correo pasa por /auth/confirm, que crea la sesión de
  // recuperación en el servidor y luego abre la pantalla de nueva contraseña.
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${await urlSitio()}/auth/confirm?next=/auth/callback`,
  })

  if (error) {
    console.error('[resetPassword]', error.message)
    if (error.status === 429) {
      return { error: 'Se enviaron demasiados correos. Espera unos minutos e intenta de nuevo.' }
    }
    return { error: 'No se pudo enviar el correo. Intenta de nuevo más tarde.' }
  }

  return { success: 'Revisa tu correo. Te hemos enviado un enlace para restablecer tu contraseña.' }
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}
