import { describe, expect, it } from 'vitest'
import * as A from '../src/dominio/acciones'
import { Calculo } from '../src/dominio/calculos'
import { caducaEn, filaNueva, ocurrencias } from '../src/dominio/series'
import { csvMovimientos, diarioMarkdown, resumenDiario } from '../src/dominio/informes'
import { leeImporte, eur } from '../src/lib/dinero'
import type { Deuda, Sobre } from '../src/dominio/tipos'
import { aplica, categoria, cuenta, estado, mov, pon, serie } from './util'

const HOY = '2030-03-10'
const base = () => estado({
  cuentas: [cuenta('a', { saldo_inicial: 1000 }), cuenta('b', { saldo_inicial: 200 })],
  categorias: [categoria('compras', { presupuesto_habitual: 300, cuenta_defecto: 'a' }), categoria('extras')],
})
const saldo = (c: Calculo, mes: string, id: string) => c.cuentasMes(mes).find((x) => x.cuenta.id === id)!

describe('importes', () => {
  it.each([['1.202,75 €', 1202.75], ['-90', -90], ['42.10', 42.1], ['1.500', 1500], ['0,5', 0.5], ['abc', null], ['', null], ['1,2,3', null]])('%s', (t, v) => expect(leeImporte(t)).toBe(v))
  it('formatea en español', () => expect(eur(-1202.75).replace(/\s/g, ' ')).toBe('-1.202,75 €'))
})

describe('cálculos', () => {
  it('liquidez, total y ahorro encadenan los meses', () => {
    const e = aplica(base(), [
      pon(base(), 'Movimientos', mov('nomina', { fecha: '2030-03-28', tipo: 'ingreso', cuenta_id: 'a', importe: 500, estado: 'pendiente' })),
      pon(base(), 'Movimientos', mov('super', { fecha: '2030-03-05', cuenta_id: 'a', categoria_id: 'compras', importe: -100 })),
    ])
    const c = new Calculo(e, HOY)
    const r = c.resumen('2030-03')
    expect(r).toMatchObject({ ingresos: 500, gastos: -300, liquidez: 300, saldoCuentas: 1100, total: 1400, saldoAnterior: 1200, ahorro: 200, yaEnSaldoInicial: 0 })
    expect(c.resumen('2030-04')).toMatchObject({ saldoAnterior: 1400, gastos: -300, total: 1100 })
    expect(saldo(c, '2030-03', 'a')).toMatchObject({ hoy: 900, pendiente: 300, proyectado: 1200 })
    expect(c.categoriasMes('2030-03')[0]).toMatchObject({ gastado: 100, queda: 200, aviso: 'ritmo' })
  })

  it('un gasto de la categoría no cambia el total mientras quede presupuesto; el exceso sí', () => {
    const con = (importe: number) => new Calculo(aplica(base(), [pon(base(), 'Movimientos', mov('x', { fecha: HOY, cuenta_id: 'a', categoria_id: 'compras', importe }))]), HOY)
    expect(con(-250).resumen('2030-03').total).toBe(900)
    expect(con(-350).resumen('2030-03').total).toBe(850)
    expect(con(-350).categoriasMes('2030-03')[0]).toMatchObject({ queda: -50, aviso: 'excedido', reserva: 0 })
  })

  it('traspaso: una fila, dos cuentas, total igual', () => {
    const c = new Calculo(aplica(base(), [pon(base(), 'Movimientos', mov('t', { fecha: HOY, tipo: 'traspaso', cuenta_id: 'a', cuenta_destino_id: 'b', importe: -100 }))]), HOY)
    expect([saldo(c, '2030-03', 'a').hoy, saldo(c, '2030-03', 'b').hoy]).toEqual([900, 300])
    expect(c.resumen('2030-03')).toMatchObject({ gastos: -300, ahorro: -300 })
  })

  it('detecta un descubierto a mitad de mes aunque el final sea positivo', () => {
    const e = aplica(base(), [
      pon(base(), 'Movimientos', mov('recibo', { fecha: '2030-03-15', cuenta_id: 'b', importe: -250, estado: 'pendiente' })),
      pon(base(), 'Movimientos', mov('cobro', { fecha: '2030-03-28', tipo: 'ingreso', cuenta_id: 'b', importe: 300, estado: 'pendiente' })),
    ])
    const c = new Calculo(e, HOY)
    expect(saldo(c, '2030-03', 'b').proyectado).toBe(250)
    expect(c.descubierto('b', '2030-03-31')).toMatchObject({ fecha: '2030-03-15', saldo: -50 })
  })

  it('la simulación acaba en el saldo de hoy más todo lo previsto', () => {
    const c = new Calculo(base(), HOY)
    expect(c.simula('a', '2030-03-01', '2030-03-31').at(-1)!.saldo).toBe(700)
  })

  it('calculadora: cubre dos meses y no cuenta la nómina del presupuesto siguiente', () => {
    const e = aplica(estado({ cuentas: [cuenta('a', { saldo_inicial: 2000 }), cuenta('b', { saldo_inicial: 3.53 })] }), [])
    const m = [
      mov('p1', { fecha: '2030-03-30', cuenta_id: 'b', importe: -30, estado: 'pendiente' }),
      mov('p2', { fecha: '2030-04-11', cuenta_id: 'b', importe: -1000, estado: 'pendiente' }),
      mov('nom', { fecha: '2030-04-28', mes_presupuesto: '2030-05', tipo: 'ingreso', cuenta_id: 'a', importe: 900, estado: 'pendiente' }),
    ]
    const c = new Calculo(aplica(e, m.map((x) => pon(e, 'Movimientos', x))), HOY)
    expect(c.traspaso('a', 'b', '2030-04-30')).toMatchObject({ necesario: 1026.47, finalDestino: 0, finalOrigen: 973.53 })
    expect(c.traspaso('a', 'b', '2030-04-30', 50).necesario).toBe(1076.47)
    expect(c.traspaso('a', 'b', '2030-04-05').necesario).toBe(26.47)
  })

  it('lo pagado antes de la fecha del saldo inicial no se cuenta dos veces', () => {
    const e = estado({ cuentas: [cuenta('a', { saldo_inicial: 100, fecha_saldo_inicial: '2030-03-05' })], movs: [mov('x', { fecha: '2030-03-02', cuenta_id: 'a', importe: -20 }), mov('y', { fecha: '2030-03-05', cuenta_id: 'a', importe: -5 })] })
    const c = new Calculo(e, HOY)
    expect(c.saldoHoy(e.Cuentas.a)).toBe(95)
    expect(c.resumen('2030-03')).toMatchObject({ gastos: -25, ahorro: -5, yaEnSaldoInicial: 20 })
  })
})

describe('series', () => {
  const lect = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6]
  const meses = (d: Parameters<typeof serie>[1], hasta = '2031-03') => ocurrencias(serie('s', { fecha_inicio: '2030-03-01', importe: -10, ...d }), '2030-03', hasta, lect).map((o) => o.periodo.slice(2))
  it('patrones', () => {
    expect(meses({ patron: 'trimestral' })).toEqual(['30-03', '30-06', '30-09', '30-12', '31-03'])
    expect(meses({ patron: 'meses_concretos', meses: '2, 5,8' })).toEqual(['30-05', '30-08', '31-02'])
    expect(meses({ patron: 'lectivo' })).not.toContain('30-07')
    expect(meses({ patron: 'mensual', fecha_fin: '2030-05-31' })).toEqual(['30-03', '30-04', '30-05'])
    expect(meses({ patron: 'mensual' }, '2045-01').length).toBe(179)
  })
  it('número de cuotas y última distinta', () => {
    const o = ocurrencias(serie('s', { fecha_inicio: '2030-03-01', importe: -102, num_cuotas: 3, importe_ultima_cuota: -33.53 }), '2030-04', '2031-01', lect)
    expect(o.map((x) => [x.numero, x.importe])).toEqual([[2, -102], [3, -33.53]])
  })
  it('día 31 se ajusta y la nómina cuenta para el mes siguiente sin duplicarse', () => {
    const e = base()
    const s = serie('nom', { cuenta_id: 'a', importe: 900, dia_mes: 31, fecha_inicio: '2030-02-01', desfase_mes_presupuesto: 1 })
    const est = aplica(e, A.guardaSerie(e, s, '2030-03', HOY))
    const c = new Calculo(est, HOY)
    expect(c.delMes('2030-03').map((m) => m.fecha)).toEqual(['2030-02-28'])
    expect(c.delMes('2030-04').map((m) => m.fecha)).toEqual(['2030-03-31'])
    expect(A.mantenimiento(est, HOY).filter((f) => f.tabla === 'Movimientos')).toEqual([])
  })
  it('aparece indefinidamente, más allá de lo escrito en la hoja', () => {
    const e = base(), s = serie('int', { cuenta_id: 'a', importe: -40, dia_mes: 5, fecha_inicio: '2030-03-05' })
    expect(new Calculo(aplica(e, A.guardaSerie(e, s, '2030-03', HOY)), HOY, '2033-01').delMes('2033-01').length).toBe(1)
  })
  it('cambiar «desde este mes» respeta el pasado, lo pagado y lo editado a mano', () => {
    let e = base()
    const s = serie('digi', { cuenta_id: 'a', importe: -40, dia_mes: 5, fecha_inicio: '2030-03-05' })
    e = aplica(e, A.guardaSerie(e, s, '2030-03', HOY))
    const de = (m: string) => Object.values(e.Movimientos).find((x) => x.periodo === m)!
    e = aplica(e, A.alternaEstado(e, de('2030-05')))
    e = aplica(e, A.guardaMovimientos(e, [{ ...de('2030-06'), importe: -38.5 }]))
    e = aplica(e, A.guardaSerie(e, { ...s, importe: -42, dia_mes: 7 }, '2030-04', HOY))
    expect(['2030-03', '2030-04', '2030-05', '2030-06'].map((m) => [de(m).importe, de(m).fecha.slice(8)])).toEqual([[-40, '05'], [-42, '07'], [-40, '05'], [-38.5, '07']])
  })
  it('caducar quita lo futuro y ampliar lo recupera, pero no lo que borró el usuario', () => {
    let e = base()
    const s = serie('ing', { cuenta_id: 'a', importe: -63, fecha_inicio: '2030-03-01' })
    e = aplica(e, A.guardaSerie(e, s, '2030-03', HOY))
    const vivos = () => Object.values(e.Movimientos).filter((m) => !m.borrado).map((m) => m.periodo).sort()
    e = aplica(e, A.borraMovimiento(e, Object.values(e.Movimientos).find((m) => m.periodo === '2030-04')!))
    const corta = caducaEn(s, '2030-05')
    e = aplica(e, A.guardaSerie(e, corta, '2030-03', HOY))
    expect(vivos()).toEqual(['2030-03', '2030-05'])
    e = aplica(e, A.guardaSerie(e, caducaEn(s, '2030-07'), '2030-03', HOY))
    expect(vivos()).toEqual(['2030-03', '2030-05', '2030-06', '2030-07'])
  })
  it('un fijo apuntado a mano con su serie_id no se vuelve a generar', () => {
    let e = base()
    e = aplica(e, [pon(e, 'Series', serie('s', { cuenta_id: 'a', importe: -5, fecha_inicio: '2030-03-01' })), pon(e, 'Movimientos', mov('muse', { fecha: '2030-03-02', cuenta_id: 'a', importe: -6, serie_id: 's' }))])
    expect(new Calculo(e, HOY).delMes('2030-03').length).toBe(1)
  })
})

describe('sobres', () => {
  const crea = () => {
    const e = base()
    const s = filaNueva<Sobre>('Sobres', { id: 'nav', nombre: 'Navidades', importe_asignado: 500, fecha_objetivo: '2030-03-25' })
    return { s, e: aplica(e, A.guardaSobre(e, s, { a: 300, b: 200 }, HOY)) }
  }
  it('gastar reduce la reserva y no el total del mes', () => {
    let { s, e } = crea()
    expect(new Calculo(e, HOY).resumen('2030-03').total).toBe(400)
    e = aplica(e, A.guardaMovimientos(e, [mov('g', { fecha: HOY, cuenta_id: 'b', sobre_id: 'nav', importe: -233.65 })]))
    const c = new Calculo(e, HOY)
    expect(c.sobre(s)).toMatchObject({ gastado: 233.65, resto: 266.35, reservado: 266.35, sinReservar: 0 })
    expect(c.resumen('2030-03').total).toBe(400)
    e = aplica(e, A.ajustaSobre(e, c, s, 10, 'a', { categoriaId: 'compras', mes: '2030-03' }))
    const c2 = new Calculo(e, HOY)
    expect(c2.sobre(e.Sobres.nav)).toMatchObject({ asignado: 510, resto: 276.35, reservado: 276.35 })
    expect(c2.categoriasMes('2030-03')[0].presupuesto).toBe(290)
    expect(c2.resumen('2030-03').total).toBe(400)
    expect(e.Sobres.nav.notas).toContain('desde compras')
  })
  it('un gasto de sobre apuntado fuera de la app se cuadra al cargar', () => {
    let { e } = crea()
    e = aplica(e, [pon(e, 'Movimientos', mov('muse', { fecha: HOY, cuenta_id: 'a', sobre_id: 'nav', importe: -50 }))])
    e = aplica(e, A.mantenimiento(e, HOY))
    expect(new Calculo(e, HOY).resumen('2030-03').total).toBe(400)
    expect(Object.values(e.Movimientos).find((m) => A.esReserva(m) && m.cuenta_id === 'a')!.importe).toBe(-250)
  })
  it('cerrar devuelve el resto a una categoría', () => {
    const { s, e } = crea()
    const r = aplica(e, A.cierraSobre(e, new Calculo(e, HOY), s, { modo: 'categoria', categoriaId: 'compras' }))
    const c = new Calculo(r, HOY)
    expect(c.categoriasMes('2030-03')[0].presupuesto).toBe(800)
    expect(c.sobre(r.Sobres.nav).reservado).toBe(0)
  })
})

describe('deudas', () => {
  const crea = () => {
    const e = base()
    const d = filaNueva<Deuda>('Deudas', { id: 'd', nombre: 'Préstamo', capital_pendiente: 1000 })
    return aplica(e, A.guardaDeuda(e, d, serie('sd', { cuenta_id: 'a', importe: -100, dia_mes: 20, fecha_inicio: '2030-03-20', fecha_fin: '2030-12-31' }), HOY))
  }
  const cuotas = (e: ReturnType<typeof crea>) => Object.values(e.Movimientos).filter((m) => m.serie_id === 'sd' && !m.borrado)
  it('las cuotas son movimientos previstos', () => expect(cuotas(crea()).length).toBe(10))
  it('cancelar quita las cuotas posteriores; el capital baja al pagar', () => {
    let e = crea()
    e = aplica(e, A.amortiza(e, e.Deudas.d, { importe: 700, fecha: '2030-05-10', cuentaId: 'a', pagada: false, cuotas: { modo: 'cancelar' } }, HOY))
    expect(cuotas(e).map((m) => m.periodo)).toEqual(['2030-03', '2030-04'])
    expect(e.Deudas.d.capital_pendiente).toBe(1000)
    e = aplica(e, A.alternaEstado(e, Object.values(e.Movimientos).find((m) => m.deuda_id === 'd' && !m.serie_id)!))
    expect(e.Deudas.d.capital_pendiente).toBe(300)
  })
  it('prorrateo separa deuda de gasto estructural', () => {
    let e = crea()
    e = aplica(e, [pon(e, 'Series', serie('seg', { cuenta_id: 'a', importe: -300, patron: 'anual', fecha_inicio: '2030-04-01' }))])
    expect(new Calculo(e, HOY).prorrateo()).toMatchObject({ estructural: 25, deuda: 100, total: 125 })
  })
})

describe('cierre, informes y mantenimiento', () => {
  it('cerrar congela cifras, pasa pendientes y detecta correcciones posteriores', () => {
    let e = aplica(base(), [pon(base(), 'Movimientos', mov('p', { fecha: HOY, cuenta_id: 'a', importe: -30, estado: 'pendiente' }))])
    e = aplica(e, A.cierraMes(e, HOY, '2030-03', true, 'ahora'))
    expect(e.Movimientos.p.mes_presupuesto).toBe('2030-04')
    expect(e.Cierres['2030-03']).toMatchObject({ total: 1200, gastos: 0, liquidez: 0 })
    expect(new Calculo(e, HOY).resumen('2030-04').saldoAnterior).toBe(1200)
    expect(A.mesesCerradosAfectados(e, [pon(e, 'Movimientos', mov('n', { fecha: HOY, cuenta_id: 'a', importe: -1 }))])).toEqual(['2030-03'])
  })
  it('el presupuesto del mes queda escrito y cambiar el habitual no toca un mes ajustado aparte', () => {
    let e = base()
    e = aplica(e, A.mantenimiento(e, HOY))
    expect(e.PresupuestosMes['2030-03_compras'].importe).toBe(300)
    e = aplica(e, [pon(e, 'PresupuestosMes', { ...e.PresupuestosMes['2030-03_compras'], importe: 290 })])
    e = aplica(e, A.guardaCategoria(e, { ...e.Categorias.compras, presupuesto_habitual: 400 }, '2030-03'))
    const c = new Calculo(e, HOY)
    expect([c.categoriasMes('2030-03')[0].presupuesto, c.categoriasMes('2030-04')[0].presupuesto]).toEqual([290, 400])
  })
  it('resumen diario y CSV', () => {
    const e = aplica(base(), [pon(base(), 'Movimientos', mov('=Bar', { fecha: '2030-03-09', cuenta_id: 'a', categoria_id: 'compras', importe: -12.5 }))])
    const c = new Calculo(e, HOY)
    const t = diarioMarkdown(resumenDiario(c)).replace(/\u00a0/g, ' ')
    expect(t).toContain('Resumen del 10 de marzo de 2030')
    expect(t).toContain('| compras | 12,50 € | 300,00 € | 287,50 € |')
    expect(csvMovimientos(c, ['2030-03'])).toContain(`"'=Bar"`)
  })
})
