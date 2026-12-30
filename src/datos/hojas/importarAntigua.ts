// Importación opcional de las pestañas mensuales antiguas «Pres.AAMM». Solo las lee; nunca las modifica.
// Mapa: fijos B:F, variables H:L, detalle N:R, resumen Y:AB, cuentas AD:AG.
import { diaDe, diasEntre, fechaEnMes, finDeMes, indiceMes, mesDe, nombreMes, sumaMes } from '../../lib/fechas'
import { r2, suma } from '../../lib/dinero'
import { plano, slug } from '../../lib/texto'
import { Calculo } from '../../dominio/calculos'
import { conCambios, junta, pon } from '../../dominio/acciones'
import { filaNueva } from '../../dominio/series'
import type { CambioFila, Categoria, Cuenta, Estado, Movimiento, PresupuestoMes, Serie } from '../../dominio/tipos'
import { lee, vacia, type Celda } from './codec'
import type { ApiHojas } from './api'
import { rango } from './estructura'

interface Linea { n: number; cuenta: string; destino: string; fecha: string; concepto: string; importe: number; pagado: boolean }
export interface MesAntiguo {
  mes: string; fijos: Linea[]; variables: Linea[]; detalle: Linea[]
  cuentas: { nombre: string; actual: number; final: number }[]
  categorias: { nombre: string; presupuesto: number | null; gastado: number }[]
  total: number | null; liquidez: number | null
}

const fecha = (v: Celda) => lee({ nombre: '', tipo: 'fecha', desc: '' }, v) as string
const dinero = (v: Celda) => (vacia(v) ? null : (lee({ nombre: '', tipo: 'dinero', desc: '' }, v) as number | null))
const txt = (v: Celda) => String(v ?? '').trim()

export const mesDePestana = (t: string) => `20${t.slice(5, 7)}-${t.slice(7, 9)}`

export function leeMesAntiguo(titulo: string, celdas: Celda[][]): MesAntiguo {
  const mes = mesDePestana(titulo)
  const cab = celdas.findIndex((f) => plano(txt(f[1])) === 'pago')
  if (cab < 0) throw new Error(`No encuentro la cabecera «Pago» en ${titulo}.`)
  const m: MesAntiguo = { mes, fijos: [], variables: [], detalle: [], cuentas: [], categorias: [], total: null, liquidez: null }
  const aFecha = (v: Celda) => { const n = Number(v); return fecha(v) || fechaEnMes(mes, n >= 1 && n <= 31 ? n : 1) }
  let enCategorias = false
  celdas.forEach((f, n) => {
    const y = plano(txt(f[24])), z = dinero(f[25])
    if (y === 'liquidez') m.liquidez = z
    else if (y === 'saldo anterior') enCategorias = true
    else if (y === 'total') { m.total = z; enCategorias = false }
    else if (enCategorias && y) m.categorias.push({ nombre: txt(f[24]), presupuesto: dinero(f[26]), gastado: Math.abs(dinero(f[27]) ?? 0) })
    const actual = dinero(f[30])
    if (txt(f[29]) && actual !== null && !['total', 'balance', 'cuenta'].includes(plano(txt(f[29])))) m.cuentas.push({ nombre: txt(f[29]), actual, final: dinero(f[32]) ?? actual })
    if (n <= cab) return
    for (const [bloque, i] of [[m.fijos, 1], [m.variables, 7]] as const) {
      const importe = dinero(f[i + 3])
      if (txt(f[i]) && txt(f[i + 2]) && importe !== null) bloque.push({ n: n + 1, cuenta: txt(f[i]), destino: '', fecha: aFecha(f[i + 1]), concepto: txt(f[i + 2]), importe, pagado: txt(f[i + 4]).startsWith('✅') })
    }
    const importe = dinero(f[17])
    if (txt(f[13]) && importe !== null) m.detalle.push({ n: n + 1, cuenta: txt(f[13]), destino: txt(f[14]), fecha: aFecha(f[15]), concepto: txt(f[16]) || txt(f[14]), importe, pagado: true })
  })
  return m
}

export async function leeAntiguas(api: ApiHojas, id: string, titulos: string[]): Promise<MesAntiguo[]> {
  const v = await api.leer(id, titulos.map((t) => rango(t, 'A1:AG400')))
  return titulos.map((t, i) => leeMesAntiguo(t, v[i])).sort((a, b) => a.mes.localeCompare(b.mes))
}

const moda = <T,>(xs: T[]): T => {
  const n = new Map<T, number>()
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].reduce((a, b) => (b[1] >= a[1] ? b : a))[0]
}
const claveSerie = (l: Linea) => plano(l.concepto.replace(/\(\s*\d+\s*\/\s*\d+\s*\)/, '')) + (l.importe > 0 ? '+' : '-')

export interface Propuesta { clave: string; serie: Serie; meses: string[]; importes: number[]; finPropuesto: string }

/** Series deducidas de los conceptos que se repiten. Se enseñan para confirmarlas antes de importar. */
export function proponSeries(meses: MesAntiguo[]): Propuesta[] {
  const grupos = new Map<string, { mes: string; l: Linea }[]>()
  for (const m of meses) {
    const vistos = new Set<string>()
    for (const l of m.fijos) {
      const k = claveSerie(l)
      if (vistos.has(k)) continue // segunda cuota del mismo mes: movimiento suelto
      vistos.add(k)
      grupos.set(k, [...(grupos.get(k) ?? []), { mes: m.mes, l }])
    }
  }
  const ultimo = meses.at(-1)?.mes ?? ''
  const out: Propuesta[] = []
  for (const [clave, g] of grupos) {
    if (g.length < 2) continue
    const idx = g.map((x) => indiceMes(x.mes))
    const saltos = idx.slice(1).map((x, i) => x - idx[i])
    const uniforme = saltos.every((s) => s === saltos[0]) ? saltos[0] : 0
    const patron = ({ 1: 'mensual', 2: 'bimensual', 3: 'trimestral', 6: 'semestral', 12: 'anual' } as Record<number, string>)[uniforme] ?? 'meses_concretos'
    const desfase = moda(g.map((x) => (mesDe(x.l.fecha) === sumaMes(x.mes, -1) && diaDe(x.l.fecha) > 20 ? 1 : 0)))
    const importes = g.map((x) => x.l.importe)
    const deja = patron === 'mensual' && g.at(-1)!.mes < ultimo
    const inicio = sumaMes(g[0].mes, -desfase), dia = moda(g.map((x) => diaDe(x.l.fecha)))
    out.push({
      clave, meses: g.map((x) => x.mes), importes, finPropuesto: deja ? sumaMes(g.at(-1)!.mes, -desfase) : '',
      serie: filaNueva<Serie>('Series', {
        id: 'imp_' + slug(clave.slice(0, -1)) + (clave.endsWith('+') ? '_i' : ''), concepto: g.at(-1)!.l.concepto.replace(/\s*\(\d+\/\d+\)/, ''), tipo: importes[0] > 0 ? 'ingreso' : 'gasto',
        cuenta_id: slug(moda(g.map((x) => plano(x.l.cuenta)))), importe: moda(importes), importe_estimado: new Set(importes).size > 1, dia_mes: dia, patron,
        meses: patron === 'meses_concretos' ? [...new Set(idx.map((i) => (((i - desfase) % 12) + 12) % 12 + 1))].sort((a, b) => a - b).join(',') : '',
        fecha_inicio: fechaEnMes(inicio, dia), fecha_fin: deja ? finDeMes(sumaMes(g.at(-1)!.mes, -desfase)) : '', desfase_mes_presupuesto: desfase,
      }),
    })
  }
  return out.sort((a, b) => a.serie.concepto.localeCompare(b.serie.concepto, 'es'))
}

export interface Validacion { mes: string; dato: string; hoja: number; app: number }

export function importa(e: Estado, meses: MesAntiguo[], propuestas: Propuesta[]): CambioFila[] {
  const filas: CambioFila[] = []
  const nueva = (f: CambioFila) => { filas.push({ ...f, soloSiFalta: true }) }
  const idDe = (tabla: 'Cuentas' | 'Categorias', nombre: string) => Object.values(e[tabla]).find((x) => plano(x.nombre) === plano(nombre))?.id ?? slug(nombre)
  const cuentas = new Map<string, string>() // id → nombre
  for (const m of meses) for (const n of [...[...m.fijos, ...m.variables, ...m.detalle].map((l) => l.cuenta), ...m.cuentas.map((c) => c.nombre)]) if (!cuentas.has(idDe('Cuentas', n))) cuentas.set(idDe('Cuentas', n), n)
  const esCuenta = (n: string) => cuentas.has(idDe('Cuentas', n))
  const cats = new Map<string, string>()
  for (const m of meses) for (const n of [...m.categorias.map((c) => c.nombre), ...m.detalle.map((l) => l.destino)]) if (n && !esCuenta(n) && !cats.has(idDe('Categorias', n))) cats.set(idDe('Categorias', n), n)
  const esCategoria = (n: string) => cats.has(idDe('Categorias', n))
  const series = new Map(propuestas.map((p) => [p.clave, p.serie]))
  const movs: Movimiento[] = []
  const mete = (mes: string, bloque: string, l: Linea, extra: Partial<Movimiento>) => movs.push(filaNueva<Movimiento>('Movimientos', {
    id: `imp_${mes}_${bloque}${l.n}`, fecha: l.fecha, mes_presupuesto: mes, concepto: l.concepto, tipo: l.importe > 0 ? 'ingreso' : 'gasto', cuenta_id: idDe('Cuentas', l.cuenta), importe: l.importe,
    estado: l.pagado ? 'pagado' : 'pendiente', origen_dato: 'importacion', ...extra,
  }))
  for (const m of meses) {
    const vistas = new Set<string>()
    for (const l of m.fijos) {
      const s = vistas.has(claveSerie(l)) ? undefined : series.get(claveSerie(l))
      vistas.add(claveSerie(l))
      mete(m.mes, 'B', l, s ? { serie_id: s.id, periodo: sumaMes(m.mes, -s.desfase_mes_presupuesto), es_estimado: s.importe_estimado && !l.pagado } : {})
    }
    const lineas = new Map<string, Linea>()
    for (const l of m.variables) {
      if (!esCategoria(l.concepto)) { mete(m.mes, 'H', l, {}); continue }
      lineas.set(idDe('Categorias', l.concepto), l)
      // En la hoja, marcar ✅ lo que quedaba equivalía a darlo por gastado.
      if (l.pagado && l.importe) mete(m.mes, 'H', l, { tipo: 'ajuste', concepto: `${l.concepto}: resto dado por gastado` })
    }
    for (const k of m.categorias) if (k.presupuesto !== null) {
      const id = idDe('Categorias', k.nombre), l = lineas.get(id)
      nueva(pon(e, 'PresupuestosMes', filaNueva<PresupuestoMes>('PresupuestosMes', { id: `${m.mes}_${id}`, mes: m.mes, categoria_id: id, importe: Math.abs(k.presupuesto), cuenta_id: l ? idDe('Cuentas', l.cuenta) : '', liquidado: !l || l.pagado })))
    }
    for (const l of m.detalle) {
      if (esCuenta(l.destino)) {
        const [o, d] = l.importe <= 0 ? [l.cuenta, l.destino] : [l.destino, l.cuenta]
        mete(m.mes, 'N', l, { tipo: 'traspaso', cuenta_id: idDe('Cuentas', o), cuenta_destino_id: idDe('Cuentas', d), importe: -Math.abs(l.importe) })
      } else mete(m.mes, 'N', l, { categoria_id: l.destino ? idDe('Categorias', l.destino) : '', ...(plano(l.concepto) === 'ajuste' ? { tipo: 'ajuste' as const } : {}) })
    }
  }
  const primero = meses[0], calc = new Calculo(e, primero.mes + '-01')
  let orden = Object.keys(e.Cuentas).length
  for (const [id, nombre] of cuentas) {
    // Saldo de partida = el que muestra el primer mes menos lo ya pagado en él.
    const actual = primero.cuentas.find((c) => idDe('Cuentas', c.nombre) === id)?.actual ?? 0
    const pagado = suma(movs.filter((m) => m.mes_presupuesto === primero.mes && m.estado === 'pagado').map((m) => calc.efecto(m, id)))
    nueva(pon(e, 'Cuentas', filaNueva<Cuenta>('Cuentas', { id, nombre, tipo: plano(nombre) === 'efectivo' ? 'efectivo' : 'banco', saldo_inicial: r2(actual - pagado), orden: ++orden })))
  }
  orden = Object.keys(e.Categorias).length
  for (const [id, nombre] of cats) {
    const ps = meses.map((m) => m.categorias.find((k) => idDe('Categorias', k.nombre) === id)?.presupuesto).filter((x) => x != null)
    const linea = meses.flatMap((m) => m.variables).filter((l) => idDe('Categorias', l.concepto) === id)
    nueva(pon(e, 'Categorias', filaNueva<Categoria>('Categorias', { id, nombre, presupuesto_habitual: ps.length ? Math.abs(moda(ps)) : null, cuenta_defecto: linea.length ? idDe('Cuentas', moda(linea.map((l) => l.cuenta))) : '', orden: ++orden })))
  }
  for (const p of propuestas) nueva(pon(e, 'Series', p.serie))
  for (const m of movs) nueva(pon(e, 'Movimientos', m))
  return junta(filas)
}

/** Compara mes a mes la hoja antigua con lo que calcula la app. */
export function valida(e: Estado, filas: CambioFila[], meses: MesAntiguo[], hoy: string): Validacion[] {
  const c = new Calculo(conCambios(e, filas), hoy)
  return meses.flatMap(({ mes, total, liquidez, cuentas, categorias }) => {
    const r = c.resumen(mes), cs = c.cuentasMes(mes), ks = c.categoriasMes(mes)
    const v: Validacion[] = []
    if (total !== null) v.push({ mes, dato: 'TOTAL', hoja: total, app: r.total })
    if (liquidez !== null) v.push({ mes, dato: 'Liquidez', hoja: liquidez, app: r.liquidez })
    for (const x of cuentas) v.push({ mes, dato: `${x.nombre} a fin de mes`, hoja: x.final, app: cs.find((y) => plano(y.cuenta.nombre) === plano(x.nombre))?.proyectado ?? 0 })
    for (const x of categorias) v.push({ mes, dato: `${x.nombre} gastado`, hoja: x.gastado, app: ks.find((y) => plano(y.categoria.nombre) === plano(x.nombre))?.gastado ?? 0 })
    return v
  })
}

/** Fechas de la hoja antigua que no cuadran con su pestaña: se importan tal cual, pero conviene mirarlas. */
export const fechasRaras = (meses: MesAntiguo[]) => meses.flatMap((m) => [...m.fijos, ...m.variables, ...m.detalle]
  .filter((l) => diasEntre(l.fecha, m.mes + '-01') > 12 || diasEntre(finDeMes(m.mes), l.fecha) > 5)
  .map((l) => `${nombreMes(m.mes)}: ${l.concepto} (${l.fecha.split('-').reverse().join('/')})`))
