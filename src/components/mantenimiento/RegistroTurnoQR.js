'use client';

/**
 * Registro de turno (horómetro final, filtro de aire y tanqueo opcional)
 * dentro del QR único de cabina. El operador y la cédula vienen de la
 * página (se escriben una sola vez para checklist, turno y tanqueo).
 */

import { useState } from 'react';
import { guardarHorometroMovil } from '@/actions/checklist-movil';
import { hoyColombia } from '@/lib/utils/fecha';
import {
  calcularEstadoAceite,
  calcularHorasDesdeCambio,
  getEstadoAceiteConfig,
  calcularEstadoFiltroAire,
} from '@/lib/utils/aceite';
import {
  CheckCircle2, AlertTriangle, AlertCircle, Clock, Calendar, Gauge,
  ArrowRight, Loader2, Droplets, Clock3, Wind,
} from 'lucide-react';

const OPCIONES_FILTRO = [
  { value: 'buena', label: 'Buena', color: '#10B981', bgColor: '#D1FAE5' },
  { value: 'regular', label: 'Regular', color: '#F59E0B', bgColor: '#FEF3C7' },
  { value: 'critica', label: 'Crítica', color: '#EF4444', bgColor: '#FEE2E2' },
];

const inputClase = 'w-full px-4 py-3 border border-gray-200 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-yellow-400';

export default function RegistroTurnoQR({ maquinaria, umbralesAceite, operador, cedula, onGuardado }) {
  const [turno, setTurno] = useState('A');
  const [fecha, setFecha] = useState(hoyColombia());
  const [horometroFinal, setHorometroFinal] = useState('');
  const [tanqueoAplica, setTanqueoAplica] = useState(false);
  const [galones, setGalones] = useState('');
  const [filtroAire, setFiltroAire] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [resultado, setResultado] = useState(null);

  const inicial = Number(maquinaria.horometro_actual) || 0;
  const final = parseFloat(horometroFinal);
  const horasTrabajadas = Number.isFinite(final) && final > inicial ? final - inicial : 0;

  const handleGuardar = async (e) => {
    e.preventDefault();
    if (!operador.trim()) { setError('Escribe tu nombre arriba, en "Operador"'); return; }
    if (!Number.isFinite(final)) { setError('Escribe el horómetro final'); return; }
    if (final <= inicial) { setError(`El horómetro final debe ser mayor al actual (${inicial} hrs)`); return; }
    if (tanqueoAplica && !(parseFloat(galones) > 0)) { setError('Escribe los galones del tanqueo'); return; }

    setGuardando(true);
    setError(null);
    try {
      const res = await guardarHorometroMovil({
        maquinariaId: Number(maquinaria.id),
        operador_nombre: operador.trim(),
        operador_cedula: cedula.trim(),
        turno,
        fecha,
        horometro_final: final,
        tanqueo_galones: tanqueoAplica ? parseFloat(galones) : null,
        condicion_filtro_aire: filtroAire || null,
      });
      if (!res.success) throw new Error(res.error);

      const ultimoCambio = maquinaria.ultimo_cambio_aceite_horometro;
      setResultado({
        turno,
        fecha,
        inicial: res.horometro_inicial,
        final,
        horas: final - res.horometro_inicial,
        galones: tanqueoAplica ? galones : null,
        filtroAire: filtroAire || null,
        estadoFiltro: calcularEstadoFiltroAire(filtroAire),
        estadoAceite: ultimoCambio != null ? calcularEstadoAceite(final, ultimoCambio, umbralesAceite) : null,
        horasDesdeCambio: ultimoCambio != null ? calcularHorasDesdeCambio(final, ultimoCambio) : null,
      });
      onGuardado?.({ horometro_actual: final, ultima_condicion_filtro_aire: filtroAire || null });
    } catch (err) {
      setError(err.message || 'No se pudo guardar el registro');
    } finally {
      setGuardando(false);
    }
  };

  const nuevoRegistro = () => {
    setResultado(null);
    setHorometroFinal('');
    setTanqueoAplica(false);
    setGalones('');
    setFiltroAire('');
  };

  // ── Resultado ──────────────────────────────────────────────
  if (resultado) {
    const config = resultado.estadoAceite ? getEstadoAceiteConfig(resultado.estadoAceite) : null;
    const AlertIcon = resultado.estadoAceite === 'VENCIDO' ? AlertTriangle
      : resultado.estadoAceite === 'CRITICO' ? AlertCircle
      : resultado.estadoAceite === 'PROXIMO' ? Clock
      : CheckCircle2;

    return (
      <div className="space-y-4">
        <div className="text-center">
          <CheckCircle2 className="w-12 h-12 mx-auto mb-2 text-green-500" />
          <p className="font-bold text-gray-900">Turno registrado</p>
        </div>
        <div className="rounded-xl p-4 space-y-2 text-sm bg-gray-50 text-gray-700">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-yellow-500" />
            {new Date(`${resultado.fecha}T12:00:00`).toLocaleDateString('es-CO')} · Turno {resultado.turno}
          </div>
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-yellow-500" />
            {resultado.inicial} <ArrowRight className="w-3 h-3" /> {resultado.final} hrs
          </div>
          <div className="flex items-center gap-2 font-medium text-gray-900">
            <Clock3 className="w-4 h-4 text-yellow-500" /> {resultado.horas} horas trabajadas
          </div>
          {resultado.galones && (
            <div className="flex items-center gap-2"><Droplets className="w-4 h-4 text-yellow-500" /> {resultado.galones} galones</div>
          )}
          {resultado.filtroAire && (
            <div className="flex items-center gap-2"><Wind className="w-4 h-4 text-yellow-500" /> Filtro de aire: <span className="capitalize font-medium">{resultado.filtroAire}</span></div>
          )}
        </div>
        {config && (
          <div className={`rounded-xl border p-3 ${config.badge}`}>
            <div className="flex items-center gap-2">
              <AlertIcon className={`w-5 h-5 ${config.iconColor}`} />
              <span className={`font-semibold text-sm ${config.iconColor}`}>Cambio de aceite: {config.label}</span>
            </div>
            <p className="text-sm text-gray-600 mt-1 ml-7">{resultado.horasDesdeCambio} hrs desde el último cambio</p>
          </div>
        )}
        {resultado.estadoFiltro === 'CRITICO' && (
          <div className="rounded-xl border p-3 bg-red-50 border-red-200 text-sm font-semibold text-red-800 flex items-center gap-2">
            <Wind className="w-5 h-5 text-red-600" /> Filtro de aire: cambio urgente
          </div>
        )}
        <button type="button" onClick={nuevoRegistro} className="w-full py-3 rounded-xl font-medium bg-gray-900 text-white hover:bg-gray-800 transition">
          Registrar otro turno
        </button>
      </div>
    );
  }

  // ── Formulario ─────────────────────────────────────────────
  return (
    <form onSubmit={handleGuardar} className="space-y-4">
      {error && (
        <div className="rounded-xl p-3 flex items-start gap-2 bg-red-50 border border-red-200">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-red-500" />
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium mb-1.5 text-gray-700">
            <Calendar className="w-4 h-4 inline mr-1 text-yellow-500" />Fecha
          </label>
          <input type="date" value={fecha} max={hoyColombia()} onChange={(e) => setFecha(e.target.value)} className={inputClase} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1.5 text-gray-700">
            <Clock3 className="w-4 h-4 inline mr-1 text-yellow-500" />Turno
          </label>
          <div className="flex gap-2 h-[50px]">
            {['A', 'B', 'C'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTurno(t)}
                className={`flex-1 rounded-xl text-sm font-bold border-2 transition ${turno === t ? 'bg-yellow-400 border-yellow-400 text-gray-900' : 'bg-gray-50 border-gray-200 text-gray-500'}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium mb-1.5 text-gray-700">
            <Gauge className="w-4 h-4 inline mr-1 text-yellow-500" />Horómetro inicial
          </label>
          <input type="number" value={inicial} readOnly className={`${inputClase} bg-gray-50 text-gray-500`} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1.5 text-gray-700">
            <Gauge className="w-4 h-4 inline mr-1 text-yellow-500" />Horómetro final *
          </label>
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            value={horometroFinal}
            onChange={(e) => setHorometroFinal(e.target.value)}
            placeholder={`Mayor a ${inicial}`}
            className={inputClase}
          />
        </div>
      </div>

      {horasTrabajadas > 0 && (
        <div className="rounded-xl p-3 flex items-center justify-between bg-yellow-50 border border-yellow-200">
          <span className="text-sm font-medium flex items-center gap-2 text-gray-900">
            <Clock3 className="w-4 h-4 text-yellow-500" />Horas trabajadas
          </span>
          <span className="text-lg font-bold font-mono text-gray-900">{Math.round(horasTrabajadas * 10) / 10} hrs</span>
        </div>
      )}

      <div className="rounded-xl p-4 bg-gray-50">
        <label className="block text-sm font-medium mb-3 text-gray-700">
          <Wind className="w-4 h-4 inline mr-1.5 text-yellow-500" />Condición del filtro de aire
        </label>
        <div className="flex gap-2">
          {OPCIONES_FILTRO.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setFiltroAire(filtroAire === o.value ? '' : o.value)}
              className="flex-1 py-2.5 rounded-xl text-xs font-semibold transition"
              style={{
                backgroundColor: filtroAire === o.value ? o.bgColor : '#FFFFFF',
                color: filtroAire === o.value ? o.color : '#757575',
                border: `2px solid ${filtroAire === o.value ? o.color : '#E0E0E0'}`,
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl p-4 bg-gray-50 space-y-3">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={tanqueoAplica}
            onChange={(e) => setTanqueoAplica(e.target.checked)}
            className="w-5 h-5 accent-yellow-400"
          />
          <span className="text-sm font-medium text-gray-700">
            <Droplets className="w-4 h-4 inline mr-1.5 text-yellow-500" />¿Tanqueó en este turno?
          </span>
        </label>
        {tanqueoAplica && (
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            value={galones}
            onChange={(e) => setGalones(e.target.value)}
            placeholder="Galones, ej: 50"
            className={`${inputClase} bg-white`}
          />
        )}
      </div>

      <button
        type="submit"
        disabled={guardando}
        className="w-full py-3.5 rounded-xl font-semibold text-base bg-gray-900 text-white hover:bg-gray-800 transition disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {guardando
          ? <><Loader2 className="w-5 h-5 animate-spin" />Guardando...</>
          : <><CheckCircle2 className="w-5 h-5" />Guardar turno</>}
      </button>
    </form>
  );
}
