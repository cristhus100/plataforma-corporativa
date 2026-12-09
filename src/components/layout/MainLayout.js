'use client';

import { useState, useCallback, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import Header from './Header';

// Ancho de pantalla como fuente externa (en el servidor se asume escritorio)
const BREAKPOINT_LG = 1024;
function suscribirResize(cb) {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}
const esEscritorioAhora = () => window.innerWidth >= BREAKPOINT_LG;
const esEscritorioServidor = () => true;

export default function MainLayout({ children }) {
  const pathname = usePathname();
  const esEscritorio = useSyncExternalStore(suscribirResize, esEscritorioAhora, esEscritorioServidor);

  // En escritorio el menú empieza abierto (se puede contraer); en móvil es un
  // panel que empieza cerrado.
  const [abiertoEscritorio, setAbiertoEscritorio] = useState(true);
  const [abiertoMovil, setAbiertoMovil] = useState(false);
  const sidebarOpen = esEscritorio ? abiertoEscritorio : abiertoMovil;

  // Al navegar se cierra el panel móvil (ajuste durante el render, sin efecto)
  const [rutaAnterior, setRutaAnterior] = useState(pathname);
  if (pathname !== rutaAnterior) {
    setRutaAnterior(pathname);
    setAbiertoMovil(false);
  }

  const toggleSidebar = useCallback(() => {
    if (esEscritorio) setAbiertoEscritorio(prev => !prev);
    else setAbiertoMovil(prev => !prev);
  }, [esEscritorio]);

  const closeSidebar = useCallback(() => {
    setAbiertoMovil(false);
  }, []);

  // Login y formularios QR (sin sidebar ni header)
  const esQR =
    pathname.startsWith('/mantenimiento/cambio-aceite/') ||
    pathname.startsWith('/mantenimiento/vehiculo/') ||
    pathname.startsWith('/mantenimiento/checklist/')
  if (pathname === '/login' || esQR) {
    return (
      <div className="min-h-screen">
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <Sidebar isOpen={sidebarOpen} onClose={closeSidebar} />

      {/* Overlay backdrop para mobile */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={closeSidebar}
          aria-hidden="true"
        />
      )}

      {/* Contenido principal */}
      <div
        className={`
          min-h-screen transition-all duration-300 ease-in-out
          ${sidebarOpen ? 'lg:ml-64' : 'ml-0'}
        `}
      >
        <Header onToggleSidebar={toggleSidebar} />
        <main className="animate-fade-in p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
