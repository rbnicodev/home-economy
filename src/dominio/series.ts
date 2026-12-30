import { diaDe, fechaEnMes, finDeMes, indiceMes, mesDe, mesDeIndice, sumaMes } from '../lib/fechas'
import { columnasDe } from '../datos/esquema'
import { valorVacio } from '../datos/filas'
import type { CambioFila, Estado, Fila, Movimiento, Serie, TablaDatos } from './tipos'

const PASO: Record<string, number> = { mensual: 1, bimensual: 2, trimestral: 3, semestral: 6, anual: 12 }

const listaMeses = (t: string) => t.split(/[^\d]+/).map(Number).filter((n) => n >= 1 && n <= 12)
export const mesesLectivos = (e: Estado) => listaMeses(e.Config.meses_lectivos?.valor ?? '')

function mesesDeSerie(s: Serie, lectivos: number[]): number[] {
  const propios = listaMeses(s.meses)
  return s.patron === 'lectivo' && !propios.length ? lectivos : propios
}

/** ¿Toca este mes según el patrón, sin mirar inicio ni fin? */
function toca(s: Serie, i: number, lectivos: number[]): boolean {
  const paso = PASO[s.patron]
  return paso ? (i - indiceMes(mesDe(s.fecha_inicio))) % paso === 0 : mesesDeSerie(s, lectivos).includes((i % 12) + 1)
}

export interface Ocurrencia { periodo: string; numero: number; importe: number; ultima: boolean }

const TOPE = 12 * 60

/** Ocurrencias de la serie en [desde, hasta], por mes de cargo. */
export function ocurrencias(s: Serie, desde: string, hasta: string, lectivos: number[]): Ocurrencia[] {
  if (!s.fecha_inicio) return []
  const ini = indiceMes(mesDe(s.fecha_inicio))
  const fin = s.fecha_fin ? indiceMes(mesDe(s.fecha_fin)) : Infinity
  const d = indiceMes(desde), h = Math.min(indiceMes(hasta), fin)
  const sig = (i: number): number | null => {
    for (let k = i; k <= Math.min(fin, i + 12); k++) if (toca(s, k, lectivos)) return k
    return null
  }
  const out: Ocurrencia[] = []
  let n = 1
  for (let i = sig(ini); i !== null && i <= h && i - ini < TOPE; n++) {
    if (s.num_cuotas && n > s.num_cuotas) break
    const otro = sig(i + 1)
    const ultima = otro === null || n === s.num_cuotas
    if (i >= d) out.push({ periodo: mesDeIndice(i), numero: n, ultima, importe: ultima && s.importe_ultima_cuota != null ? s.importe_ultima_cuota : s.importe })
    i = otro
  }
  return out
}

/** Mes de la última ocurrencia, o null si no caduca. */
export function ultimoMes(s: Serie, lectivos: number[]): string | null {
  if (!s.fecha_fin && !s.num_cuotas) return null
  const inicio = mesDe(s.fecha_inicio)
  return ocurrencias(s, inicio, s.fecha_fin ? mesDe(s.fecha_fin) : sumaMes(inicio, TOPE), lectivos).at(-1)?.periodo ?? inicio
}

export function vecesAlAno(s: Serie, lectivos: number[]): number {
  return PASO[s.patron] ? 12 / PASO[s.patron] : new Set(mesesDeSerie(s, lectivos)).size
}

export function describePatron(s: Serie, lectivos: number[]): string {
  const nombres = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  const t: Record<string, string> = { mensual: 'cada mes', bimensual: 'cada 2 meses', trimestral: 'cada 3 meses', semestral: 'cada 6 meses', anual: 'una vez al año', lectivo: 'meses lectivos' }
  return t[s.patron] ?? mesesDeSerie(s, lectivos).map((m) => nombres[m - 1]).join(', ')
}

export const filaNueva = <T = Fila>(tabla: TablaDatos, datos: Partial<T>): T => {
  const f: Fila = {}
  for (const c of columnasDe(tabla)) f[c.nombre] = valorVacio(c)
  return Object.assign(f, { version: 1 }, datos) as T
}

export const idOcurrencia = (serieId: string, periodo: string) => `${serieId}_${periodo}`

/** Movimiento previsto que genera la serie en un mes. Su id es fijo: dos móviles no lo duplican. */
export function movimientoDe(e: Estado, s: Serie, o: Ocurrencia): Movimiento {
  const fecha = fechaEnMes(o.periodo, s.dia_mes)
  const inicial = e.Cuentas[s.cuenta_id]?.fecha_saldo_inicial
  return filaNueva<Movimiento>('Movimientos', {
    id: idOcurrencia(s.id, o.periodo), fecha, mes_presupuesto: sumaMes(o.periodo, s.desfase_mes_presupuesto || 0), concepto: s.concepto, tipo: s.tipo,
    cuenta_id: s.cuenta_id, categoria_id: s.categoria_id, serie_id: s.id, deuda_id: s.deuda_id, periodo: o.periodo, importe: o.importe,
    // Lo anterior a la fecha del saldo inicial ya está dentro de ese saldo.
    estado: inicial && fecha < inicial ? 'pagado' : 'pendiente', es_estimado: s.importe_estimado, origen_dato: 'app',
  })
}

export const periodoDe = (m: Movimiento, s?: Serie) => m.periodo || sumaMes(m.mes_presupuesto || mesDe(m.fecha), -(s?.desfase_mes_presupuesto || 0))

const clavesExistentes = (e: Estado) =>
  new Set(Object.values(e.Movimientos).filter((m) => m.serie_id).flatMap((m) => [m.id, idOcurrencia(m.serie_id, periodoDe(m, e.Series[m.serie_id]))]))

/** Ocurrencias que aún no tienen fila, desde el mes en curso hasta `hasta`. */
export function ocurrenciasPendientesDeCrear(e: Estado, mesActual: string, hasta: string): Movimiento[] {
  const lectivos = mesesLectivos(e)
  const hay = clavesExistentes(e)
  const out: Movimiento[] = []
  for (const s of Object.values(e.Series)) {
    if (s.borrado || !e.Cuentas[s.cuenta_id]) continue
    const desfase = s.desfase_mes_presupuesto || 0
    for (const o of ocurrencias(s, sumaMes(mesActual, -desfase), sumaMes(hasta, -desfase), lectivos))
      if (!hay.has(idOcurrencia(s.id, o.periodo))) out.push(movimientoDe(e, s, o))
  }
  return out.filter((m) => { const c = e.Cierres[m.mes_presupuesto]; return !c || c.borrado })
}

const GENERADOS = ['fecha', 'mes_presupuesto', 'concepto', 'tipo', 'cuenta_id', 'categoria_id', 'deuda_id', 'importe', 'es_estimado', 'estado'] as const

/**
 * Aplica a los movimientos ya escritos un cambio de serie desde `desde` (incluido).
 * Lo pagado no se toca, y se conservan los campos que se hubieran editado a mano en un mes.
 */
export function propagaSerie(e: Estado, vieja: Serie, nueva: Serie, desde: string): CambioFila[] {
  const lectivos = mesesLectivos(e)
  const hasta = sumaMes(Object.values(e.Movimientos).filter((m) => m.serie_id === vieja.id).map((m) => periodoDe(m, vieja)).reduce((a, b) => (a > b ? a : b), desde), 1)
  const mapa = (s: Serie) => new Map(s.borrado ? [] : ocurrencias(s, desde, hasta, lectivos).map((o) => [o.periodo, movimientoDe(e, s, o)]))
  const antes = mapa(vieja), ahora = mapa(nueva)
  const out: CambioFila[] = []
  for (const m of Object.values(e.Movimientos)) {
    if (m.serie_id !== vieja.id) continue
    const p = periodoDe(m, vieja)
    const cierre = e.Cierres[m.mes_presupuesto]
    if (p < desde || m.estado === 'pagado' || (cierre && !cierre.borrado)) continue
    const a = antes.get(p), n = ahora.get(p)
    let r: Movimiento = m
    if (m.borrado) { if (!a && n) r = { ...m, ...n, version: m.version, notas: m.notas, creado_en: m.creado_en } }
    else if (!n) r = { ...m, borrado: true }
    else {
      const cambios: Record<string, unknown> = {}
      for (const k of GENERADOS) if (!a || m[k] === a[k]) cambios[k] = n[k]
      r = { ...m, ...cambios }
    }
    if (JSON.stringify(r) !== JSON.stringify(m)) out.push({ tabla: 'Movimientos', id: m.id, antes: m as unknown as Fila, despues: r as unknown as Fila })
  }
  return out
}

/** Serie resultante de caducar en un mes (último mes incluido). */
export const caducaEn = (s: Serie, mes: string): Serie => ({ ...s, fecha_fin: finDeMes(mes), num_cuotas: null })
/** Al cambiar el día habitual, el inicio conserva su mes. */
export const conDia = (s: Serie, dia: number): Serie => ({ ...s, dia_mes: dia, fecha_inicio: s.fecha_inicio && diaDe(s.fecha_inicio) !== dia ? fechaEnMes(mesDe(s.fecha_inicio), dia) : s.fecha_inicio })
