// Acceso HTTP a Google Sheets y Drive. Solo conoce celdas, no el modelo de la app.
import { ErrorRed, ErrorSesion } from '../repositorio'
import type { Celda } from './codec'

export interface InfoHoja { sheetId: number; titulo: string; filas: number; columnas: number }
export type Peticion = Record<string, unknown>

export interface ApiHojas {
  metadatos(id: string): Promise<{ titulo: string; hojas: InfoHoja[] }>
  /** Valores sin formato (las fechas llegan como número de serie). */
  leer(id: string, rangos: string[]): Promise<Celda[][][]>
  /** spreadsheets.batchUpdate: o se aplica todo o no se aplica nada. */
  lote(id: string, peticiones: Peticion[]): Promise<void>
  copiar(id: string, nombre: string): Promise<{ id: string; nombre: string }>
}

/** La app no tiene permiso sobre el documento, o no existe. */
export class ErrorAcceso extends Error {}

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'
export const enlaceHoja = (id: string) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`

export class ApiGoogle implements ApiHojas {
  constructor(private token: () => string | null, private alCaducar: () => void) {}

  private async pide<T>(url: string, cuerpo?: unknown): Promise<T> {
    for (let intento = 0; ; intento++) {
      const token = this.token()
      if (!token) throw new ErrorSesion('La sesión con Google ha caducado.')
      let r: Response
      try {
        r = await fetch(url, {
          method: cuerpo === undefined ? 'GET' : 'POST',
          headers: { Authorization: `Bearer ${token}`, ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }) },
          body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
          cache: 'no-store',
        })
      } catch { throw new ErrorRed('Sin conexión con Google.') }
      if (r.ok) return r.json() as Promise<T>
      const msg = await r.json().then((j) => j?.error?.message as string, () => '') || `Error ${r.status}`
      if (r.status === 401) { this.alCaducar(); throw new ErrorSesion('La sesión con Google ha caducado.') }
      if (r.status === 429 || (r.status === 403 && /rate|quota/i.test(msg)) || r.status >= 500) {
        if (intento < 3) { await new Promise((ok) => setTimeout(ok, 1000 * 2 ** intento + Math.random() * 500)); continue }
        throw new ErrorRed('Google está saturado; se reintentará.')
      }
      if (r.status === 404 || (r.status === 403 && !/has not been used|disabled/i.test(msg))) throw new ErrorAcceso(msg)
      throw new Error(msg)
    }
  }

  async metadatos(id: string) {
    const r = await this.pide<{ properties: { title: string }; sheets: { properties: { sheetId: number; title: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[] }>(
      `${SHEETS}/${encodeURIComponent(id)}?fields=properties.title,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`)
    return {
      titulo: r.properties.title,
      hojas: r.sheets.map(({ properties: p }) => ({ sheetId: p.sheetId, titulo: p.title, filas: p.gridProperties?.rowCount ?? 0, columnas: p.gridProperties?.columnCount ?? 0 })),
    }
  }

  async leer(id: string, rangos: string[]) {
    if (!rangos.length) return []
    const q = new URLSearchParams([...rangos.map((x) => ['ranges', x]), ['valueRenderOption', 'UNFORMATTED_VALUE'], ['dateTimeRenderOption', 'SERIAL_NUMBER']])
    const r = await this.pide<{ valueRanges: { values?: Celda[][] }[] }>(`${SHEETS}/${encodeURIComponent(id)}/values:batchGet?${q}`)
    return r.valueRanges.map((v) => v.values ?? [])
  }

  async lote(id: string, requests: Peticion[]) {
    if (requests.length) await this.pide(`${SHEETS}/${encodeURIComponent(id)}:batchUpdate`, { requests })
  }

  async copiar(id: string, nombre: string) {
    const r = await this.pide<{ id: string; name: string }>(`${DRIVE}/${encodeURIComponent(id)}/copy?fields=id,name&supportsAllDrives=true`, { name: nombre })
    return { id: r.id, nombre: r.name }
  }

  async crear(titulo: string): Promise<string> {
    const r = await this.pide<{ spreadsheetId: string }>(`${SHEETS}?fields=spreadsheetId`, {
      properties: { title: titulo, locale: 'es_ES', timeZone: 'Europe/Madrid' }, sheets: [{ properties: { title: 'LEEME' } }],
    })
    return r.spreadsheetId
  }

  /** Hojas a las que esta app ya tiene acceso (con el permiso drive.file no se ven las demás). */
  async listar(): Promise<{ id: string; nombre: string; modificada: string }[]> {
    const q = new URLSearchParams({ q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false", orderBy: 'modifiedTime desc', pageSize: '20', fields: 'files(id,name,modifiedTime)' })
    const r = await this.pide<{ files: { id: string; name: string; modifiedTime: string }[] }>(`${DRIVE}?${q}`)
    return r.files.map((f) => ({ id: f.id, nombre: f.name, modificada: f.modifiedTime }))
  }
}
