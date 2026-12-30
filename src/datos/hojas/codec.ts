// Traducción entre celdas de Google Sheets y filas de la app.
import { aSerial, deSerial, fechaValida, iso, mesDe } from '../../lib/fechas'
import { leeImporte, r2 } from '../../lib/dinero'
import { plano } from '../../lib/texto'
import type { Fila } from '../../dominio/tipos'
import { columnasDe, type Columna, type Tabla } from '../esquema'
import { valorVacio } from '../filas'

export type Celda = string | number | boolean | null | undefined
type Valor = string | number | boolean | null

export const vacia = (v: Celda) => v === '' || v === null || v === undefined

function leeFecha(v: Celda): string {
  if (typeof v === 'number') return v > 20000 && v < 110000 ? deSerial(v) : ''
  const t = String(v).trim()
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(t)
  if (m) return fechaValida(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : ''
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t)
  if (!m) return ''
  const a = +m[3] < 100 ? 2000 + +m[3] : +m[3]
  return fechaValida(a, +m[2], +m[1]) ? iso(a, +m[2], +m[1]) : ''
}

function leeMes(v: Celda): string {
  if (typeof v === 'number') return mesDe(leeFecha(v))
  const t = String(v).trim()
  let m = /^(\d{4})[-/](\d{1,2})$/.exec(t)
  if (!m) { const n = /^(\d{1,2})[-/](\d{4})$/.exec(t); if (n) m = [t, n[2], n[1]] as unknown as RegExpExecArray }
  if (m) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2].padStart(2, '0')}` : ''
  return mesDe(leeFecha(t))
}

const SINONIMOS: Record<string, string> = {
  '✅': 'pagado', cobrado: 'pagado', pagada: 'pagado', cobrada: 'pagado', '❗': 'pendiente', '❗️': 'pendiente', pdte: 'pendiente',
}

/** Interpreta una celda con manga ancha: la hoja la escriben también personas y asistentes. */
export function lee(col: Columna, v: Celda): Valor {
  if (vacia(v)) return valorVacio(col)
  switch (col.tipo) {
    case 'dinero': return typeof v === 'number' ? r2(v) : leeImporte(String(v))
    case 'numero': return typeof v === 'number' ? v : leeImporte(String(v))
    case 'fecha': return leeFecha(v)
    case 'mes': return leeMes(v)
    case 'si_no': return typeof v === 'boolean' ? v : ['si', 'true', 'verdadero', '1', 'x', '✅'].includes(plano(String(v)))
    case 'lista': { const p = plano(String(v)); return SINONIMOS[p] ?? p.replace(/\s+/g, '_') }
    default: return String(v)
  }
}

/** Valor listo para la API: los números y fechas viajan como número, el resto como texto. */
export function escribe(col: Columna, v: Valor | undefined): string | number {
  if (v === null || v === undefined || v === '') return ''
  if (col.tipo === 'fecha') return aSerial(String(v))
  if (col.tipo === 'si_no') return v ? 'sí' : 'no'
  if (col.tipo === 'dinero' || col.tipo === 'numero') return Number(v)
  return String(v)
}

export function leeFila(tabla: Tabla, cabecera: string[], celdas: Celda[]): Fila | null {
  let algo = false
  const f: Fila = {}
  for (const col of columnasDe(tabla)) {
    const i = cabecera.indexOf(col.nombre)
    const v = i < 0 ? '' : celdas[i]
    if (!vacia(v)) algo = true
    f[col.nombre] = lee(col, v)
  }
  return algo ? f : null
}

/** Busca una referencia por id o, si no, por nombre («OpenBank» vale por «openbank»). */
export function resuelveRef(filas: Fila[], v: string): string {
  if (!v || filas.some((f) => f.id === v)) return v
  const p = plano(v)
  const hit = filas.find((f) => plano(String(f.id)) === p) ?? filas.find((f) => plano(String(f.nombre ?? f.concepto ?? '')) === p)
  return hit ? String(hit.id) : v
}

