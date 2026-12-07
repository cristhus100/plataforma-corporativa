'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { headers } from 'next/headers'
import { limiteExcedido, reiniciarLimite } from '@/lib/seguridad/rate-limit'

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
  const redirectTo = formData.get('redirect')
  const safeRedirect =
    typeof redirectTo === 'string' &&
    redirectTo.startsWith('/') &&
    !redirectTo.startsWith('//') &&
    !redirectTo.match(/^[a-zA-Z]+:/)
      ? redirectTo
      : '/'
  redirect(safeRedirect)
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

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/auth/callback`,
  })

  if (error) {
    return { error: error.message }
  }

  return { success: 'Revisa tu correo. Te hemos enviado un enlace para restablecer tu contraseña.' }
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}
