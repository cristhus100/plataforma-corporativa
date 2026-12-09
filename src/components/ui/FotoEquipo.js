'use client';

import Image from 'next/image';

// Solo las fotos del bucket público de este proyecto pasan por la
// optimización de Next (miniaturas livianas, WebP, carga diferida). Tiene que
// coincidir con images.remotePatterns de next.config.mjs.
const PREFIJO_OPTIMIZABLE = `${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/storage/v1/object/public/fotos-maquinaria/`;

function esOptimizable(src) {
  return typeof src === 'string'
    && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)
    && src.startsWith(PREFIJO_OPTIMIZABLE)
    && !src.includes('?');
}

/**
 * Foto de un equipo (maquinaria o vehículo).
 * Las vistas previas locales (blob:) y cualquier URL de otro origen se
 * muestran tal cual (unoptimized), así una URL inesperada nunca rompe la página.
 */
export default function FotoEquipo({ src, alt, ancho, alto, ...props }) {
  if (!src) return null;
  return (
    <Image
      src={src}
      alt={alt || ''}
      width={ancho}
      height={alto}
      unoptimized={!esOptimizable(src)}
      {...props}
    />
  );
}
