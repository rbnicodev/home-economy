import { conCambios, nuevoCambio, pon } from '../src/dominio/acciones'
import { filaNueva } from '../src/dominio/series'
import { estadoVacio, type CambioFila, type Categoria, type Cuenta, type Estado, type Movimiento, type Serie } from '../src/dominio/tipos'
import { movimientoNuevo } from '../src/dominio/acciones'
import { CONFIG_INICIAL } from '../src/datos/esquema'

export const cuenta = (id: string, d: Partial<Cuenta> = {}) => filaNueva<Cuenta>('Cuentas', { id, nombre: id.toUpperCase(), ...d })
export const categoria = (id: string, d: Partial<Categoria> = {}) => filaNueva<Categoria>('Categorias', { id, nombre: id, ...d })
export const serie = (id: string, d: Partial<Serie>) => filaNueva<Serie>('Series', { id, concepto: id, tipo: (d.importe ?? -1) > 0 ? 'ingreso' : 'gasto', ...d })
export const mov = (id: string, d: Partial<Movimiento>) => movimientoNuevo({ id, concepto: id, ...d })

export function estado(d: { cuentas?: Cuenta[]; categorias?: Categoria[]; movs?: Movimiento[] }): Estado {
  const e = estadoVacio()
  for (const [clave, valor, descripcion] of CONFIG_INICIAL) e.Config[clave] = { clave, valor, descripcion }
  for (const x of d.cuentas ?? []) e.Cuentas[x.id] = x
  for (const x of d.categorias ?? []) e.Categorias[x.id] = x
  for (const x of d.movs ?? []) e.Movimientos[x.id] = x
  return e
}
export const aplica = (e: Estado, filas: CambioFila[]) => conCambios(e, filas)
export { nuevoCambio, pon }
