'use client';

export const dynamic = 'force-dynamic';

/**
 * QR DE MANTENIMIENTO (técnico) — distinto al QR de turno (checklist).
 * Solo registra cambios de: aceite de motor, filtro de combustible y
 * filtro de aire. Cada cambio reinicia su contador de horas.
 */

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { obtenerMaquinariaMovil, registrarMantenimientoMovil } from '@/actions/checklist-movil';
import {
  calcularEstadoAceite,
  calcularHorasDesdeCambio,
  calcularEstadoFiltroCombustible,
  getEstadoAceiteConfig,
} from '@/lib/utils/aceite';
import { derivarUmbrales } from '@/hooks/useUmbrales';
import {
  Wrench, Droplet, Fuel, Wind, CheckCircle2, AlertTriangle, Loader2, User, Gauge, Calendar,
} from 'lucide-react';

const inputClase = 'w-full px-4 py-3 border border-gray-200 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-yellow-400';

const TIPOS = [
  { value: 'aceite', label: 'Aceite de motor', icono: Droplet, campoHoras: 'ultimo_cambio_aceite_horometro', campoFecha: 'ultimo_cambio_aceite_fecha' },
  { value: 'filtro_combustible', label: 'Filtro de combustible', icono: Fuel, campoHoras: 'ultimo_cambio_filtro_combustible_horometro', campoFecha: 'ultimo_cambio_filtro_combustible_fecha' },
  { value: 'filtro_aire', label: 'Filtro de aire', icono: Wind, campoHoras: 'ultimo_cambio_filtro_aire_horometro', campoFecha: 'ultimo_cambio_filtro_aire_fecha' },
];

const formatoFecha = (f) => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-CO') : null);

export default function MantenimientoQrPage() {
  const params = useParams();
  const maquinariaId = params?.maquinariaId;

  const [maquinaria, setMaquinaria] = useState(null);
  const [umbrales, setUmbrales] = useState({ aceite: derivarUmbrales(300), filtro: derivarUmbrales(120) });
  const [loading, setLoading] = useState(Boolean(maquinariaId));
  const [errorCarga, setErrorCarga] = useState(maquinariaId ? null : 'URL inválida: no se encontró el ID del equipo');

  const [tecnico, setTecnico] = useState('');
  const [tipos, setTipos] = useState([]);
  const [horometro, setHorometro] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [resultado, setResultado] = useState(null);

  // ── Carga ──────────────────────────────────────────────────
  const pedirMaquinaria = useCallback(
    () => obtenerMaquinariaMovil(maquinariaId)
      .catch(() => ({ success: false, error: 'No se pudo cargar el equipo. Revisa la conexión e intenta de nuevo.' })),
    [maquinariaId]
  );

  const aplicarMaquinaria = useCallback((res) => {
    if (res.success) {
      setErrorCarga(null);
      setMaquinaria(res.maquinaria);
      setUmbrales({ aceite: derivarUmbrales(res.intervalos.aceite), filtro: derivarUmbrales(res.intervalos.filtros) });
      setHorometro(res.maquinaria.horometro_actual != null ? String(res.maquinaria.horometro_actual) : '');
    } else {
      setErrorCarga(res.error || 'No se pudo cargar el equipo');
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
    setErrorCarga(null);
    pedirMaquinaria().then(aplicarMaquinaria);
  };

  const alternarTipo = (valor) => {
    setConfirmando(false);
    setTipos((prev) => (prev.includes(valor) ? prev.filter((t) => t !== valor) : [...prev, valor]));
  };

  // ── Guardar (con confirmación) ─────────────────────────────
  const actual = Number(maquinaria?.horometro_actual) || 0;
  const valorHorometro = parseFloat(horometro);

  const validar = () => {
    if (tecnico.trim().length < 2) return 'Escribe tu nombre (técnico)';
    if (tipos.length === 0) return 'Marca qué cambiaste';
    if (!Number.isFinite(valorHorometro)) return 'Escribe el horómetro';
    if (valorHorometro < actual) return `El horómetro no puede ser menor al actual (${actual} hrs)`;
    return null;
  };

  const handlePrimerClic = () => {
    const msg = validar();
    setError(msg);
    if (!msg) setConfirmando(true);
  };

  const handleConfirmar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const res = await registrarMantenimientoMovil({
        maquinariaId: Number(maquinariaId),
        tecnico_nombre: tecnico.trim(),
        tipos,
        horometro: valorHorometro,
      });
      if (!res.success) throw new Error(res.error);
      setResultado(res);
      // Reflejar el cambio en pantalla sin recargar
      setMaquinaria((prev) => {
        const nuevo = { ...prev, horometro_actual: Math.max(actual, res.horometro) };
        TIPOS.forEach((t) => {
          if (res.tipos.includes(t.value)) {
            nuevo[t.campoHoras] = res.horometro;
            nuevo[t.campoFecha] = res.fecha;
          }
        });
        if (res.tipos.includes('filtro_aire')) nuevo.ultima_condicion_filtro_aire = 'buena';
        return nuevo;
      });
    } catch (err) {
      setError(err.message || 'No se pudo guardar el registro');
      setConfirmando(false);
    } finally {
      setGuardando(false);
    }
  };

  const nuevoRegistro = () => {
    setResultado(null);
    setTipos([]);
    setConfirmando(false);
    setHorometro(String(maquinaria?.horometro_actual ?? ''));
  };

  // ============ CARGANDO / ERROR ============
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-100">
        <div className="text-center">
          <Loader2 className="w-10 h-10 animate-spin mx-auto mb-4 text-yellow-500" />
          <p className="text-gray-500">Cargando equipo...</p>
        </div>
      </div>
    );
  }

  if (errorCarga || !maquinaria) {
    return (
      <div className="flex items-center justify-center min-h-screen p-4 bg-gray-100">
        <div className="bg-white rounded-2xl shadow-sm border border-red-200 p-8 max-w-md w-full text-center">
          <AlertTriangle className="w-12 h-12 mx-auto mb-4 text-red-500" />
          <h2 className="text-lg font-semibold mb-2 text-gray-900">No se pudo abrir el equipo</h2>
          <p className="text-gray-600 mb-6">{errorCarga || 'El código QR no corresponde a un equipo registrado'}</p>
          {maquinariaId && (
            <button onClick={reintentar} className="px-6 py-2 rounded-lg bg-gray-900 text-white text-sm font-medium">Reintentar</button>
          )}
        </div>
      </div>
    );
  }

  // ============ ÉXITO ============
  if (resultado) {
    const nombres = TIPOS.filter((t) => resultado.tipos.includes(t.value)).map((t) => t.label);
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gray-100">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 max-w-md w-full text-center space-y-5">
          <CheckCircle2 className="w-16 h-16 mx-auto text-green-500" />
          <div>
            <h2 className="text-xl font-bold text-gray-900">Mantenimiento registrado</h2>
            <p className="text-gray-500 mt-1">{maquinaria.nombre}</p>
          </div>
          <div className="rounded-xl p-4 bg-gray-50 text-sm text-gray-700 space-y-2 text-left">
            {nombres.map((n) => (
              <div key={n} className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-green-500" />{n}</div>
            ))}
            <div className="flex items-center gap-2 pt-1"><Gauge className="w-4 h-4 text-yellow-500" />A las {resultado.horometro} hrs</div>
            <div className="flex items-center gap-2"><Calendar className="w-4 h-4 text-yellow-500" />{formatoFecha(resultado.fecha)}</div>
            <div className="flex items-center gap-2"><User className="w-4 h-4 text-yellow-500" />{tecnico.trim()}</div>
          </div>
          <p className="text-sm text-gray-500">El contador de horas de lo que cambiaste volvió a cero.</p>
          <button onClick={nuevoRegistro} className="w-full py-3 rounded-xl font-semibold bg-gray-900 text-white">
            Volver al equipo
          </button>
        </div>
      </div>
    );
  }

  // ============ PANTALLA PRINCIPAL ============
  const estadoDe = (t) => {
    const ultimo = maquinaria[t.campoHoras];
    if (t.value === 'filtro_aire') {
      return { horas: ultimo != null ? calcularHorasDesdeCambio(actual, ultimo) : null, config: null };
    }
    if (ultimo == null) return { horas: null, config: null };
    const estado = t.value === 'aceite'
      ? calcularEstadoAceite(actual, ultimo, umbrales.aceite)
      : calcularEstadoFiltroCombustible(actual, ultimo, umbrales.filtro);
    return { horas: calcularHorasDesdeCambio(actual, ultimo), config: getEstadoAceiteConfig(estado) };
  };

  const seleccionados = TIPOS.filter((t) => tipos.includes(t.value)).map((t) => t.label.toLowerCase());

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="bg-gray-900 text-white">
        <div className="max-w-md mx-auto p-4 flex items-center gap-3">
          <Wrench className="w-7 h-7 text-yellow-400" />
          <div>
            <h1 className="text-lg font-bold leading-tight">{maquinaria.nombre}</h1>
            <p className="text-xs font-mono text-white/70">{maquinaria.codigo_interno} · Mantenimiento</p>
          </div>
        </div>
      </div>

      <div className="max-w-md mx-auto p-4 pb-8 space-y-5">
        {/* Estado actual */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-gray-500"><Gauge className="w-4 h-4 text-yellow-500" />Horómetro actual</span>
            <span className="font-bold font-mono text-gray-900">{maquinaria.horometro_actual ?? 'N/A'} hrs</span>
          </div>
          {TIPOS.map((t) => {
            const { horas, config } = estadoDe(t);
            const Icono = t.icono;
            return (
              <div key={t.value} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-gray-500"><Icono className="w-4 h-4 text-yellow-500" />{t.label}</span>
                <span className="text-right">
                  {horas == null ? (
                    <span className="text-xs text-gray-400">Sin registro</span>
                  ) : (
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${config?.badge || 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                      {horas} hrs{config ? ` · ${config.label}` : ''}
                    </span>
                  )}
                  {maquinaria[t.campoFecha] && (
                    <span className="block text-[11px] text-gray-400 mt-0.5">Último: {formatoFecha(maquinaria[t.campoFecha])}</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* Formulario */}
        <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 space-y-4">
          <h2 className="text-base font-bold flex items-center gap-2 text-gray-900">
            <Wrench className="w-5 h-5 text-yellow-500" />Registrar cambio
          </h2>

          {error && (
            <div className="rounded-xl p-3 flex items-start gap-2 bg-red-50 border border-red-200">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-red-500" />
              <p className="text-sm text-red-800">{error}</p>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium mb-1.5 text-gray-700">
              <User className="w-4 h-4 inline mr-1.5 text-yellow-500" />Técnico *
            </label>
            <input type="text" value={tecnico} onChange={(e) => { setTecnico(e.target.value); setConfirmando(false); }} placeholder="Nombre completo" autoComplete="name" className={inputClase} />
          </div>

          <div>
            <p className="text-sm font-medium mb-2 text-gray-700">¿Qué cambiaste? *</p>
            <div className="space-y-2">
              {TIPOS.map((t) => {
                const activo = tipos.includes(t.value);
                const Icono = t.icono;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => alternarTipo(t.value)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl border-2 text-left transition ${activo ? 'border-yellow-400 bg-yellow-50' : 'border-gray-200 bg-white'}`}
                  >
                    <span className={`w-5 h-5 rounded-md border-2 flex items-center justify-center ${activo ? 'bg-yellow-400 border-yellow-400' : 'border-gray-300'}`}>
                      {activo && <CheckCircle2 className="w-4 h-4 text-gray-900" />}
                    </span>
                    <Icono className="w-5 h-5 text-yellow-500" />
                    <span className="text-sm font-medium text-gray-800">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5 text-gray-700">
              <Gauge className="w-4 h-4 inline mr-1.5 text-yellow-500" />Horómetro al hacer el cambio *
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min={actual}
              value={horometro}
              onChange={(e) => { setHorometro(e.target.value); setConfirmando(false); }}
              className={inputClase}
            />
            <p className="text-xs text-gray-400 mt-1">Déjalo igual si la máquina no ha trabajado desde el último turno.</p>
          </div>

          {confirmando ? (
            <div className="rounded-xl border-2 border-yellow-400 bg-yellow-50 p-4 space-y-3">
              <p className="text-sm text-gray-800">
                ¿Confirmas que cambiaste <strong>{seleccionados.join(', ')}</strong> a las <strong>{valorHorometro} hrs</strong>?
                El contador volverá a cero.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmando(false)} disabled={guardando} className="flex-1 py-3 rounded-xl font-medium border border-gray-300 bg-white text-gray-700">
                  Cancelar
                </button>
                <button type="button" onClick={handleConfirmar} disabled={guardando} className="flex-1 py-3 rounded-xl font-semibold bg-gray-900 text-white disabled:opacity-50 flex items-center justify-center gap-2">
                  {guardando ? <><Loader2 className="w-5 h-5 animate-spin" />Guardando...</> : 'Sí, registrar'}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={handlePrimerClic} className="w-full py-3.5 rounded-xl font-semibold text-base bg-gray-900 text-white hover:bg-gray-800 transition flex items-center justify-center gap-2">
              <CheckCircle2 className="w-5 h-5" />Registrar cambio
            </button>
          )}
        </section>

        <p className="text-center text-xs text-gray-400">
          Para el checklist y el horómetro de cada turno se usa el otro QR (QR de turno).
        </p>
        <p className="text-center text-xs text-gray-400">Serviequipos Mantenimiento Ltda.</p>
      </div>
    </div>
  );
}
