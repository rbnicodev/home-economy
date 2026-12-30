// Estado global de la interfaz: almacén abierto, ruta, mes elegido, avisos y diálogos.
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { Almacen } from '../datos/almacen'
import { hoyISO, mesDe, nombreMes, sumaMes } from '../lib/fechas'
import { deshacer, mesesCerradosAfectados } from '../dominio/acciones'
import { Calculo } from '../dominio/calculos'
import type { CambioFila } from '../dominio/tipos'

export interface Opcion { valor: string; texto: string; clase?: string }
interface Global {
  almacen: Almacen | null
  mes: string
  pan: { texto: string; accion?: { texto: string; hacer: () => void } } | null
  dialogo: { titulo: string; texto?: string; opciones: Opcion[]; responde: (v: string) => void } | null
}
export const g: Global = { almacen: null, mes: mesDe(hoyISO()), pan: null, dialogo: null }

const oyentes = new Set<() => void>()
export const repinta = () => { for (const f of oyentes) f() }

export function useGlobal() {
  const [, set] = useState(0)
  useEffect(() => {
    const f = () => set((n) => n + 1)
    oyentes.add(f); addEventListener('hashchange', f)
    return () => { oyentes.delete(f); removeEventListener('hashchange', f) }
  }, [])
  return g
}

/** Datos y cálculos listos para pintar. */
export function useDatos() {
  useGlobal()
  const a = g.almacen!, hoy = hoyISO(), hasta = g.mes > sumaMes(mesDe(hoy), 12) ? g.mes : sumaMes(mesDe(hoy), 12)
  const c = useMemo(() => new Calculo(a.estado, hoy, hasta), [a.estado, hoy, hasta])
  return { a, e: a.estado, c, hoy, mes: g.mes }
}

export const ve = (ruta: string, reemplaza = false) => (reemplaza ? location.replace('#' + ruta) : (location.hash = ruta))
export function ruta() {
  const [camino, q] = (location.hash.slice(1) || '/resumen').split('?')
  return { partes: camino.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(q) }
}
export const vuelve = () => (history.length > 1 ? history.back() : ve('/resumen', true))
export const eligeMes = (m: string) => { g.mes = m; repinta() }

let reloj = 0
export function avisaPan(texto: string, accion?: { texto: string; hacer: () => void }) {
  clearTimeout(reloj)
  g.pan = { texto, accion }; repinta()
  reloj = window.setTimeout(() => { g.pan = null; repinta() }, accion ? 8000 : 4000)
}

export function pregunta(titulo: string, opciones: Opcion[], texto?: string): Promise<string> {
  return new Promise((ok) => {
    g.dialogo = { titulo, texto, opciones, responde: (v) => { g.dialogo = null; repinta(); ok(v) } }
    repinta()
  })
}
export const confirma = async (titulo: string, si: string, texto?: string, peligro = false) =>
  (await pregunta(titulo, [{ valor: 'si', texto: si, clase: peligro ? 'peligro' : '' }, { valor: '', texto: 'Cancelar', clase: 'dos' }], texto)) === 'si'

/** Guarda con aviso y «Deshacer». Pide confirmación si se corrige un mes cerrado. */
export async function guarda(etiqueta: string, filas: CambioFila[], opciones: { mudo?: boolean; cierre?: boolean } = {}): Promise<boolean> {
  const a = g.almacen!
  const cerrados = opciones.cierre ? [] : mesesCerradosAfectados(a.estado, filas)
  if (cerrados.length && !(await confirma(`${nombreMes(cerrados[0])} está cerrado`, 'Corregir igualmente', 'Las cifras del cierre se conservan y la corrección queda anotada en el historial.'))) return false
  const c = a.aplica(etiqueta + (cerrados.length ? ` (corrección en mes cerrado ${cerrados.join(', ')})` : ''), filas)
  if (c && !opciones.mudo) avisaPan(etiqueta, { texto: 'Deshacer', hacer: () => { g.pan = null; a.aplica('Deshacer: ' + etiqueta, deshacer(c.filas)); repinta() } })
  return true
}
