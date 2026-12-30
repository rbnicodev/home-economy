// Definiciones de la sección 6 de la especificación. Funciones puras: estado + fecha de hoy.
import { diaDe, diasDelMes, diasEntre, finDeMes, mesDe, sumaDias, sumaMes } from '../lib/fechas'
import { r2, suma } from '../lib/dinero'
import { mesesLectivos, ocurrenciasPendientesDeCrear, ultimoMes, vecesAlAno } from './series'
import type { Categoria, Cuenta, Estado, Movimiento, Serie, Sobre } from './tipos'

const porOrden = <T extends { orden: number; nombre: string }>(a: T, b: T) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es')

export interface ResumenCategoria {
  categoria: Categoria; presupuesto: number | null; gastado: number; previsto: number; queda: number | null
  /** Lo que aún se reserva en la previsión de la cuenta (positivo). */
  reserva: number; cuentaReserva: string; liquidado: boolean
  ritmoGasto: number; ritmoMes: number; aviso: '' | 'ritmo' | 'excedido'
}
export interface ResumenCuenta { cuenta: Cuenta; hoy: number; inicioMes: number; actual: number; pendiente: number; proyectado: number; otrosMeses: number }
export interface ResumenMes {
  mes: string; ingresos: number; gastos: number; gastosPrevistosCategorias: number; ajustes: number; yaEnSaldoInicial: number
  liquidez: number; saldoCuentas: number; total: number; saldoAnterior: number; ahorro: number
}
export interface Evento { fecha: string; concepto: string; importe: number; mov?: Movimiento }

export class Calculo {
  readonly mesActual: string
  readonly cuentas: Cuenta[]
  readonly categorias: Categoria[]
  /** Movimientos vigentes, incluidos los fijos futuros que aún no están escritos en la hoja. */
  readonly movs: Movimiento[]
  readonly lectivos: number[]
  private porMes = new Map<string, Movimiento[]>()
  private memoCat = new Map<string, ResumenCategoria[]>()
  private memoCta = new Map<string, Map<string, { actual: number; pendiente: number }>>()

  constructor(readonly e: Estado, readonly hoy: string, hastaMes = sumaMes(mesDe(hoy), 12)) {
    this.mesActual = mesDe(hoy)
    this.lectivos = mesesLectivos(e)
    this.cuentas = Object.values(e.Cuentas).filter((c) => !c.borrado).sort(porOrden)
    this.categorias = Object.values(e.Categorias).filter((c) => !c.borrado).sort(porOrden)
    const reales = Object.values(e.Movimientos).filter((m) => !m.borrado && m.fecha && m.mes_presupuesto && m.importe != null && e.Cuentas[m.cuenta_id] && (m.tipo !== 'traspaso' || e.Cuentas[m.cuenta_destino_id]))
    this.movs = [...reales, ...ocurrenciasPendientesDeCrear(e, this.mesActual, hastaMes)].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creado_en.localeCompare(b.creado_en))
    for (const m of this.movs) {
      const l = this.porMes.get(m.mes_presupuesto)
      if (l) l.push(m); else this.porMes.set(m.mes_presupuesto, [m])
    }
  }

  delMes(mes: string) { return this.porMes.get(mes) ?? [] }
  cerrado(mes: string) { const c = this.e.Cierres[mes]; return c && !c.borrado ? c : null }

  /** Efecto de un movimiento en una cuenta. */
  efecto(m: Movimiento, cuentaId: string): number {
    if (m.tipo === 'traspaso') return (m.cuenta_destino_id === cuentaId ? Math.abs(m.importe) : 0) - (m.cuenta_id === cuentaId ? Math.abs(m.importe) : 0)
    return m.cuenta_id === cuentaId ? m.importe : 0
  }
  /** Lo pagado antes de la fecha del saldo inicial ya está incluido en ese saldo. */
  private cuentaPagado(m: Movimiento, c: Cuenta) { return !c.fecha_saldo_inicial || m.fecha >= c.fecha_saldo_inicial }

  /** Dinero que hay hoy en la cuenta: todo lo pagado, sea del mes de presupuesto que sea. */
  saldoHoy(c: Cuenta): number {
    return suma([c.saldo_inicial ?? 0, ...this.movs.filter((m) => m.estado === 'pagado' && this.cuentaPagado(m, c)).map((m) => this.efecto(m, c.id))])
  }

  categoriasMes(mes: string): ResumenCategoria[] {
    const memo = this.memoCat.get(mes)
    if (memo) return memo
    const movs = this.delMes(mes).filter((m) => m.tipo !== 'traspaso')
    const ritmoMes = mes < this.mesActual ? 1 : mes > this.mesActual ? 0 : diaDe(this.hoy) / diasDelMes(mes)
    const out = this.categorias.map((categoria): ResumenCategoria => {
      const pm = Object.values(this.e.PresupuestosMes).find((p) => !p.borrado && p.mes === mes && p.categoria_id === categoria.id)
      const propios = movs.filter((m) => m.categoria_id === categoria.id)
      const gastado = r2(-suma(propios.filter((m) => m.estado === 'pagado').map((m) => m.importe)))
      const previsto = r2(-suma(propios.filter((m) => m.estado === 'pendiente').map((m) => m.importe)))
      const presupuesto = pm ? pm.importe : categoria.activa ? categoria.presupuesto_habitual : null
      const queda = presupuesto == null ? null : r2(presupuesto - gastado)
      const liquidado = !!pm?.liquidado || mes < this.mesActual || !!this.cerrado(mes)
      const cuentaReserva = [pm?.cuenta_id, categoria.cuenta_defecto].find((id) => id && this.e.Cuentas[id]) ?? this.cuentas[0]?.id ?? ''
      const reserva = queda == null || liquidado || !cuentaReserva ? 0 : Math.max(0, r2(queda - Math.max(0, previsto)))
      const ritmoGasto = presupuesto ? gastado / presupuesto : gastado > 0 && presupuesto === 0 ? Infinity : 0
      const aviso = queda == null ? '' : queda < 0 ? 'excedido' : mes === this.mesActual && ritmoGasto > ritmoMes ? 'ritmo' : ''
      return { categoria, presupuesto, gastado, previsto, queda, reserva, cuentaReserva, liquidado: !!pm?.liquidado, ritmoGasto, ritmoMes, aviso }
    }).filter((c) => c.categoria.activa || c.gastado || c.previsto)
    this.memoCat.set(mes, out)
    return out
  }

  /** Saldos por cuenta encadenados por mes de presupuesto (§2.3). */
  private saldosMes(mes: string) {
    const memo = this.memoCta.get(mes)
    if (memo) return memo
    const out = new Map<string, { actual: number; pendiente: number }>()
    const meses = new Set<string>()
    for (let m = this.mesActual; m < mes; m = sumaMes(m, 1)) meses.add(m)
    const reservasPrevias = [...meses].flatMap((m) => this.categoriasMes(m))
    const reservas = this.categoriasMes(mes)
    for (const c of this.cuentas) {
      const actual = [c.saldo_inicial ?? 0]
      const pend: number[] = []
      for (const m of this.movs) {
        if (m.mes_presupuesto > mes) continue
        const x = this.efecto(m, c.id)
        if (!x) continue
        if (m.estado === 'pagado') { if (this.cuentaPagado(m, c)) actual.push(x) }
        else (m.mes_presupuesto < mes ? actual : pend).push(x)
      }
      for (const r of reservasPrevias) if (r.cuentaReserva === c.id) actual.push(-r.reserva)
      for (const r of reservas) if (r.cuentaReserva === c.id) pend.push(-r.reserva)
      out.set(c.id, { actual: suma(actual), pendiente: suma(pend) })
    }
    this.memoCta.set(mes, out)
    return out
  }

  cuentasMes(mes: string): ResumenCuenta[] {
    const s = this.saldosMes(mes), ant = this.saldosMes(sumaMes(mes, -1))
    return this.cuentas.map((cuenta) => {
      const { actual, pendiente } = s.get(cuenta.id)!
      const a = ant.get(cuenta.id)!
      const hoy = this.saldoHoy(cuenta)
      return { cuenta, hoy, inicioMes: r2(a.actual + a.pendiente), actual, pendiente, proyectado: r2(actual + pendiente), otrosMeses: r2(hoy - actual) }
    }).filter((x) => x.cuenta.activa || x.proyectado || x.hoy)
  }

  private totalMes(mes: string) { return suma([...this.saldosMes(mes).values()].flatMap((s) => [s.actual, s.pendiente])) }

  resumen(mes: string): ResumenMes {
    const movs = this.delMes(mes)
    const de = (t: string) => suma(movs.filter((m) => m.tipo === t).map((m) => m.importe))
    const reserva = suma(this.categoriasMes(mes).map((c) => c.reserva))
    const saldos = [...this.saldosMes(mes).values()]
    const liquidez = r2(suma(movs.filter((m) => m.estado === 'pendiente' && m.tipo !== 'traspaso').map((m) => m.importe)) - reserva)
    const saldoCuentas = suma(saldos.map((s) => s.actual))
    const saldoAnterior = this.totalMes(sumaMes(mes, -1))
    const ingresos = de('ingreso'), gastos = r2(de('gasto') - reserva), ajustes = de('ajuste')
    const total = r2(liquidez + saldoCuentas)
    const ahorro = r2(total - saldoAnterior)
    return { mes, ingresos, gastos, gastosPrevistosCategorias: reserva, ajustes, liquidez, saldoCuentas, total, saldoAnterior, ahorro, yaEnSaldoInicial: r2(ahorro - ingresos - gastos - ajustes) }
  }

  pendientes(mes: string) { return this.delMes(mes).filter((m) => m.estado === 'pendiente') }

  /** Saldo real día a día, con lo previsto en su fecha y el gasto de categorías repartido entre los días que quedan. */
  simula(cuentaId: string, desde: string, hasta: string): { fecha: string; saldo: number; real: boolean; eventos: Evento[] }[] {
    const c = this.e.Cuentas[cuentaId]
    if (!c) return []
    const eventos = new Map<string, Evento[]>()
    const mete = (f: string, ev: Evento) => { const l = eventos.get(f); if (l) l.push(ev); else eventos.set(f, [ev]) }
    for (const m of this.movs) {
      const importe = this.efecto(m, cuentaId)
      if (!importe) continue
      const ev = { fecha: m.fecha, concepto: m.concepto, importe, mov: m }
      if (m.estado === 'pagado') { if (this.cuentaPagado(m, c)) mete(m.fecha < this.hoy ? m.fecha : this.hoy, ev) }
      else mete(m.fecha > this.hoy ? m.fecha : this.hoy, ev)
    }
    for (let mes = this.mesActual; mes <= mesDe(hasta); mes = sumaMes(mes, 1)) {
      const ini = mes === this.mesActual ? this.hoy : `${mes}-01`
      const n = diasEntre(ini, finDeMes(mes)) + 1
      for (const k of this.categoriasMes(mes)) if (k.cuentaReserva === cuentaId && k.reserva) {
        let previo = 0
        for (let i = 1; i <= n; i++) {
          const acum = r2((k.reserva * i) / n)
          mete(sumaDias(ini, i - 1), { fecha: sumaDias(ini, i - 1), concepto: `${k.categoria.nombre} (reparto diario)`, importe: r2(previo - acum) })
          previo = acum
        }
      }
    }
    const inicio = [...eventos.keys()].reduce((a, b) => (a < b ? a : b), desde)
    let saldo = c.saldo_inicial ?? 0
    const out = []
    for (let f = inicio; f <= hasta; f = sumaDias(f, 1)) {
      const evs = eventos.get(f) ?? []
      saldo = suma([saldo, ...evs.map((x) => x.importe)])
      if (f >= desde) out.push({ fecha: f, saldo, real: f < this.hoy, eventos: evs })
    }
    return out
  }

  /** Primer día, de hoy a fin de mes, en que la cuenta quedaría en negativo. */
  descubierto(cuentaId: string, hasta: string) {
    return this.simula(cuentaId, this.hoy, hasta).find((d) => d.saldo < 0) ?? null
  }

  /**
   * Previsión de una cuenta para la calculadora de traspasos: saldo de hoy más lo pendiente hasta
   * `hasta`, sin contar lo que pertenece a presupuestos de meses posteriores (la próxima nómina).
   */
  prevision(cuentaId: string, hasta: string) {
    const c = this.e.Cuentas[cuentaId], tope = mesDe(hasta), completo = hasta === finDeMes(tope)
    const porMes = new Map<string, Evento[]>()
    const mete = (mes: string, ev: Evento) => { const l = porMes.get(mes); if (l) l.push(ev); else porMes.set(mes, [ev]) }
    for (const m of this.movs) {
      const importe = m.estado === 'pendiente' ? this.efecto(m, cuentaId) : 0
      if (!importe || m.mes_presupuesto > tope || (!completo && m.fecha > hasta)) continue
      mete(m.mes_presupuesto, { fecha: m.fecha, concepto: m.concepto, importe, mov: m })
    }
    for (let mes = this.mesActual; mes <= tope; mes = sumaMes(mes, 1)) {
      const ini = mes === this.mesActual ? this.hoy : `${mes}-01`
      const dias = diasEntre(ini, finDeMes(mes)) + 1
      const parte = mes < tope || completo ? 1 : Math.max(0, diasEntre(ini, hasta) + 1) / dias
      for (const k of this.categoriasMes(mes)) if (k.cuentaReserva === cuentaId && k.reserva) {
        const importe = r2(-k.reserva * parte)
        if (importe) mete(mes, { fecha: finDeMes(mes), concepto: `${k.categoria.nombre} (por gastar)`, importe })
      }
    }
    const meses = [...porMes].sort(([a], [b]) => a.localeCompare(b)).map(([mes, eventos]) => ({ mes, eventos, total: suma(eventos.map((x) => x.importe)) }))
    const hoy = this.saldoHoy(c)
    return { hoy, meses, final: suma([hoy, ...meses.map((m) => m.total)]) }
  }

  traspaso(origen: string, destino: string, hasta: string, colchon = 0) {
    const d = this.prevision(destino, hasta), o = this.prevision(origen, hasta)
    const necesario = Math.max(0, r2(colchon - d.final))
    return { destino: d, origen: o, necesario, finalDestino: r2(d.final + necesario), finalOrigen: r2(o.final - necesario) }
  }

  sobre(s: Sobre) {
    const movs = this.movs.filter((m) => m.sobre_id === s.id)
    const partidas = movs.filter((m) => m.estado === 'pagado'), reservas = movs.filter((m) => m.estado === 'pendiente')
    const gastado = r2(-suma(partidas.map((m) => m.importe)))
    const reservado = r2(-suma(reservas.map((m) => m.importe)))
    const resto = r2(s.importe_asignado - gastado)
    return { asignado: s.importe_asignado, gastado, resto, reservado, sinReservar: s.estado === 'abierto' ? r2(resto - reservado) : 0, partidas, reservas }
  }

  serieActiva(s: Serie) { const fin = ultimoMes(s, this.lectivos); return !s.borrado && (!fin || fin >= this.mesActual) }

  prorrateo() {
    const filas = Object.values(this.e.Series).filter((s) => s.tipo === 'gasto' && this.serieActiva(s)).map((serie) => ({
      serie, mensual: r2((Math.abs(serie.importe) * vecesAlAno(serie, this.lectivos)) / 12), veces: vecesAlAno(serie, this.lectivos), deuda: !!serie.deuda_id, fin: ultimoMes(serie, this.lectivos),
    })).sort((a, b) => b.mensual - a.mensual)
    const estructural = suma(filas.filter((f) => !f.deuda).map((f) => f.mensual)), deuda = suma(filas.filter((f) => f.deuda).map((f) => f.mensual))
    return { filas, estructural, deuda, total: r2(estructural + deuda) }
  }
}

export const etiquetaCuenta = (e: Estado, id: string) => e.Cuentas[id]?.nombre ?? id
