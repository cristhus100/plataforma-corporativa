import { redirect } from 'next/navigation';

/**
 * URL antigua del QR de horómetro / cambio de aceite.
 * Ahora cada máquina tiene un solo QR (checklist + registro de turno +
 * tanqueo) en /mantenimiento/checklist/[id]. Se conserva esta ruta para
 * que los QR ya impresos sigan funcionando.
 */
export default async function CambioAceiteQrAntiguo({ params }) {
  const { maquinariaId } = await params;
  redirect(`/mantenimiento/checklist/${encodeURIComponent(maquinariaId)}`);
}
