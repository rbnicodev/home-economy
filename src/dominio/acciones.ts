// Operaciones de la app: cada una devuelve las filas que cambian, listas para guardarse juntas.
import { finDeMes, mesDe, sumaMes, fechaCorta } from '../lib/fechas'
import { eurSigno, r2, suma } from '../lib/dinero'
import { slug, uuid } from '../lib/texto'
import { Calculo } from './calculos'
import { caducaEn, filaNueva, mesesLectivos, movimientoDe, ocurrencias, ocurrenciasPendientesDeCrear, periodoDe, propagaSerie } from './series'
import type { Cambio, CambioFila, Categoria, Cierre, Cuenta, Deuda, Estado, Fila, FilaConfig, Movimiento, PresupuestoMes, Serie, Sobre, TablaDatos } from './tipos'

type Entidad = { id: string }
/** Alta o modificación de una fila. */
export function pon<T extends Entidad>(e: Estado, tabla: TablaDatos, fila: T): CambioFila {
  const antes = (e[tabla] as unknown as Record<string, Fila>)[fila.id] ?? null
  return { tabla, id: fila.id, antes, despues: fila as unknown as Fila }
}
export function ponConfig(e: Estado, clave: string, valor: string, descripcion = ''): CambioFila {
  const antes = e.Config[clave] as FilaConfig | undefined
  return { tabla: 'Config', id: clave, antes: (antes as unknown as Fila) ?? null, despues: { clave, valor, descripcion: antes?.descripcion || descripcion } }
}

/** Une varios cambios sobre la misma fila y descarta los que no cambian nada. */
export function junta(filas: CambioFila[]): CambioFila[] {
  const m = new Map<string, CambioFila>()
  for (const f of filas) {
    const k = f.tabla + '|' + f.id, previo = m.get(k)
    m.set(k, previo ? { ...f, antes: previo.antes } : f)
  }
  return [...m.values()].filter((f) => !f.antes || JSON.stringify(f.antes) !== JSON.stringify(f.despues))
}

/** Estado resultante de aplicar unas filas (no modifica el original). */
export function conCambios(e: Estado, filas: CambioFila[]): Estado {
  const r = { ...e } as unknown as Record<string, Record<string, Fila>>
  const copiadas = new Set<string>()
  for (const f of filas) {
    if (!copiadas.has(f.tabla)) { r[f.tabla] = { ...r[f.tabla] }; copiadas.add(f.tabla) }
    if (f.soloSiFalta && r[f.tabla][f.id]) continue
    r[f.tabla][f.id] = f.despues
  }
  return r as unknown as Estado
}

export const deshacer = (filas: CambioFila[]): CambioFila[] =>
  filas.map((f) => ({ tabla: f.tabla, id: f.id, antes: f.despues, despues: f.antes ? { ...f.antes, version: f.despues.version } : { ...f.despues, borrado: true } }))

export function nuevoCambio(etiqueta: string, filas: CambioFila[], ahora: string, resumido = false): Cambio {
  return {
    id: uuid(), etiqueta, fecha: ahora, resumido,
    filas: junta(filas).map((f) => {
      if (f.tabla === 'Config') return f
      const despues: Fila = { ...f.despues, modificado_en: ahora, version: f.antes ? Number(f.antes.version || 0) + 1 : 1 }
      if (f.tabla === 'Movimientos' && !f.antes) despues.creado_en ||= ahora
      return { ...f, despues }
    }),
  }
}

// ---------- Movimientos ----------

export const movimientoNuevo = (d: Partial<Movimiento>): Movimiento => {
  const m = filaNueva<Movimiento>('Movimientos', { id: uuid(), tipo: 'gasto', estado: 'pagado', origen_dato: 'app', importe: 0, ...d })
  if (!m.mes_presupuesto) m.mes_presupuesto = mesDe(m.fecha)
  return m
}

const PREFIJO_RESERVA = 'reserva_'
const idReserva = (sobreId: string, cuentaId: string) => `${PREFIJO_RESERVA}${sobreId}_${cuentaId}`
export const esReserva = (m: Movimiento) => m.id.startsWith(PREFIJO_RESERVA)

/** Guarda movimientos y, si tocan un sobre o el capital de una deuda, ajusta sus reservas y su capital. */
export function guardaMovimientos(e: Estado, movs: Movimiento[]): CambioFila[] {
  let filas = movs.map((m) => pon(e, 'Movimientos', m))
  for (const m of movs) {
    const a = e.Movimientos[m.id] as Movimiento | undefined
    // Amortizaciones: el capital baja cuando se pagan, no cuando se planean.
    const pagado = (x?: Movimiento) => (x && x.deuda_id && !x.serie_id && !x.borrado && x.estado === 'pagado' ? -x.importe : 0)
    const dif = r2(pagado(m) - pagado(a))
    const est = conCambios(e, filas)
    const d = est.Deudas[m.deuda_id || a?.deuda_id || '']
    if (dif && d?.capital_pendiente != null) filas = [...filas, pon(est, 'Deudas', { ...d, capital_pendiente: Math.max(0, r2(d.capital_pendiente - dif)) })]
    for (const id of new Set([m.sobre_id, a?.sobre_id])) if (id) filas = [...filas, ...cuadraReservas(conCambios(e, filas), id, m.cuenta_id)]
  }
  return junta(reancla(e, filas))
}

/** Los cambios calculados sobre estados intermedios se refieren siempre al estado original. */
const reancla = (e: Estado, filas: CambioFila[]) =>
  filas.map((f) => ({ ...f, antes: (e[f.tabla] as unknown as Record<string, Fila>)[f.id] ?? null }))

export const borraMovimiento = (e: Estado, m: Movimiento) => guardaMovimientos(e, [{ ...m, borrado: true }])
export const alternaEstado = (e: Estado, m: Movimiento) =>
  guardaMovimientos(e, [{ ...m, estado: m.estado === 'pagado' ? 'pendiente' : 'pagado', es_estimado: m.estado === 'pagado' ? m.es_estimado : false }])

/** Movimiento con la misma cuenta, fecha e importe (para avisar, nunca para impedir). */
export const parecido = (c: Calculo, m: Movimiento) =>
  c.movs.find((x) => x.id !== m.id && x.cuenta_id === m.cuenta_id && x.fecha === m.fecha && x.importe === m.importe && x.tipo === m.tipo)

// ---------- Sobres ----------

/** Reduce las filas «Reserva» para que lo apartado nunca supere lo que queda en el sobre. */
export function cuadraReservas(e: Estado, sobreId: string, preferida = ''): CambioFila[] {
  const s = e.Sobres[sobreId]
  if (!s) return []
  const movs = Object.values(e.Movimientos).filter((m) => m.sobre_id === sobreId && !m.borrado)
  const gastado = -suma(movs.filter((m) => m.estado === 'pagado').map((m) => m.importe))
  const pendientes = movs.filter((m) => m.estado === 'pendiente')
  const resto = s.borrado || s.estado === 'cerrado' ? 0 : Math.max(0, r2(s.importe_asignado - gastado))
  let sobra = r2(-suma(pendientes.map((m) => m.importe)) - resto)
  const out: CambioFila[] = []
  const reservas = pendientes.filter(esReserva).sort((a, b) => Number(b.cuenta_id === preferida) - Number(a.cuenta_id === preferida) || a.importe - b.importe)
  for (const m of reservas) {
    if (sobra <= 0) break
    const quita = Math.min(sobra, -m.importe)
    sobra = r2(sobra - quita)
    const importe = r2(m.importe + quita)
    out.push(pon(e, 'Movimientos', { ...m, importe, borrado: importe === 0 }))
  }
  return out
}

/** Guarda el sobre y aparta en cada cuenta el importe indicado. */
export function guardaSobre(e: Estado, s: Sobre, reparto: Record<string, number>, hoy: string): CambioFila[] {
  const filas = [pon(e, 'Sobres', s)]
  const fecha = s.fecha_objetivo || finDeMes(mesDe(hoy))
  const cuentas = new Set([...Object.keys(reparto), ...Object.values(e.Movimientos).filter((m) => m.sobre_id === s.id && esReserva(m)).map((m) => m.cuenta_id)])
  for (const cuenta_id of cuentas) {
    const id = idReserva(s.id, cuenta_id), a = e.Movimientos[id], importe = r2(-(reparto[cuenta_id] ?? 0))
    if (!a && !importe) continue
    filas.push(pon(e, 'Movimientos', { ...(a ?? movimientoNuevo({ id, cuenta_id, sobre_id: s.id, fecha })), concepto: `Reserva ${s.nombre}`, estado: 'pendiente', fecha, mes_presupuesto: mesDe(fecha), importe, borrado: !importe }))
  }
  return junta(filas)
}

const repartoActual = (e: Estado, sobreId: string) =>
  Object.fromEntries(Object.values(e.Movimientos).filter((m) => m.sobre_id === sobreId && esReserva(m) && !m.borrado).map((m) => [m.cuenta_id, -m.importe]))

const anota = (notas: string, linea: string) => (notas ? notas + '\n' : '') + linea

/** Aumenta (o reduce, con importe negativo) un sobre, financiándolo si se quiere con una categoría del mes. */
export function ajustaSobre(e: Estado, c: Calculo, s: Sobre, importe: number, cuentaId: string, desde: { categoriaId: string; mes: string } | null): CambioFila[] {
  const cat = desde && e.Categorias[desde.categoriaId]
  const nuevo: Sobre = {
    ...s, importe_asignado: r2(s.importe_asignado + importe),
    notas: anota(s.notas, `${fechaCorta(c.hoy)}: ${eurSigno(importe)}${cat ? ` ${importe > 0 ? 'desde' : 'hacia'} ${cat.nombre} (${desde.mes})` : ''}`),
  }
  const reparto: Record<string, number> = repartoActual(e, s.id)
  if (importe > 0) reparto[cuentaId] = r2((reparto[cuentaId] ?? 0) + importe)
  let filas = guardaSobre(e, nuevo, reparto, c.hoy)
  if (importe < 0) filas = [...filas, ...cuadraReservas(conCambios(e, filas), s.id, cuentaId)]
  if (cat) filas.push(cambiaPresupuesto(e, c, cat.id, desde.mes, -importe))
  return junta(reancla(e, filas))
}

/** Suma `dif` al presupuesto de una categoría en un mes. */
export function cambiaPresupuesto(e: Estado, c: Calculo, categoriaId: string, mes: string, dif: number): CambioFila {
  const p = presupuestoDe(e, categoriaId, mes), actual = c.categoriasMes(mes).find((x) => x.categoria.id === categoriaId)?.presupuesto ?? 0
  return pon(e, 'PresupuestosMes', { ...p, importe: Math.max(0, r2(actual + dif)) })
}

/** Fila de presupuesto de un mes; si no existe, una nueva con el importe habitual. */
export function presupuestoDe(e: Estado, categoriaId: string, mes: string): PresupuestoMes {
  const cat = e.Categorias[categoriaId]
  return Object.values(e.PresupuestosMes).find((p) => p.mes === mes && p.categoria_id === categoriaId && !p.borrado)
    ?? filaNueva<PresupuestoMes>('PresupuestosMes', { ...e.PresupuestosMes[`${mes}_${categoriaId}`], id: `${mes}_${categoriaId}`, mes, categoria_id: categoriaId, importe: cat?.presupuesto_habitual ?? 0, cuenta_id: cat?.cuenta_defecto ?? '', borrado: false })
}

export function cierraSobre(e: Estado, c: Calculo, s: Sobre, resto: { modo: 'liberar' } | { modo: 'categoria'; categoriaId: string } | { modo: 'gastado'; cuentaId: string }): CambioFila[] {
  const queda = c.sobre(s).resto
  let filas: CambioFila[] = []
  if (queda > 0 && resto.modo === 'categoria') filas.push(cambiaPresupuesto(e, c, resto.categoriaId, c.mesActual, queda))
  if (queda > 0 && resto.modo === 'gastado') filas.push(pon(e, 'Movimientos', movimientoNuevo({ fecha: c.hoy, concepto: `Resto de ${s.nombre}`, cuenta_id: resto.cuentaId, sobre_id: s.id, importe: -queda })))
  const destino = resto.modo === 'categoria' ? `a ${e.Categorias[resto.categoriaId]?.nombre}` : resto.modo === 'gastado' ? 'dado por gastado' : 'devuelto a las cuentas'
  filas.push(pon(e, 'Sobres', { ...s, estado: 'cerrado' as const, notas: queda > 0 ? anota(s.notas, `${fechaCorta(c.hoy)}: cerrado; resto de ${eurSigno(queda).slice(1)} ${destino}`) : s.notas }))
  filas = [...filas, ...cuadraReservas(conCambios(e, filas), s.id)]
  return junta(reancla(e, filas))
}

// ---------- Series ----------

/** Guarda una serie y crea o corrige sus movimientos desde el mes `desde`. */
export function guardaSerie(e: Estado, s: Serie, desde: string, hoy: string): CambioFila[] {
  const vieja = e.Series[s.id]
  const filas = [pon(e, 'Series', s)]
  // Antes de cambiarla, los meses previos a `desde` se dejan escritos como estaban.
  if (vieja) {
    const previas = ocurrenciasPendientesDeCrear({ ...e, Series: { [s.id]: vieja } }, mesDe(hoy), sumaMes(desde, 1)).filter((m) => m.periodo < desde)
    filas.push(...previas.map((m) => pon(e, 'Movimientos', m)), ...propagaSerie(e, vieja, s, desde))
  }
  const despues = conCambios(e, filas)
  filas.push(...ocurrenciasPendientesDeCrear({ ...despues, Series: { [s.id]: s } }, mesDe(hoy), horizonte(e, hoy)).map((m) => pon(e, 'Movimientos', m)))
  const d = Object.values(e.Deudas).find((x) => x.serie_id === s.id && !x.borrado)
  if (vieja && d) {
    const fin = s.fecha_fin && !s.num_cuotas ? s.fecha_fin : d.fecha_fin
    filas.push(pon(e, 'Deudas', { ...d, cuenta_id: s.cuenta_id, cuota: Math.abs(s.importe), dia_mes: s.dia_mes, fecha_fin: fin }))
  }
  return junta(filas)
}

/** Aplica los datos de la serie solo a un mes. */
export function serieSoloMes(e: Estado, s: Serie, mes: string): CambioFila[] {
  const vieja = e.Series[s.id]
  const m = Object.values(e.Movimientos).find((x) => x.serie_id === s.id && x.periodo === mes && !x.borrado)
  const o = ocurrencias(vieja, mes, mes, mesesLectivos(e))[0]
  const base = m ?? (o && movimientoDe(e, vieja, o))
  if (!base) return []
  const n = movimientoDe(e, s, { periodo: mes, numero: 0, ultima: false, importe: s.importe })
  return guardaMovimientos(e, [{ ...base, fecha: n.fecha, concepto: n.concepto, cuenta_id: n.cuenta_id, categoria_id: n.categoria_id, importe: n.importe, es_estimado: n.es_estimado }])
}

export const horizonte = (e: Estado, hoy: string) => sumaMes(mesDe(hoy), Math.min(36, Math.max(1, Number(e.Config.horizonte_meses?.valor) || 12)))

// ---------- Deudas ----------

export function guardaDeuda(e: Estado, d: Deuda, s: Serie, hoy: string): CambioFila[] {
  const serie = { ...s, deuda_id: d.id }
  const filas = guardaSerie(e, serie, mesDe(hoy), hoy).filter((f) => f.tabla !== 'Deudas')
  return junta([...filas, pon(e, 'Deudas', { ...d, serie_id: s.id, cuota: Math.abs(s.importe), cuenta_id: s.cuenta_id, dia_mes: s.dia_mes, fecha_fin: s.fecha_fin })])
}

export interface Amortizacion { importe: number; fecha: string; cuentaId: string; pagada: boolean; cuotas: { modo: 'igual' } | { modo: 'cancelar' } | { modo: 'cuota'; importe: number } | { modo: 'plazo'; mes: string } }

export function amortiza(e: Estado, d: Deuda, a: Amortizacion, hoy: string): CambioFila[] {
  const m = movimientoNuevo({ fecha: a.fecha, concepto: `${a.cuotas.modo === 'cancelar' ? 'Cancelación' : 'Amortización'} ${d.nombre}`, cuenta_id: a.cuentaId, deuda_id: d.id, importe: -Math.abs(a.importe), estado: a.pagada ? 'pagado' : 'pendiente' })
  const filas = guardaMovimientos(e, [m])
  const s = e.Series[d.serie_id], mes = mesDe(a.fecha)
  if (!s || a.cuotas.modo === 'igual') return filas
  // Las cuotas cambian desde la primera posterior a la amortización.
  const esteMes = Object.values(e.Movimientos).find((x) => x.serie_id === s.id && x.periodo === mes)
  const desde = esteMes ? (esteMes.fecha > a.fecha && esteMes.estado === 'pendiente' ? mes : sumaMes(mes, 1)) : s.dia_mes > Number(a.fecha.slice(8)) ? mes : sumaMes(mes, 1)
  const nueva: Serie = a.cuotas.modo === 'cancelar' ? { ...caducaEn(s, sumaMes(desde, -1)), importe_ultima_cuota: null }
    : a.cuotas.modo === 'plazo' ? { ...caducaEn(s, a.cuotas.mes), importe_ultima_cuota: null } : { ...s, importe: -Math.abs(a.cuotas.importe) }
  const est = conCambios(e, filas)
  return junta(reancla(e, [...filas, ...guardaSerie(est, nueva, desde, hoy)]))
}

// ---------- Presupuestos, cuentas ----------

export function guardaCategoria(e: Estado, k: Categoria, mesActual: string): CambioFila[] {
  const vieja = e.Categorias[k.id], filas = [pon(e, 'Categorias', k)]
  // El mes en curso sigue al habitual salvo que se hubiera cambiado aparte.
  const p = Object.values(e.PresupuestosMes).find((x) => x.mes === mesActual && x.categoria_id === k.id && !x.borrado)
  if (vieja && p && p.importe === vieja.presupuesto_habitual && k.presupuesto_habitual != null)
    filas.push(pon(e, 'PresupuestosMes', { ...p, importe: k.presupuesto_habitual, cuenta_id: p.cuenta_id === vieja.cuenta_defecto ? k.cuenta_defecto : p.cuenta_id }))
  return junta(filas)
}

export function idLibre(e: Estado, tabla: 'Cuentas' | 'Categorias', nombre: string): string {
  const base = slug(nombre)
  let id = base
  for (let n = 2; e[tabla][id]; n++) id = `${base}-${n}`
  return id
}

export const ajusteCuadre = (cuenta: Cuenta, dif: number, hoy: string, categoriaId = ''): Movimiento =>
  movimientoNuevo({ fecha: hoy, concepto: 'AJUSTE', tipo: 'ajuste', cuenta_id: cuenta.id, categoria_id: categoriaId, importe: r2(dif) })

// ---------- Cierre de mes ----------

export function cierraMes(e: Estado, hoy: string, mes: string, pasarPendientes: boolean, ahora: string): CambioFila[] {
  let filas: CambioFila[] = []
  if (pasarPendientes) filas = guardaMovimientos(e, new Calculo(e, hoy).pendientes(mes).map((m) => ({ ...m, periodo: m.serie_id ? periodoDe(m, e.Series[m.serie_id]) : '', mes_presupuesto: sumaMes(mes, 1) })))
  const est = conCambios(e, filas), previo = e.Cierres[mes]
  // Con la fila de cierre ya puesta, lo que quedara de las categorías deja de reservarse.
  const marca = filaNueva<Cierre>('Cierres', { ...previo, id: mes, cerrado_en: ahora, borrado: false })
  const c = new Calculo({ ...est, Cierres: { ...est.Cierres, [mes]: marca } }, hoy)
  const r = c.resumen(mes)
  const detalle = JSON.stringify({
    cuentas: c.cuentasMes(mes).map((x) => ({ cuenta: x.cuenta.nombre, final: x.proyectado })),
    categorias: c.categoriasMes(mes).map((x) => ({ categoria: x.categoria.nombre, gastado: x.gastado, presupuesto: x.presupuesto })),
  })
  filas.push(pon(e, 'Cierres', { ...marca, total: r.total, ingresos: r.ingresos, gastos: r.gastos, ajustes: r.ajustes, ahorro: r.ahorro, liquidez: r.liquidez, detalle }))
  return junta(reancla(e, filas))
}

/** ¿Alguno de estos cambios altera un mes ya cerrado? */
export function mesesCerradosAfectados(e: Estado, filas: CambioFila[]): string[] {
  const meses = new Set<string>()
  for (const f of filas) if (f.tabla === 'Movimientos' || f.tabla === 'PresupuestosMes') for (const x of [f.antes, f.despues]) {
    const m = String(x?.mes_presupuesto ?? x?.mes ?? '')
    if (e.Cierres[m] && !e.Cierres[m].borrado) meses.add(m)
  }
  return [...meses].sort()
}

// ---------- Mantenimiento automático ----------

/** Lo que la app escribe sola tras leer: fijos hasta el horizonte, presupuestos del mes y reservas de sobres. */
export function mantenimiento(e: Estado, hoy: string): CambioFila[] {
  const mes = mesDe(hoy)
  const filas: CambioFila[] = ocurrenciasPendientesDeCrear(e, mes, horizonte(e, hoy)).map((m) => ({ ...pon(e, 'Movimientos', m), soloSiFalta: true }))
  // El presupuesto del mes en curso queda escrito: cambiar el habitual no altera el pasado.
  if (!e.Cierres[mes] || e.Cierres[mes].borrado) for (const k of Object.values(e.Categorias)) {
    if (k.borrado || !k.activa || k.presupuesto_habitual == null) continue
    const p = presupuestoDe(e, k.id, mes)
    if (!e.PresupuestosMes[p.id]) filas.push({ ...pon(e, 'PresupuestosMes', p), soloSiFalta: true })
  }
  for (const s of Object.values(e.Sobres)) if (!s.borrado) {
    const ultimo = Object.values(e.Movimientos).filter((m) => m.sobre_id === s.id && m.estado === 'pagado' && !m.borrado).sort((a, b) => b.fecha.localeCompare(a.fecha))[0]
    filas.push(...cuadraReservas(e, s.id, ultimo?.cuenta_id))
  }
  return filas
}
