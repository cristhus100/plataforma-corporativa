import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'

export async function proxy(request) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Rutas públicas (sin autenticación)
  const publicPaths = ['/login', '/forgot-password', '/auth']

  // Rutas QR (formularios desde código QR, no requieren sesión)
  const qrPaths = [
    '/mantenimiento/cambio-aceite/',
    '/mantenimiento/vehiculo/',
    '/mantenimiento/checklist/',
  ]

  const pathname = request.nextUrl.pathname
  const isPublicPath = publicPaths.some(p => pathname.startsWith(p))
  const isQrPath = qrPaths.some(p => pathname.startsWith(p))

  // Si Supabase no acepta la URL de retorno, manda el enlace del correo a la
  // raíz del sitio (?code= o ?token_hash=). Se reenvía a /auth/confirm para
  // no perder el enlace de recuperación/invitación.
  const sp = request.nextUrl.searchParams
  if (pathname === '/' && (sp.has('code') || sp.has('token_hash'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/confirm'
    if (!url.searchParams.has('next')) url.searchParams.set('next', '/auth/callback')
    return NextResponse.redirect(url)
  }

  // Si no hay usuario y no está en ruta pública ni QR → redirigir a login
  if (!user && !isPublicPath && !isQrPath) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    // Guardar la ruta original para redirigir después del login
    url.searchParams.set('redirect', pathname)
    return NextResponse.redirect(url)
  }

  // Si hay usuario y está en login → redirigir al dashboard.
  // /auth/* NO: ahí el usuario recién recuperado define su nueva contraseña.
  if (user && isPublicPath && !pathname.startsWith('/auth')) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }

  // Módulos financieros: solo administradores.
  // La protección real está en RLS (02_lectura_solo_admin.sql); esto evita
  // que un usuario sin permiso llegue a pantallas que verá vacías.
  const adminPaths = ['/nomina', '/contabilidad', '/facturacion']
  const isAdminPath = adminPaths.some(p => pathname === p || pathname.startsWith(`${p}/`))
  if (user && isAdminPath) {
    const { data: perfil } = await supabase
      .from('perfiles')
      .select('rol')
      .eq('user_id', user.id)
      .maybeSingle()

    if (perfil?.rol !== 'admin') {
      const url = request.nextUrl.clone()
      url.pathname = '/'
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|logo-serviequipos.jpg|mantenimiento/cambio-aceite/|mantenimiento/vehiculo/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
