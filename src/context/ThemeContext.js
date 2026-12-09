'use client';

import { createContext, useContext, useEffect, useCallback, useSyncExternalStore } from 'react';

const ThemeContext = createContext({
  darkMode: false,
  toggleTheme: () => {},
});

// El tema vive en localStorage y en la preferencia del sistema: se leen como
// fuente externa con useSyncExternalStore (sin setState dentro de efectos).
const EVENTO_TEMA = 'tema-cambiado';
function suscribirTema(cb) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  window.addEventListener('storage', cb);
  window.addEventListener(EVENTO_TEMA, cb);
  mq.addEventListener('change', cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(EVENTO_TEMA, cb);
    mq.removeEventListener('change', cb);
  };
}
function leerTemaOscuro() {
  const guardado = localStorage.getItem('theme');
  return guardado === 'dark' || (!guardado && window.matchMedia('(prefers-color-scheme: dark)').matches);
}
const sinSuscripcion = () => () => {};

export function ThemeProvider({ children }) {
  const darkMode = useSyncExternalStore(suscribirTema, leerTemaOscuro, () => false);
  // true solo en el navegador (en el servidor y en la hidratación, false)
  const mounted = useSyncExternalStore(sinSuscripcion, () => true, () => false);

  // Reflejar el tema en <html> (sincroniza el DOM, no el estado de React)
  useEffect(() => {
    if (darkMode) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, [darkMode]);

  const toggleTheme = useCallback(() => {
    localStorage.setItem('theme', leerTemaOscuro() ? 'light' : 'dark');
    window.dispatchEvent(new Event(EVENTO_TEMA));
  }, []);

  // Prevent flash of wrong theme
  if (!mounted) {
    return <>{children}</>;
  }

  return (
    <ThemeContext.Provider value={{ darkMode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
