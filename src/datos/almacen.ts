// Copia de trabajo de los datos: pinta al instante, encola lo que falta por guardar y sincroniza
// con el Repositorio. No sabe (ni le importa) si detrás hay una hoja de cálculo o SQL.
import { estadoVacio, type Cambio, type CambioFila, type Estado, type Fila } from '../dominio/tipos'
import { conCambios, mantenimiento, nuevoCambio } from '../dominio/acciones'
import { camposDistintos } from './filas'
import { ErrorRed, ErrorSesion, type Aviso, type Conflicto, type Repositorio } from './repositorio'

export interface Persistencia { lee<T>(clave: string): Promise<T | undefined>; guarda(clave: string, v: unknown): Promise<void>; borra(clave: string): Promise<void> }
interface Guardado { base: Estado; cola: Cambio[]; ultima: string; avisos: Aviso[] }

export type Situacion = 'inicio' | 'sincronizando' | 'al-dia' | 'sin-conexion' | 'sin-sesion' | 'error'

/** Rehace los cambios en cola de unas filas sobre su contenido actual, conservando solo los campos tocados. */
export function rebasa(cola: Cambio[], actuales: Map<string, Fila | null>): Cambio[] {
  const vistas = new Map(actuales)
  return cola.map((c) => ({
    ...c, filas: c.filas.map((f): CambioFila => {
      const k = f.tabla + '|' + f.id
      const actual = vistas.get(k)
      if (actual === undefined) return f
      let despues = f.despues
      if (actual) {
        const campos = f.antes ? camposDistintos(f.tabla, f.antes, f.despues) : camposDistintos(f.tabla, actual, f.despues)
        despues = { ...actual, ...Object.fromEntries(campos.map((x) => [x.nombre, f.despues[x.nombre]])) }
        if ('version' in f.despues) Object.assign(despues, { version: Number(actual.version || 0) + 1, modificado_en: f.despues.modificado_en })
      }
      vistas.set(k, despues)
      return { ...f, antes: actual, despues }
    }),
  }))
}

export class Almacen {
  estado: Estado = estadoVacio()
  avisos: Aviso[] = []
  cola: Cambio[] = []
  conflicto: Conflicto | null = null
  situacion: Situacion = 'inicio'
  mensaje = ''
  error: unknown = null
  ultima = ''
  private base: Estado = estadoVacio()
  private enCurso: Promise<void> | null = null
  private oyentes = new Set<() => void>()

  constructor(readonly repo: Repositorio, private disco: Persistencia, private clave: string, private hoy: () => string, private ahora = () => new Date().toISOString()) {}

  suscribe(f: () => void) { this.oyentes.add(f); return () => { this.oyentes.delete(f) } }
  private avisa() { for (const f of this.oyentes) f() }

  async abre() {
    const g = await this.disco.lee<Guardado>(this.clave)
    if (g) { this.base = { ...estadoVacio(), ...g.base }; this.cola = [...g.cola, ...this.cola]; this.ultima = g.ultima; this.avisos = g.avisos ?? [] }
    this.recalcula()
  }
  private recalcula() {
    this.estado = conCambios(this.base, this.cola.flatMap((c) => c.filas))
    this.avisa()
  }
  private persiste() { return this.disco.guarda(this.clave, { base: this.base, cola: this.cola, ultima: this.ultima, avisos: this.avisos } satisfies Guardado).catch(() => {}) }

  /** Aplica un cambio en pantalla y lo guarda en cuanto se pueda. Devuelve lo aplicado, para poder deshacerlo. */
  aplica(etiqueta: string, filas: CambioFila[]): Cambio | null {
    const c = nuevoCambio(etiqueta, filas, this.ahora())
    if (!c.filas.length) return null
    this.cola = [...this.cola, c]
    this.recalcula()
    void this.persiste().then(() => this.sincroniza())
    return c
  }

  sincroniza(): Promise<void> {
    this.enCurso ??= this.ciclo().finally(() => { this.enCurso = null })
    return this.enCurso
  }

  private async ciclo() {
    this.situacion = 'sincronizando'; this.avisa()
    try {
      for (let vuelta = 0, mantenido = false; ; vuelta++) {
        const envio = this.conflicto ? [] : this.cola
        const r = envio.length ? await this.repo.guardar(envio) : await this.repo.cargar()
        const hechos = new Set(r.aplicados)
        this.base = r.estado; this.avisos = r.avisos
        this.cola = this.cola.filter((c) => !hechos.has(c.id))
        if (r.conflicto) this.conflicto = r.conflicto
        this.ultima = this.ahora()
        this.recalcula()
        if (this.conflicto) break
        if (!mantenido && !this.cola.length) {
          mantenido = true
          const c = nuevoCambio('Generación automática', mantenimiento(this.estado, this.hoy()), this.ahora(), true)
          if (c.filas.length) { this.cola = [c]; this.recalcula() }
        }
        await this.persiste()
        if (!this.cola.length || vuelta > 20) break
      }
      this.situacion = 'al-dia'; this.mensaje = ''; this.error = null
    } catch (e) {
      this.error = e
      this.situacion = e instanceof ErrorSesion ? 'sin-sesion' : e instanceof ErrorRed ? 'sin-conexion' : 'error'
      this.mensaje = e instanceof Error ? e.message : String(e)
    }
    await this.persiste()
    this.avisa()
  }

  /** «mio»: rehace mi cambio sobre lo que hay ahora. «suyo»: descarta mi cambio entero. */
  async resuelve(quien: 'mio' | 'suyo') {
    const c = this.conflicto
    if (!c) return
    const actuales = new Map(c.filas.map((f) => [f.fila.tabla + '|' + f.fila.id, f.actual]))
    if (quien === 'suyo') {
      const malo = this.cola.find((x) => x.id === c.cambio.id)
      this.cola = this.cola.filter((x) => x.id !== c.cambio.id)
      for (const f of malo?.filas ?? []) if (!actuales.has(f.tabla + '|' + f.id)) actuales.set(f.tabla + '|' + f.id, (this.base[f.tabla] as unknown as Record<string, Fila>)[f.id] ?? null)
    }
    this.cola = rebasa(this.cola, actuales)
    this.conflicto = null
    this.recalcula()
    await this.persiste()
    await this.sincroniza()
  }

  olvida() { return this.disco.borra(this.clave) }
}
