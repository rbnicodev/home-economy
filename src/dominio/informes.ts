import { diaDe, diasDelMes, fechaLarga, mesDe, nombreMes, sumaDias } from '../lib/fechas'
import { eur, r2, suma } from '../lib/dinero'
import type { Calculo } from './calculos'
import type { Estado } from './tipos'

const pct = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) + ' %' : 'más del 100 %')

export interface Diario { titulo: string; ayer: string; gastosAyer: { concepto: string; importe: number; detalle: string }[]; balance: [string, number][]; categorias: { nombre: string; gastado: number; presupuesto: number; queda: number }[]; conclusion: string[] }

export function resumenDiario(c: Calculo): Diario {
  const mes = c.mesActual, r = c.resumen(mes), ayer = sumaDias(c.hoy, -1)
  const gastos = c.movs.filter((m) => m.tipo === 'gasto' && m.estado === 'pagado' && m.fecha === ayer)
  const cats = c.categoriasMes(mes).filter((k) => k.presupuesto != null)
  const avance = diaDe(c.hoy) / diasDelMes(mes)
  const conclusion = [`Ha pasado el ${pct(avance)} del mes.`]
  const pasadas = cats.filter((k) => k.aviso === 'excedido'), rapidas = cats.filter((k) => k.aviso === 'ritmo')
  for (const k of pasadas) conclusion.push(`${k.categoria.nombre} se ha pasado ${eur(-k.queda!)} (${pct(k.ritmoGasto)} del presupuesto).`)
  for (const k of rapidas) conclusion.push(`${k.categoria.nombre} va por delante del ritmo: ${pct(k.ritmoGasto)} gastado, quedan ${eur(k.queda!)}.`)
  if (cats.length && !pasadas.length && !rapidas.length) conclusion.push('Todas las categorías van dentro del ritmo.')
  const grandes = c.pendientes(mes).filter((m) => m.tipo === 'gasto').sort((a, b) => a.importe - b.importe).slice(0, 3)
  if (grandes.length) conclusion.push(`Pendientes más grandes: ${grandes.map((m) => `${m.concepto} ${eur(m.importe)} (día ${diaDe(m.fecha)})`).join(', ')}.`)
  const rojas = c.cuentasMes(mes).filter((x) => x.proyectado < 0)
  if (rojas.length) conclusion.push(`Acabarían el mes en negativo: ${rojas.map((x) => `${x.cuenta.nombre} (${eur(x.proyectado)})`).join(', ')}.`)
  conclusion.push(r.ahorro >= 0 ? `Si se cumple lo previsto, el mes suma ${eur(r.ahorro)}.` : `Si se cumple lo previsto, el mes gasta ${eur(-r.ahorro)} más de lo que entra.`)
  return {
    titulo: `Resumen del ${fechaLarga(c.hoy)}`, ayer,
    gastosAyer: gastos.map((m) => ({ concepto: m.concepto, importe: m.importe, detalle: [c.e.Categorias[m.categoria_id]?.nombre ?? c.e.Sobres[m.sobre_id]?.nombre, c.e.Cuentas[m.cuenta_id].nombre].filter(Boolean).join(' · ') })),
    balance: [['TOTAL', r.total], ['Ingresos', r.ingresos], ['Gastos', r.gastos], ['Ahorro', r.ahorro], ['Liquidez', r.liquidez]],
    categorias: cats.map((k) => ({ nombre: k.categoria.nombre, gastado: k.gastado, presupuesto: k.presupuesto!, queda: k.queda! })), conclusion,
  }
}

const celdaMd = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')

export function diarioMarkdown(d: Diario): string {
  return [
    `# ${d.titulo}`, '', `## Gastos de ayer, ${fechaLarga(d.ayer, false)}`,
    ...(d.gastosAyer.length ? d.gastosAyer.map((g) => `- ${g.concepto}: ${eur(g.importe)}${g.detalle ? ` (${g.detalle})` : ''}`) : ['Sin gastos ayer.']),
    '', `## Balance de ${nombreMes(mesDe(sumaDias(d.ayer, 1)), false)}`, '', '| Concepto | Importe |', '| --- | ---: |', ...d.balance.map(([k, v]) => `| ${k} | ${eur(v)} |`),
    ...(d.categorias.length ? ['', '## Lo que queda', '', '| Categoría | Gastado | Presupuesto | Queda |', '| --- | ---: | ---: | ---: |', ...d.categorias.map((k) => `| ${celdaMd(k.nombre)} | ${eur(k.gastado)} | ${eur(k.presupuesto)} | ${eur(k.queda)} |`)] : []),
    '', '## Conclusión', d.conclusion.join(' '),
  ].join('\n')
}

export function csvMovimientos(c: Calculo, meses: string[]): string {
  const e = c.e
  // El apóstrofo evita que una hoja de cálculo interprete el texto como una fórmula.
  const q = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`
  const filas = c.movs.filter((m) => meses.includes(m.mes_presupuesto)).map((m) => [
    m.fecha, m.mes_presupuesto, q(m.concepto), m.tipo, q(e.Cuentas[m.cuenta_id]?.nombre ?? ''), q(e.Cuentas[m.cuenta_destino_id]?.nombre ?? ''),
    q(e.Categorias[m.categoria_id]?.nombre ?? ''), q(e.Sobres[m.sobre_id]?.nombre ?? ''), m.importe.toFixed(2).replace('.', ','), m.estado, q(m.notas),
  ].join(';'))
  return '\ufeff' + ['fecha;mes_presupuesto;concepto;tipo;cuenta;cuenta_destino;categoria;sobre;importe;estado;notas', ...filas].join('\r\n')
}

// ---------- Qué ingreso cubre qué ----------
export interface Cobertura { nombre: string; ingresos: string[]; gastos: string[] }

export function leeCoberturas(e: Estado): Cobertura[] {
  try { const v = JSON.parse(e.Config.coberturas?.valor || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

/** Bloques de gasto que se pueden cubrir: fijos, deudas y cada categoría con presupuesto. */
export function bloquesGasto(c: Calculo) {
  const p = c.prorrateo()
  return [
    { id: 'fijos', nombre: 'Fijos', importe: p.estructural }, { id: 'deudas', nombre: 'Deudas', importe: p.deuda },
    ...c.categorias.filter((k) => k.activa && k.presupuesto_habitual).map((k) => ({ id: 'cat:' + k.id, nombre: k.nombre, importe: k.presupuesto_habitual! })),
  ].filter((b) => b.importe)
}

export function evaluaCobertura(c: Calculo, cob: Cobertura, mensual: (serieId: string) => number) {
  const entra = suma(cob.ingresos.map(mensual)), sale = suma(bloquesGasto(c).filter((b) => cob.gastos.includes(b.id)).map((b) => b.importe))
  const margen = r2(entra - sale)
  const juicio = margen < 0 ? 'No llega' : margen < sale * 0.05 ? 'Poco margen' : margen < sale * 0.15 ? 'Justo' : 'Suficiente'
  return { entra, sale, margen, juicio }
}
