// Imitación en memoria de las partes de la API de Google Sheets que usa la app.
import type { ApiHojas, Peticion } from '../src/datos/hojas/api'
import type { Celda } from '../src/datos/hojas/codec'

interface Pestana { sheetId: number; titulo: string; filas: number; columnas: number; celdas: Celda[][] }
type Valor = { userEnteredValue?: { stringValue?: string; numberValue?: number } }
const valor = (v: Valor): Celda => v.userEnteredValue?.stringValue ?? v.userEnteredValue?.numberValue ?? ''

export class HojaFalsa implements ApiHojas {
  copias: string[] = []
  lotes = 0
  antesDeLeer?: () => void
  constructor(public pestanas: Pestana[] = [{ sheetId: 0, titulo: 'LEEME', filas: 1000, columnas: 26, celdas: [] }]) {}
  p(t: string) { const p = this.pestanas.find((x) => x.titulo === t); if (!p) throw new Error('No existe ' + t); return p }
  /** Escribe como lo haría una persona o Muse: por nombre de columna, al final. */
  anade(t: string, fila: Record<string, Celda>) {
    const p = this.p(t)
    p.celdas.push(p.celdas[0].map((c) => fila[String(c)] ?? ''))
  }
  objetos(t: string): Record<string, Celda>[] {
    const [cab, ...filas] = this.p(t).celdas
    return filas.map((f) => Object.fromEntries(cab.map((c, i) => [String(c), f[i] ?? ''])))
  }
  async metadatos() { return { titulo: 'Prueba', hojas: this.pestanas.map(({ sheetId, titulo, filas, columnas }) => ({ sheetId, titulo, filas, columnas })) } }
  async leer(_: string, rangos: string[]) {
    return rangos.map((r) => {
      const [, t, sub] = /^'(.*)'(?:!(.*))?$/.exec(r)!
      const c = structuredClone(this.p(t.replace(/''/g, "'")).celdas)
      return sub === '1:1' ? c.slice(0, 1) : c
    })
  }
  async copiar(_: string, nombre: string) { this.copias.push(nombre); return { id: 'copia', nombre } }
  async lote(_: string, ps: Peticion[]) {
    if (!ps.length) return
    this.lotes++
    const trabajo = structuredClone(this.pestanas) // atómico: si algo falla no queda nada
    const por = (id: number) => { const p = trabajo.find((x) => x.sheetId === id); if (!p) throw new Error('sheetId desconocido ' + id); return p }
    for (const pet of ps) {
      const [op, a] = Object.entries(pet)[0] as [string, any]
      if (op === 'addSheet') {
        const { sheetId, title, gridProperties: g } = a.properties
        if (trabajo.some((x) => x.titulo === title || x.sheetId === sheetId)) throw new Error('Pestaña repetida ' + title)
        trabajo.push({ sheetId, titulo: title, filas: g.rowCount, columnas: g.columnCount, celdas: [] })
      } else if (op === 'appendDimension') por(a.sheetId).columnas += a.length
      else if (op === 'updateCells') {
        const p = por(a.start.sheetId)
        a.rows.forEach((r: { values: Valor[] }, i: number) => r.values.forEach((v, j) => {
          const f = a.start.rowIndex + i, c = a.start.columnIndex + j
          if (c < 0 || f >= p.filas || c >= p.columnas) throw new Error(`Fuera de la cuadrícula: ${p.titulo} ${f},${c}`)
          while (p.celdas.length <= f) p.celdas.push([])
          while (p.celdas[f].length < c) p.celdas[f].push('')
          p.celdas[f][c] = valor(v)
        }))
      } else if (op === 'appendCells') {
        const p = por(a.sheetId)
        for (const r of a.rows) { if (r.values.length > p.columnas) throw new Error('Demasiadas columnas'); p.celdas.push(r.values.map(valor)); p.filas = Math.max(p.filas, p.celdas.length) }
      } else if (op === 'repeatCell' || op === 'setDataValidation') por(a.range.sheetId)
      else if (op === 'updateSheetProperties') Object.assign(por(a.properties.sheetId), { filas: a.properties.gridProperties.rowCount, columnas: a.properties.gridProperties.columnCount })
      else throw new Error('Petición no soportada: ' + op)
    }
    this.pestanas = trabajo
  }
}
