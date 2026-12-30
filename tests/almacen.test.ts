import { describe, expect, it } from 'vitest'
import { Almacen, type Persistencia } from '../src/datos/almacen'
import { RepositorioMemoria } from '../src/datos/memoria'
import { ErrorRed } from '../src/datos/repositorio'
import { pon } from '../src/dominio/acciones'
import { categoria, cuenta, estado, mov, serie } from './util'

const HOY = '2030-03-10'
class Disco implements Persistencia {
  d = new Map<string, unknown>()
  async lee<T>(k: string) { return structuredClone(this.d.get(k)) as T | undefined }
  async guarda(k: string, v: unknown) { this.d.set(k, structuredClone(v)) }
  async borra(k: string) { this.d.delete(k) }
}
const datos = () => estado({ cuentas: [cuenta('a', { saldo_inicial: 10 })], categorias: [categoria('compras', { presupuesto_habitual: 100 })], movs: [mov('m', { fecha: HOY, cuenta_id: 'a', importe: -5 })] })

describe('Almacen', () => {
  it('sin conexión encola, sobrevive a reabrir la app y se envía al volver', async () => {
    const repo = new RepositorioMemoria(datos()), disco = new Disco()
    const a = new Almacen(repo, disco, 'k', () => HOY)
    await a.abre(); await a.sincroniza()
    const real = repo.guardar.bind(repo)
    repo.guardar = async () => { throw new ErrorRed('x') }
    a.aplica('gasto', [pon(a.estado, 'Movimientos', mov('n', { fecha: HOY, cuenta_id: 'a', importe: -1 }))])
    expect(a.estado.Movimientos.n).toBeDefined()
    await new Promise((r) => setTimeout(r)); await a.sincroniza()
    expect(a.situacion).toBe('sin-conexion')
    const b = new Almacen(repo, disco, 'k', () => HOY)
    await b.abre()
    expect(b.estado.Movimientos.n.importe).toBe(-1)
    expect(b.cola.length).toBe(1)
    repo.guardar = real
    await b.sincroniza()
    expect([b.situacion, b.cola.length, repo.estado.Movimientos.n.importe]).toEqual(['al-dia', 0, -1])
  })

  it('escribe los fijos hasta el horizonte una sola vez, aunque haya dos dispositivos', async () => {
    const e = datos(); e.Series.s = serie('s', { cuenta_id: 'a', importe: -3, fecha_inicio: '2030-03-01' })
    const repo = new RepositorioMemoria(e)
    const [a, b] = [0, 1].map(() => new Almacen(repo, new Disco(), 'k', () => HOY))
    await Promise.all([a.sincroniza(), b.sincroniza()])
    await a.sincroniza()
    expect(Object.values(repo.estado.Movimientos).filter((m) => m.serie_id === 's').length).toBe(13)
  })

  it.each(['mio', 'suyo'] as const)('conflicto resuelto con «%s», incluidos los cambios posteriores', async (quien) => {
    const repo = new RepositorioMemoria(datos())
    const a = new Almacen(repo, new Disco(), 'k', () => HOY)
    await a.sincroniza()
    repo.estado.Movimientos.m = { ...repo.estado.Movimientos.m, concepto: 'de Muse', importe: -9 }
    a.aplica('importe', [pon(a.estado, 'Movimientos', { ...a.estado.Movimientos.m, importe: -7 })])
    a.aplica('nota', [pon(a.estado, 'Movimientos', { ...a.estado.Movimientos.m, notas: 'hola' })])
    await new Promise((r) => setTimeout(r)); await a.sincroniza()
    expect(a.conflicto?.filas[0].actual?.concepto).toBe('de Muse')
    expect(repo.estado.Movimientos.m.importe).toBe(-9)
    await a.resuelve(quien)
    expect(a.conflicto).toBeNull()
    expect(repo.estado.Movimientos.m).toMatchObject({ concepto: 'de Muse', importe: quien === 'mio' ? -7 : -9, notas: 'hola' })
  })
})
