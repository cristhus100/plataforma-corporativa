'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { headers } from 'next/headers'
import { limiteExcedido, reiniciarLimite } from '@/lib/seguridad/rate-limit'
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
  const h = await headers()
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'desconocida'
  return `${accion}:${ip}`
}

export async function login(formData) {
  const clave = await claveCliente('login')
  if (limiteExcedido(clave, 10, 60_000)) {
    return { error: 'Demasiados intentos de inicio de sesion. Espera un minuto e intenta de nuevo.' }
  }

  const supabase = await createClient()

  const data = {
    email: formData.get('email'),
    password: formData.get('password'),
  }

  const { error } = await supabase.auth.signInWithPassword(data)

  if (error) {
    return { error: error.message }
  }

  reiniciarLimite(clave)

  revalidatePath('/', 'layout')

  // Redirigir a la ruta original si venía de un redirect del middleware.
  // Validar que sea una ruta relativa del mismo origen para evitar Open Redirect.
  redirect(rutaSegura(formData.get('redirect'), '/'))
}

// El registro público está deshabilitado: las cuentas las crea/invita un
// administrador desde Supabase (Authentication → Users → Invite user).

export async function resetPassword(formData) {
  const clave = await claveCliente('reset')
  if (limiteExcedido(clave, 5, 60_000)) {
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
