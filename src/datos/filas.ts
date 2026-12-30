// Operaciones sobre filas que no dependen de dónde se guarden (hoja de cálculo, SQL…).
import { mesDe } from '../lib/fechas'
import { slug } from '../lib/texto'
import type { Fila } from '../dominio/tipos'
import { columnasDe, type Columna, type Tabla } from './esquema'

type Valor = string | number | boolean | null

export function valorVacio(col: Columna): Valor {
  if (col.defecto !== undefined) return col.defecto
  return col.tipo === 'dinero' || col.tipo === 'numero' ? null : col.tipo === 'si_no' ? false : ''
}

/** Completa lo que se puede deducir en una fila escrita a mano (nunca pisa un dato presente). */
export function completa(tabla: Tabla, f: Fila): Fila {
  if (tabla === 'Movimientos') {
    if (!f.mes_presupuesto && f.fecha) f.mes_presupuesto = mesDe(f.fecha as string)
    if (!f.tipo) f.tipo = f.cuenta_destino_id ? 'traspaso' : Number(f.importe) > 0 ? 'ingreso' : 'gasto'
    if (f.tipo === 'traspaso' && Number(f.importe) > 0) f.importe = -Number(f.importe)
  }
  if (tabla === 'Series') {
    if (!f.tipo) f.tipo = Number(f.importe) > 0 ? 'ingreso' : 'gasto'
  }
  return f
}

export function idParaFila(tabla: Tabla, f: Fila, usados: Set<string>): string {
  let base: string
  if (tabla === 'PresupuestosMes') base = `${f.mes}_${f.categoria_id}`
  else if (tabla === 'Cuentas' || tabla === 'Categorias') base = slug(String(f.nombre || tabla))
  else base = crypto.randomUUID()
  let id = base
  for (let n = 2; usados.has(id); n++) id = `${base}-${n}`
  return id
}

const IGNORAR = new Set(['version', 'modificado_en'])
export const mismaFila = (tabla: Tabla, a: Fila, b: Fila) =>
  columnasDe(tabla).every((c) => IGNORAR.has(c.nombre) || (a[c.nombre] ?? valorVacio(c)) === (b[c.nombre] ?? valorVacio(c)))
export const camposDistintos = (tabla: Tabla, a: Fila, b: Fila) =>
  columnasDe(tabla).filter((c) => !IGNORAR.has(c.nombre) && (a[c.nombre] ?? valorVacio(c)) !== (b[c.nombre] ?? valorVacio(c)))
