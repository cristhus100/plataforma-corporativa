'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Loader2, Check, AlertTriangle, Eye, EyeOff } from 'lucide-react'

const MENSAJES_ERROR = {
  invalido: 'El enlace es inválido o ya expiró. Pide uno nuevo.',
  otro_navegador:
    'Abre el enlace del correo en el mismo navegador (y el mismo equipo) donde pediste el cambio de contraseña, o pide uno nuevo desde aquí.',
  sin_sesion: 'Enlace inválido. Asegúrate de usar el enlace completo del correo, o pide uno nuevo.',
}

/**
 * Pantalla de "nueva contraseña". Llega aquí:
 *  - desde /auth/confirm, que ya dejó la sesión de recuperación en cookies
 *    (formato actual de Supabase: ?code= o ?token_hash=);
 *  - o con el formato antiguo #access_token=...&type=recovery|invite.
 */
export default function AuthCallbackPage() {
  const router = useRouter()
  const supabase = createClient()

  const [estado, setEstado] = useState({ mode: 'loading', errorMsg: null })
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorForm, setErrorForm] = useState(null)
  const [guardando, setGuardando] = useState(false)

  // Determina el estado inicial sin llamar setState dentro del efecto
  const pedirEstado = useCallback(async () => {
    const query = new URLSearchParams(window.location.search)
    const hash = new URLSearchParams(window.location.hash.substring(1))

    const codigoError = query.get('error')
    if (codigoError) {
      return { mode: 'error', errorMsg: MENSAJES_ERROR[codigoError] || MENSAJES_ERROR.invalido }
    }
    if (hash.get('error_description')) {
      return { mode: 'error', errorMsg: MENSAJES_ERROR.invalido }
    }

    // Formato antiguo (implícito): tokens en el fragmento #
    const accessToken = hash.get('access_token')
    const type = hash.get('type')
    if (accessToken && (type === 'recovery' || type === 'invite')) {
      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: hash.get('refresh_token') || '',
      })
      // Quitar los tokens de la barra de direcciones / historial
      window.history.replaceState(null, '', window.location.pathname)
      return error
        ? { mode: 'error', errorMsg: MENSAJES_ERROR.invalido }
        : { mode: 'recovery', errorMsg: null }
    }
    if (type === 'signup') return { mode: 'success', errorMsg: null }

    // Formato actual: /auth/confirm ya creó la sesión en cookies
    const { data: { user } } = await supabase.auth.getUser()
    return user
      ? { mode: 'recovery', errorMsg: null }
      : { mode: 'error', errorMsg: MENSAJES_ERROR.sin_sesion }
  }, [supabase])

  useEffect(() => {
    let vigente = true
    pedirEstado()
      .catch(() => ({ mode: 'error', errorMsg: MENSAJES_ERROR.invalido }))
      .then((nuevo) => { if (vigente) setEstado(nuevo) })
    return () => { vigente = false }
  }, [pedirEstado])

  async function handleSubmit(e) {
    e.preventDefault()
    setErrorForm(null)

    if (password.length < 6) {
      setErrorForm('La contraseña debe tener al menos 6 caracteres.')
      return
    }
    if (password !== confirmPassword) {
      setErrorForm('Las contraseñas no coinciden.')
      return
    }

    setGuardando(true)
    const { error } = await supabase.auth.updateUser({ password })
    setGuardando(false)

    if (error) {
      setErrorForm(
        /different from the old/i.test(error.message)
          ? 'La nueva contraseña debe ser distinta a la anterior.'
          : /session/i.test(error.message)
            ? 'La sesión de recuperación expiró. Pide un enlace nuevo.'
            : 'No se pudo cambiar la contraseña. Intenta de nuevo.'
      )
      return
    }

    setEstado({ mode: 'success', errorMsg: null })
    // La sesión ya quedó iniciada con la nueva contraseña: ir al inicio
    setTimeout(() => router.replace('/'), 2500)
  }

  const { mode, errorMsg } = estado

  if (mode === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <Loader2 size={32} className="animate-spin text-gray-400 mx-auto mb-4" />
          <p className="text-gray-600">Verificando enlace...</p>
        </div>
      </div>
    )
  }

  if (mode === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-8">
        <div className="w-full max-w-md bg-white rounded-lg border border-red-200 p-8 shadow-sm text-center">
          <AlertTriangle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-gray-900 mb-2">Enlace inválido</h1>
          <p className="text-sm text-gray-600 mb-6">{errorMsg}</p>
          <Link href="/forgot-password" className="text-sm text-blue-600 hover:text-blue-700 underline">
            Solicitar un nuevo enlace
          </Link>
        </div>
      </div>
    )
  }

  if (mode === 'success') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-8">
        <div className="w-full max-w-md bg-white rounded-lg border border-green-200 p-8 shadow-sm text-center">
          <Check className="w-12 h-12 text-green-500 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-gray-900 mb-2">Contraseña actualizada</h1>
          <p className="text-sm text-gray-600">
            Tu contraseña se cambió correctamente. Te llevamos al inicio...
          </p>
        </div>
      </div>
    )
  }

  // mode === 'recovery' — formulario de nueva contraseña
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-8">
      <div className="w-full max-w-md bg-white rounded-lg border border-gray-200 p-8 shadow-sm">
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-[#1A1A1A] rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Nueva Contraseña</h1>
          <p className="text-sm text-gray-500 mt-2">
            Ingresa tu nueva contraseña para restablecer el acceso.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1.5">
              Nueva Contraseña
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                autoComplete="new-password"
                required
                minLength={6}
                className="w-full px-4 py-2.5 pr-10 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A1A1A] focus:border-[#1A1A1A]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 mb-1.5">
              Confirmar Contraseña
            </label>
            <input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite la contraseña"
              autoComplete="new-password"
              required
              minLength={6}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1A1A1A] focus:border-[#1A1A1A]"
            />
          </div>

          {errorForm && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
              <p className="text-sm text-red-700">{errorForm}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={guardando}
            className="w-full py-2.5 bg-[#1A1A1A] text-white rounded-lg font-medium text-sm hover:bg-gray-800 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {guardando ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Guardando...
              </>
            ) : (
              'Restablecer Contraseña'
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
