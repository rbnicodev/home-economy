import { expect, it } from 'vitest'
import { importa, leeMesAntiguo, proponSeries, valida } from '../src/datos/hojas/importarAntigua'
import { conCambios, mantenimiento } from '../src/dominio/acciones'
import type { Celda } from '../src/datos/hojas/codec'
import { estado } from './util'

// Hoja antigua inventada: dos cuentas, una categoría y tres meses.
function pestana(fijos: Celda[][], variables: Celda[][], detalle: Celda[][], resumen: Celda[][], cuentas: Celda[][]): Celda[][] {
  const n = Math.max(fijos.length, variables.length, detalle.length, resumen.length, cuentas.length)
  const filas: Celda[][] = [Object.assign(Array(33).fill(''), { 1: 'Pago', 2: 'Día', 3: 'Concepto' })]
  for (let i = 0; i < n; i++) {
    const f: Celda[] = Array(33).fill('')
    for (const [xs, c] of [[fijos, 1], [variables, 7], [detalle, 13], [resumen, 24], [cuentas, 29]] as [Celda[][], number][]) xs[i]?.forEach((v, k) => { f[c + k] = v })
    filas.push(f)
  }
  return filas
}
const sueldo = (d: number, ok: string) => ['Uno', d, 'Sueldo', 1000, ok]

it('importa, deduce series y reproduce las cifras de la hoja antigua', () => {
  const ms = [
    leeMesAntiguo('Pres.3001', pestana([sueldo(28, '❗'), ['Uno', 5, 'Internet', -40, '✅'], ['Uno', 5, 'Plazos (1/2)', -10, '✅']], [['Mano', 1, 'Comida', -70, '❗']],
      [['Uno', 'Comida', 3, 'Tienda', -30], ['Uno', 'MANO', 4, 'Traspaso', -100]], [['LIQUIDEZ', 930], ['SALDO ANTERIOR', 500], ['Comida', -70, 100, -30], ['TOTAL', 1350]], [['Uno', 320, 1000, 1320], ['Mano', 100, -70, 30], ['Total', 420]])),
    leeMesAntiguo('Pres.3002', pestana([sueldo(28, '❗'), ['Uno', 5, 'Internet', -40, '❗'], ['Uno', 5, 'Plazos (2/2)', -10, '❗']], [['Mano', 1, 'Comida', -100, '❗']], [],
      [['LIQUIDEZ', 850], ['SALDO ANTERIOR', 1350], ['Comida', -100, 100, 0], ['TOTAL', 2200]], [['Uno', 1320, 950, 2270], ['Mano', 30, -100, -70]])),
    leeMesAntiguo('Pres.3003', pestana([sueldo(28, '❗'), ['Uno', 5, 'Internet', -40, '❗']], [['Mano', 1, 'Comida', -100, '❗']], [],
      [['LIQUIDEZ', 860], ['SALDO ANTERIOR', 2200], ['Comida', -100, 100, 0], ['TOTAL', 3060]], [['Uno', 2270, 960, 3230], ['Mano', -70, -100, -170]])),
  ]
  const ps = proponSeries(ms)
  expect(ps.map((p) => [p.serie.concepto, p.serie.patron, p.finPropuesto])).toEqual([['Internet', 'mensual', ''], ['Plazos', 'mensual', '2030-02'], ['Sueldo', 'mensual', '']])
  const e = estado({}), hoy = '2030-01-10', f = importa(e, ms, ps), todo = [...f, ...mantenimiento(conCambios(e, f), hoy)]
  const v = valida(e, todo, ms, hoy)
  expect(v.length).toBe(15)
  expect(v.filter((x) => x.hoja !== x.app)).toEqual([])
})
