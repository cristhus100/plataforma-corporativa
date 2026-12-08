'use client';

export const dynamic = 'force-dynamic';

/**
 * QR DE TURNO (operador) — se usa en cada turno.
 * El operador escribe su nombre una vez y desde aquí:
 *   1. hace el checklist diario (uno por día),
 *   2. registra su turno (horómetro final, filtro de aire, tanqueo),
 *   3. registra un tanqueo suelto (sin cerrar turno).
 * El cambio de aceite y filtros tiene su propio QR de mantenimiento:
 * /mantenimiento/cambio-aceite/[id].
 */

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { useToast } from '@/context/ToastContext';
import { CHECKLIST_ITEMS, ESTADOS_CHECKLIST, CHECKLIST_DEFAULT_STATE } from '@/lib/utils/checklist';
import { obtenerMaquinariaMovil, guardarChecklistMovil, guardarTanqueoMovil } from '@/actions/checklist-movil';
import { hoyColombia } from '@/lib/utils/fecha';
import { calcularEstadoAceite, calcularHorasDesdeCambio, getEstadoAceiteConfig } from '@/lib/utils/aceite';
import { derivarUmbrales } from '@/hooks/useUmbrales';
import RegistroTurnoQR from '@/components/mantenimiento/RegistroTurnoQR';
import {
  Fuel, Droplets, ClipboardCheck, CheckCircle2, AlertTriangle, Loader2,
  Gauge, User, Hash, Clock3, Wind,
} from 'lucide-react';

const COLORES = {
  amarillo: '#FFC107',
  negro: '#1A1A1A',
  gris: '#F5F5F5',
  borde: '#E0E0E0',
  textoSec: '#757575',
  texto: '#424242',
  verde: '#10B981',
  red: '#EF4444',
};

const inputClase = 'w-full px-4 py-3 border border-gray-200 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-yellow-400';

const itemsIniciales = () => {
  const init = {};
  CHECKLIST_ITEMS.forEach((i) => { init[i.key] = CHECKLIST_DEFAULT_STATE; });
  return init;
};

function Seccion({ numero, icono: Icono, titulo, children }) {
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 space-y-4">
      <h2 className="text-base font-bold flex items-center gap-2" style={{ color: COLORES.negro }}>
        <span className="w-6 h-6 rounded-full text-xs flex items-center justify-center font-bold" style={{ backgroundColor: COLORES.amarillo }}>{numero}</span>
        <Icono className="w-5 h-5" style={{ color: COLORES.amarillo }} />
        {titulo}
      </h2>
      {children}
    </section>
  );
}

export default function QrCabinaPage() {
  const params = useParams();
  const maquinariaId = params?.maquinariaId;
  const { addToast } = useToast();

  const [maquinaria, setMaquinaria] = useState(null);
  const [umbralesAceite, setUmbralesAceite] = useState(derivarUmbrales(300));
  const [loading, setLoading] = useState(Boolean(maquinariaId));
  const [error, setError] = useState(maquinariaId ? null : 'URL inválida: no se encontró el ID del equipo');
  const [exito, setExito] = useState(null); // { tipo: 'checklist' | 'tanqueo', galones? }

  // Operador: se escribe una sola vez para todo
  const [operador, setOperador] = useState('');
  const [cedula, setCedula] = useState('');

  // Checklist
  const [items, setItems] = useState(itemsIniciales);
  const [observaciones, setObservaciones] = useState('');
  const [guardandoChecklist, setGuardandoChecklist] = useState(false);

  // Tanqueo suelto
  const [turnoTanqueo, setTurnoTanqueo] = useState('A');
  const [galones, setGalones] = useState('');
  const [guardandoTanqueo, setGuardandoTanqueo] = useState(false);

  // ── Carga ──────────────────────────────────────────────────
  const pedirMaquinaria = useCallback(
    () => obtenerMaquinariaMovil(maquinariaId)
      .catch(() => ({ success: false, error: 'No se pudo cargar el equipo. Revisa la conexión e intenta de nuevo.' })),
    [maquinariaId]
  );

  const aplicarMaquinaria = useCallback((res) => {
    if (res.success) {
      setError(null);
      setMaquinaria(res.maquinaria);
      setUmbralesAceite(derivarUmbrales(res.intervalos.aceite));
    } else {
      setError(res.error || 'No se pudo cargar el equipo');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!maquinariaId) return;
    let vigente = true;
    pedirMaquinaria().then((res) => { if (vigente) aplicarMaquinaria(res); });
    return () => { vigente = false; };
  }, [maquinariaId, pedirMaquinaria, aplicarMaquinaria]);

  const reintentar = () => {
    setLoading(true);
    setError(null);
    pedirMaquinaria().then(aplicarMaquinaria);
  };

  const exigirOperador = () => {
    if (operador.trim().length >= 2) return true;
    addToast('Escribe tu nombre en "Operador" (arriba)', { type: 'error' });
    return false;
  };

  // ── Checklist ──────────────────────────────────────────────
  const totalFallas = Object.values(items).filter((v) => v === 'mal').length;
  const totalRegulares = Object.values(items).filter((v) => v === 'regular').length;

  const handleGuardarChecklist = async () => {
    if (!exigirOperador()) return;
    setGuardandoChecklist(true);
    try {
      const res = await guardarChecklistMovil({
        maquinariaId: Number(maquinariaId),
        operador_nombre: operador.trim(),
        items,
        observaciones: observaciones.trim(),
      });
      if (res.success || res.duplicado) {
        // Marcar el checklist de hoy como hecho sin recargar
        setMaquinaria((prev) => ({
          ...prev,
          checklist_hoy: { operador_nombre: operador.trim(), total_fallas: totalFallas, fecha: hoyColombia() },
        }));
      }
      if (res.success) {
        setItems(itemsIniciales());
        setObservaciones('');
        setExito({ tipo: 'checklist' });
      } else {
        addToast(res.error || 'No se pudo guardar el checklist', { type: 'error' });
      }
    } catch (err) {
      addToast(err?.message || 'No se pudo guardar el checklist', { type: 'error' });
    } finally {
      setGuardandoChecklist(false);
    }
  };

  // ── Tanqueo suelto ─────────────────────────────────────────
  const handleGuardarTanqueo = async () => {
    if (!exigirOperador()) return;
    const cantidad = parseFloat(galones);
    if (!(cantidad > 0)) {
      addToast('Escribe la cantidad de galones', { type: 'error' });
      return;
    }
    setGuardandoTanqueo(true);
    try {
      const res = await guardarTanqueoMovil({
        maquinariaId: Number(maquinariaId),
        operador_nombre: operador.trim(),
        operador_cedula: cedula.trim(),
        turno: turnoTanqueo,
        galones: cantidad,
      });
      if (res.success) {
        setGalones('');
        setExito({ tipo: 'tanqueo', galones: cantidad });
      } else {
        addToast(res.error || 'No se pudo registrar el tanqueo', { type: 'error' });
      }
    } catch (err) {
      addToast(err?.message || 'No se pudo registrar el tanqueo', { type: 'error' });
    } finally {
      setGuardandoTanqueo(false);
    }
  };

  // ============ CARGANDO ============
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ backgroundColor: COLORES.gris }}>
        <div className="text-center">
          <Loader2 className="w-10 h-10 animate-spin mx-auto mb-4" style={{ color: COLORES.amarillo }} />
          <p style={{ color: COLORES.textoSec }}>Cargando equipo...</p>
        </div>
      </div>
    );
  }

  // ============ ERROR ============
  if (error || !maquinaria) {
    return (
      <div className="flex items-center justify-center min-h-screen p-4" style={{ backgroundColor: COLORES.gris }}>
        <div className="bg-white rounded-2xl shadow-sm border p-8 max-w-md w-full text-center" style={{ borderColor: '#FECACA' }}>
          <AlertTriangle className="w-12 h-12 mx-auto mb-4" style={{ color: COLORES.red }} />
          <h2 className="text-lg font-semibold mb-2" style={{ color: COLORES.negro }}>No se pudo abrir el equipo</h2>
          <p className="text-gray-600 mb-6">{error || 'El código QR no corresponde a un equipo registrado'}</p>
          {maquinariaId && (
            <button onClick={reintentar} className="px-6 py-2 rounded-lg text-white text-sm font-medium" style={{ backgroundColor: COLORES.negro }}>
              Reintentar
            </button>
          )}
        </div>
      </div>
    );
  }

  // ============ ÉXITO (checklist / tanqueo) ============
  if (exito) {
    const esChecklist = exito.tipo === 'checklist';
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: COLORES.gris }}>
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 max-w-md w-full text-center space-y-6">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto" style={{ backgroundColor: '#FFF8E1' }}>
            {esChecklist
              ? <ClipboardCheck className="w-10 h-10" style={{ color: COLORES.verde }} />
              : <Droplets className="w-10 h-10" style={{ color: COLORES.verde }} />}
          </div>
          <div>
            <h2 className="text-xl font-bold" style={{ color: COLORES.negro }}>
              {esChecklist ? 'Checklist registrado' : 'Tanqueo registrado'}
            </h2>
            <p className="text-gray-500 mt-1">
              {esChecklist
                ? 'Al terminar tu turno, vuelve a escanear el QR para registrar el horómetro.'
                : `${exito.galones} galones registrados correctamente`}
            </p>
          </div>
          <button
            onClick={() => setExito(null)}
            className="w-full py-3 rounded-xl font-semibold text-base"
            style={{ backgroundColor: COLORES.negro, color: '#FFFFFF' }}
          >
            Volver al equipo
          </button>
        </div>
      </div>
    );
  }

  // ============ PANTALLA PRINCIPAL ============
  const checklistHoy = maquinaria.checklist_hoy;
  const ultimoCambio = maquinaria.ultimo_cambio_aceite_horometro;
  const configAceite = ultimoCambio != null
    ? getEstadoAceiteConfig(calcularEstadoAceite(maquinaria.horometro_actual, ultimoCambio, umbralesAceite))
    : null;
  const horasDesdeCambio = ultimoCambio != null ? calcularHorasDesdeCambio(maquinaria.horometro_actual, ultimoCambio) : null;
  const filtro = maquinaria.ultima_condicion_filtro_aire;

  return (
    <div className="min-h-screen" style={{ backgroundColor: COLORES.gris }}>
      {/* Encabezado */}
      <div className="text-white" style={{ backgroundColor: COLORES.negro }}>
        <div className="max-w-md mx-auto p-4 flex items-center gap-3">
          <Fuel className="w-7 h-7" style={{ color: COLORES.amarillo }} />
          <div>
            <h1 className="text-lg font-bold leading-tight">{maquinaria.nombre}</h1>
            <p className="text-xs font-mono text-white/70">{maquinaria.codigo_interno}</p>
          </div>
        </div>
      </div>

      <div className="max-w-md mx-auto p-4 pb-8 space-y-5">
        {/* Estado del equipo */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2" style={{ color: COLORES.textoSec }}>
              <Gauge className="w-4 h-4" style={{ color: COLORES.amarillo }} /> Horómetro actual
            </span>
            <span className="font-bold font-mono" style={{ color: COLORES.negro }}>{maquinaria.horometro_actual ?? 'N/A'} hrs</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2" style={{ color: COLORES.textoSec }}>
              <ClipboardCheck className="w-4 h-4" style={{ color: COLORES.amarillo }} /> Checklist de hoy
            </span>
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${checklistHoy ? 'bg-green-100 text-green-800 border-green-200' : 'bg-gray-100 text-gray-600 border-gray-200'}`}>
              {checklistHoy ? 'Hecho' : 'Pendiente'}
            </span>
          </div>
          {configAceite && (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2" style={{ color: COLORES.textoSec }}>
                <Fuel className="w-4 h-4" style={{ color: COLORES.amarillo }} /> Cambio de aceite
              </span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${configAceite.badge}`}>
                {horasDesdeCambio} hrs · {configAceite.label}
              </span>
            </div>
          )}
          {filtro && (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2" style={{ color: COLORES.textoSec }}>
                <Wind className="w-4 h-4" style={{ color: COLORES.amarillo }} /> Filtro de aire
              </span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${filtro === 'critica' ? 'bg-red-100 text-red-800 border-red-200' : filtro === 'regular' ? 'bg-yellow-100 text-yellow-800 border-yellow-200' : 'bg-green-100 text-green-800 border-green-200'}`}>
                {filtro === 'critica' ? 'Crítica' : filtro === 'regular' ? 'Regular' : 'Buena'}
              </span>
            </div>
          )}
        </div>

        {/* Operador (una sola vez) */}
        <div className="bg-white rounded-2xl shadow-sm border-2 p-4 space-y-3" style={{ borderColor: COLORES.amarillo }}>
          <div>
            <label className="block text-sm font-medium mb-1.5" style={{ color: COLORES.texto }}>
              <User className="w-4 h-4 inline mr-1.5" style={{ color: COLORES.amarillo }} />Operador *
            </label>
            <input type="text" value={operador} onChange={(e) => setOperador(e.target.value)} placeholder="Nombre completo" autoComplete="name" className={inputClase} />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" style={{ color: COLORES.texto }}>
              <Hash className="w-4 h-4 inline mr-1.5" style={{ color: COLORES.amarillo }} />Cédula
            </label>
            <input type="text" inputMode="numeric" value={cedula} onChange={(e) => setCedula(e.target.value)} placeholder="Número de cédula" className={inputClase} />
          </div>
        </div>

        {/* 1. Checklist */}
        <Seccion numero={1} icono={ClipboardCheck} titulo="Checklist diario (al iniciar)">
          {checklistHoy ? (
            <div className="rounded-xl p-4 text-center" style={{ backgroundColor: COLORES.gris }}>
              <CheckCircle2 className="w-8 h-8 mx-auto mb-2" style={{ color: COLORES.verde }} />
              <p className="text-sm font-medium" style={{ color: COLORES.negro }}>Checklist de hoy ya registrado</p>
              <p className="text-xs text-gray-500 mt-1">{checklistHoy.operador_nombre} · {checklistHoy.total_fallas} fallas</p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {CHECKLIST_ITEMS.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-2 p-2.5 rounded-xl" style={{ backgroundColor: COLORES.gris }}>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-base">{item.icon}</span>
                      <span className="text-sm font-medium truncate" style={{ color: COLORES.texto }}>{item.label}</span>
                    </div>
                    <div className="flex gap-1.5 flex-shrink-0">
                      {ESTADOS_CHECKLIST.map((est) => {
                        const activo = items[item.key] === est.value;
                        const color = est.value === 'bien' ? COLORES.verde : est.value === 'regular' ? '#D97706' : COLORES.red;
                        return (
                          <button
                            key={est.value}
                            type="button"
                            onClick={() => setItems((prev) => ({ ...prev, [item.key]: est.value }))}
                            className="px-2.5 py-1 rounded-lg text-xs border transition"
                            style={{
                              backgroundColor: '#FFFFFF',
                              borderColor: activo ? color : '#E5E7EB',
                              color: activo ? color : '#6B7280',
                              fontWeight: activo ? 700 : 400,
                            }}
                          >
                            {est.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex gap-2 text-sm flex-wrap">
                <span className="px-3 py-1 rounded-full font-medium bg-green-100 text-green-800">{CHECKLIST_ITEMS.length - totalFallas - totalRegulares} Bien</span>
                {totalRegulares > 0 && <span className="px-3 py-1 rounded-full font-medium bg-yellow-100 text-yellow-800">{totalRegulares} Regular</span>}
                {totalFallas > 0 && <span className="px-3 py-1 rounded-full font-medium bg-red-100 text-red-800">{totalFallas} Mal ⚠️</span>}
              </div>

              <div>
                <label className="block text-sm font-medium mb-1.5" style={{ color: COLORES.texto }}>Observaciones</label>
                <textarea
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  placeholder={totalFallas > 0 ? 'Describe las fallas encontradas...' : 'Opcional'}
                  rows={2}
                  className={inputClase}
                />
              </div>

              <button
                type="button"
                onClick={handleGuardarChecklist}
                disabled={guardandoChecklist}
                className="w-full py-3.5 rounded-xl font-semibold text-base disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ backgroundColor: COLORES.negro, color: '#FFFFFF' }}
              >
                {guardandoChecklist
                  ? <><Loader2 className="w-5 h-5 animate-spin" />Guardando...</>
                  : <><CheckCircle2 className="w-5 h-5" />Guardar checklist</>}
              </button>
            </>
          )}
        </Seccion>

        {/* 2. Registro de turno */}
        <Seccion numero={2} icono={Gauge} titulo="Registro de turno (al terminar)">
          <RegistroTurnoQR
            maquinaria={maquinaria}
            umbralesAceite={umbralesAceite}
            operador={operador}
            cedula={cedula}
            onGuardado={(cambios) => setMaquinaria((prev) => ({
              ...prev,
              horometro_actual: cambios.horometro_actual,
              ultima_condicion_filtro_aire: cambios.ultima_condicion_filtro_aire || prev.ultima_condicion_filtro_aire,
            }))}
          />
        </Seccion>

        {/* 3. Tanqueo suelto */}
        <Seccion numero={3} icono={Droplets} titulo="Tanqueo sin cerrar turno">
          <p className="text-xs text-gray-500 -mt-2">
            Solo si tanqueas a mitad de turno. Si tanqueas al final, márcalo en el registro de turno.
          </p>
          <div>
            <label className="block text-sm font-medium mb-1.5" style={{ color: COLORES.texto }}>
              <Clock3 className="w-4 h-4 inline mr-1 text-yellow-500" />Turno
            </label>
            <div className="flex gap-2">
              {['A', 'B', 'C'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTurnoTanqueo(t)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-bold border-2 transition ${turnoTanqueo === t ? 'bg-yellow-400 border-yellow-400 text-gray-900' : 'bg-gray-50 border-gray-200 text-gray-500'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" style={{ color: COLORES.texto }}>Galones *</label>
            <input type="number" value={galones} onChange={(e) => setGalones(e.target.value)} placeholder="Ej: 50" inputMode="decimal" step="0.1" className={inputClase} />
          </div>
          <button
            type="button"
            onClick={handleGuardarTanqueo}
            disabled={guardandoTanqueo}
            className="w-full py-3.5 rounded-xl font-semibold text-base disabled:opacity-50 flex items-center justify-center gap-2"
            style={{ backgroundColor: '#2563EB', color: '#FFFFFF' }}
          >
            {guardandoTanqueo
              ? <><Loader2 className="w-5 h-5 animate-spin" />Guardando...</>
              : <><Droplets className="w-5 h-5" />Registrar tanqueo</>}
          </button>
        </Seccion>

        <p className="text-center text-xs" style={{ color: '#9CA3AF' }}>Serviequipos Mantenimiento Ltda.</p>
      </div>
    </div>
  );
}
