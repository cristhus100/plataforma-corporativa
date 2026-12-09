'use client';

import { useEffect } from 'react';

/**
 * Ejecuta una función de carga de datos al montar el componente y cada vez
 * que la función cambia (es decir, cuando cambian sus dependencias).
 *
 * `cargar` debe venir de useCallback con todas sus dependencias: así la
 * recarga ocurre exactamente cuando cambia algo que la consulta usa (p. ej.
 * el id de la URL), y nunca con datos viejos.
 *
 * Si `activo` es false no se carga (útil mientras falta un parámetro).
 *
 * Es el patrón único de "cargar desde Supabase al entrar a la pantalla":
 * el estado se actualiza cuando la consulta responde, no de forma síncrona.
 */
export default function useCargaInicial(cargar, activo = true) {
  useEffect(() => {
    if (activo) cargar();
  }, [cargar, activo]);
}
