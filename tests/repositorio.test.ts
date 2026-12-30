import { describe, expect, it } from 'vitest'
import { deshacer, nuevoCambio, pon } from '../src/dominio/acciones'
import { estadoVacio } from '../src/dominio/tipos'
import { RepositorioMemoria } from '../src/datos/memoria'
import type { Repositorio } from '../src/datos/repositorio'
import { aplicaEstructura, planificaEstructura } from '../src/datos/hojas/estructura'
import { ErrorEstructura, RepositorioHojas } from '../src/datos/hojas/repositorio'
import { TABLAS } from '../src/datos/esquema'
import { cuenta, mov } from './util'
import { HojaFalsa } from './hojaFalsa'

const AHORA = '2030-03-10T10:00:00.000Z'

async function hoja(api = new HojaFalsa()) {
  await aplicaEstructura(api, 'x', await planificaEstructura(api, 'x'))
  return { api, repo: new RepositorioHojas(api, 'x', 'Prueba') }
}

// Cualquier almacén (hoja, memoria, y mañana SQL) debe cumplir esto.
describe.each<[string, () => Promise<Repositorio>]>([
  ['memoria', async () => new RepositorioMemoria()],
  ['Google Sheets', async () => (await hoja()).repo],
])('contrato de Repositorio: %s', (_, crea) => {
  const base = [pon(estadoVacio(), 'Cuentas', cuenta('banco', { fecha_saldo_inicial: '2030-01-01', saldo_inicial: 1202.75 }))]

  it('guarda y vuelve a leer lo mismo', async () => {
    const r = await crea()
    const c = nuevoCambio('alta', [...base, pon(estadoVacio(), 'Movimientos', mov('m1', { fecha: '2030-03-10', cuenta_id: 'banco', importe: -42.1, notas: '=1+1' }))], AHORA)
    expect((await r.guardar([c])).aplicados).toEqual([c.id])
    const { estado, avisos } = await r.cargar()
    expect(avisos).toEqual([])
    expect(estado.Cuentas.banco).toMatchObject({ nombre: 'BANCO', saldo_inicial: 1202.75, fecha_saldo_inicial: '2030-01-01', activa: true, version: 1 })
    expect(estado.Movimientos.m1).toEqual(c.filas[1].despues)
  })

  it('reintentar un cambio ya guardado no lo duplica', async () => {
    const r = await crea()
    const c = nuevoCambio('alta', base, AHORA)
    await r.guardar([c])
    const otra = await r.guardar([c])
    expect(otra.aplicados).toEqual([c.id])
    expect((await r.registro(50)).length).toBe(1)
  })

  it('si otro tocó la fila, avisa y no guarda nada de ese cambio', async () => {
    const r = await crea()
    await r.guardar([nuevoCambio('alta', base, AHORA)])
    const { estado } = await r.cargar()
    const mio = nuevoCambio('mio', [pon(estado, 'Cuentas', { ...estado.Cuentas.banco, nombre: 'Mío' }), pon(estado, 'Cuentas', cuenta('otra'))], AHORA)
    await r.guardar([nuevoCambio('suyo', [pon(estado, 'Cuentas', { ...estado.Cuentas.banco, nombre: 'Suyo' })], AHORA)])
    const res = await r.guardar([mio])
    expect(res.aplicados).toEqual([])
    expect(res.conflicto?.filas[0].actual).toMatchObject({ nombre: 'Suyo' })
    expect(res.estado.Cuentas.banco.nombre).toBe('Suyo')
    expect(res.estado.Cuentas.otra).toBeUndefined()
  })

  it('las filas generadas respetan lo que ya exista', async () => {
    const r = await crea()
    await r.guardar([nuevoCambio('alta', base, AHORA)])
    const res = await r.guardar([nuevoCambio('auto', [{ ...pon(estadoVacio(), 'Cuentas', cuenta('banco', { nombre: 'Pisado' })), soloSiFalta: true }], AHORA)])
    expect(res.aplicados.length).toBe(1)
    expect(res.estado.Cuentas.banco.nombre).toBe('BANCO')
  })

  it('encadena cambios sobre la misma fila y permite deshacer', async () => {
    const r = await crea()
    const a = nuevoCambio('alta', base, AHORA)
    const e1 = { ...estadoVacio(), Cuentas: { banco: a.filas[0].despues as never } }
    const b = nuevoCambio('nombre', [pon(e1, 'Cuentas', { ...e1.Cuentas.banco as object, nombre: 'Nuevo' } as never)], AHORA)
    const c = nuevoCambio('deshacer', deshacer(b.filas), AHORA)
    const res = await r.guardar([a, b, c])
    expect(res.aplicados.length).toBe(3)
    expect(res.estado.Cuentas.banco).toMatchObject({ nombre: 'BANCO', version: 3 })
    expect((await r.registro(50))[0]).toMatchObject({ campo: 'nombre', valor_anterior: 'Nuevo', valor_nuevo: 'BANCO', quien: 'app' })
  })
})

describe('estructura de la hoja', () => {
  it('crea todas las pestañas en una hoja vacía, sin copia, y la segunda vez no hay nada que hacer', async () => {
    const { api } = await hoja()
    for (const t of TABLAS) expect(api.p(t).celdas[0].length).toBeGreaterThan(2)
    expect(api.p('LEEME').celdas.length).toBeGreaterThan(50)
    expect(api.copias).toEqual([])
    expect((await planificaEstructura(api, 'x')).peticiones).toEqual([])
  })

  it('en una hoja con datos hace copia y solo añade las columnas que faltan, respetando lo demás', async () => {
    const api = new HojaFalsa([
      { sheetId: 5, titulo: 'Pres.3001', filas: 100, columnas: 10, celdas: [['no', 'tocar']] },
      { sheetId: 7, titulo: 'cuentas', filas: 100, columnas: 4, celdas: [['Mi columna', 'Nombre', 'id', 'saldo inicial'], ['x', 'Banco', 'b1', 10]] },
    ])
    const plan = await planificaEstructura(api, 'x')
    expect(plan.columnasNuevas[0]).toMatchObject({ tabla: 'Cuentas' })
    expect(plan.columnasNuevas[0].columnas).not.toContain('nombre')
    expect(plan.mesesAntiguos).toEqual(['Pres.3001'])
    await aplicaEstructura(api, 'x', plan)
    expect(api.copias.length).toBe(1)
    expect(api.p('Pres.3001').celdas).toEqual([['no', 'tocar']])
    expect(api.p('cuentas').celdas[0].slice(0, 4)).toEqual(['Mi columna', 'Nombre', 'id', 'saldo inicial'])
    const { estado } = await new RepositorioHojas(api, 'x', '').cargar()
    expect(estado.Cuentas.b1).toMatchObject({ nombre: 'Banco', saldo_inicial: 10, activa: true })
  })

  it('avisa si alguien ha quitado una columna', async () => {
    const { api, repo } = await hoja()
    api.p('Movimientos').celdas[0][1] = 'otra cosa'
    await expect(repo.cargar()).rejects.toBeInstanceOf(ErrorEstructura)
  })
})

describe('edición externa (Muse o a mano)', () => {
  it('entiende una fila mínima, con nombres y formatos españoles, y le pone id', async () => {
    const { api, repo } = await hoja()
    api.anade('Cuentas', { nombre: 'Mi Banco', saldo_inicial: 100 })
    api.anade('Categorias', { nombre: 'Compras', presupuesto_habitual: '1.950,50 €' })
    api.anade('Movimientos', { fecha: '15/03/2030', concepto: 'Súper', cuenta_id: 'mi banco', categoria_id: 'compras', importe: '-42,10', estado: '✅', origen_dato: 'muse' })
    api.anade('Movimientos', { fecha: 47557, concepto: 'Sacar dinero', cuenta_id: 'mi-banco', cuenta_destino_id: 'mi-banco', importe: 50 })
    const { estado, avisos } = await repo.cargar()
    expect(avisos).toEqual([])
    expect(estado.Categorias.compras.presupuesto_habitual).toBe(1950.5)
    const [a, b] = Object.values(estado.Movimientos)
    expect(a).toMatchObject({ fecha: '2030-03-15', mes_presupuesto: '2030-03', tipo: 'gasto', cuenta_id: 'mi-banco', categoria_id: 'compras', importe: -42.1, estado: 'pagado' })
    expect(b).toMatchObject({ fecha: '2030-03-15', tipo: 'traspaso', importe: -50 })
    expect(api.objetos('Movimientos').every((f) => f.id)).toBe(true)
    const lotes = api.lotes
    await repo.cargar()
    expect(api.lotes).toBe(lotes)
  })

  it('guarda por id aunque hayan reordenado filas y solo escribe las celdas cambiadas', async () => {
    const { api, repo } = await hoja()
    api.anade('Cuentas', { id: 'b', nombre: 'Banco' })
    for (const id of ['m1', 'm2']) api.anade('Movimientos', { id, fecha: '01/03/2030', concepto: id, cuenta_id: 'Banco', importe: -5, estado: '❗' })
    const { estado } = await repo.cargar()
    const p = api.p('Movimientos'); [p.celdas[1], p.celdas[2]] = [p.celdas[2], p.celdas[1]]
    await repo.guardar([nuevoCambio('x', [pon(estado, 'Movimientos', { ...estado.Movimientos.m1, importe: -7 })], AHORA)])
    const o = api.objetos('Movimientos')
    expect(o.find((x) => x.id === 'm1')).toMatchObject({ importe: -7, concepto: 'm1', estado: '❗', cuenta_id: 'Banco', fecha: '01/03/2030' })
    expect(o.find((x) => x.id === 'm2')).toMatchObject({ importe: -5 })
  })

  it('detecta un cambio externo aunque no suban la versión', async () => {
    const { api, repo } = await hoja()
    api.anade('Cuentas', { id: 'b', nombre: 'Banco' })
    const { estado } = await repo.cargar()
    const p = api.p('Cuentas'); p.celdas[1][p.celdas[0].indexOf('nombre')] = 'Otro'
    const r = await repo.guardar([nuevoCambio('x', [pon(estado, 'Cuentas', { ...estado.Cuentas.b, orden: 3 })], AHORA)])
    expect(r.conflicto?.filas[0].actual?.nombre).toBe('Otro')
  })

  it('señala lo que no entiende en lugar de ocultarlo', async () => {
    const { api, repo } = await hoja()
    api.anade('Movimientos', { id: 'a', fecha: '31/02/2030', concepto: 'x', cuenta_id: 'nadie', importe: 'mucho' })
    const { avisos } = await repo.cargar()
    expect(avisos.map((a) => a.donde)).toEqual(['fila 2, fecha', 'fila 2, importe', 'fila 2, cuenta_id'])
  })

  it('un movimiento copiado con el mismo id recibe uno nuevo', async () => {
    const { api, repo } = await hoja()
    api.anade('Cuentas', { id: 'b', nombre: 'B' })
    for (let i = 0; i < 2; i++) api.anade('Movimientos', { id: 'dup', fecha: '01/03/2030', concepto: 'x', cuenta_id: 'b', importe: -1 })
    expect(Object.keys((await repo.cargar()).estado.Movimientos).length).toBe(2)
  })
})
