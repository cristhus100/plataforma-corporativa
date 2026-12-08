import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { rutaSegura } from '@/lib/utils/ruta-segura'

const TIPOS_OTP = new Set(['recovery', 'invite', 'signup', 'email', 'magiclink', 'email_change'])

/**
 * Destino de los enlaces que envía Supabase por correo (recuperar contraseña,
 * invitación). Canjea el enlace por una sesión EN EL SERVIDOR (cookies) y
 * luego lleva al usuario a `next` (por defecto, la pantalla de nueva clave).
 *
 * Acepta los dos formatos de Supabase:
 *  - ?token_hash=...&type=recovery  (plantilla de correo con {{ .TokenHash }};
 *    funciona aunque el correo se abra en otro dispositivo)
 *  - ?code=...                      (flujo PKCE por defecto; exige abrir el
 *    correo en el mismo navegador donde se pidió el cambio)
 */
export async function GET(request) {
  const { searchParams } = request.nextUrl
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type')
  const code = searchParams.get('code')
  const next = rutaSegura(searchParams.get('next'), '/auth/callback')

  const supabase = await createClient()
  let error = null

  if (tokenHash && TIPOS_OTP.has(type)) {
    ;({ error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash }))
  } else if (code) {
    ;({ error } = await supabase.auth.exchangeCodeForSession(code))
  } else {
    error = new Error('enlace_incompleto')
  }

  if (error) {
    // Sin verificador PKCE = el correo se abrió en otro navegador/dispositivo
    const motivo = /verifier/i.test(error.message || '') ? 'otro_navegador' : 'invalido'
    redirect(`/auth/callback?error=${motivo}`)
  }

  // redirect() de next/navigation conserva las cookies de sesión que fijó Supabase
  redirect(next)
}
