// Google Sheets como base de datos relacional: una pestaña por tabla.
import { estadoVacio, type Cambio, type Estado, type Fila } from '../../dominio/tipos'
import { claveDe, columnasDe, TABLAS_DATOS, type Tabla } from '../esquema'
import { completa, idParaFila } from '../filas'
import { decide, entradasRegistro, type Aviso, type EntradaRegistro, type Repositorio, type Resultado } from '../repositorio'
import { enlaceHoja, type ApiHojas, type Peticion } from './api'
import { escribe, lee, leeFila, resuelveRef, vacia, type Celda } from './codec'
import { cabeceraLimpia, celda, rango, ubicaTablas, type Ubicacion } from './estructura'

interface FilaHoja { indice: number | null; fila: Fila; sucias: Set<string>; sinId?: boolean }
type Lectura = Record<string, { u: Ubicacion; filas: FilaHoja[]; porId: Map<string, FilaHoja> }>

export class RepositorioHojas implements Repositorio {
  readonly enlace: string
  private ubicacion: Partial<Record<Tabla, Ubicacion>> | null = null
  constructor(private api: ApiHojas, readonly id: string, readonly nombre: string) { this.enlace = enlaceHoja(id) }

  private async lee(): Promise<{ datos: Lectura; avisos: Aviso[] }> {
    const { tablas } = await ubicaTablas(this.api, this.id)
    this.ubicacion = tablas
    const nombres = [...TABLAS_DATOS, 'Registro' as Tabla]
    for (const t of nombres) {
      const faltan = tablas[t] ? columnasDe(t).filter((c) => !tablas[t]!.cabecera.includes(c.nombre)) : [{ nombre: 'la pestaña entera' }]
      if (faltan.length) throw new ErrorEstructura(`En la pestaña «${t}» falta: ${faltan.map((c) => c.nombre).join(', ')}.`)
    }
    const valores = await this.api.leer(this.id, TABLAS_DATOS.map((t) => rango(tablas[t]!.info.titulo)))
    const avisos: Aviso[] = []
    const datos: Lectura = {}
    TABLAS_DATOS.forEach((t, k) => {
      const u = tablas[t]!
      // La cabecera se toma de esta misma lectura: así no hay desfase si alguien mueve columnas.
      const cabecera = cabeceraLimpia(valores[k][0])
      u.cabecera = cabecera.length >= u.cabecera.length ? cabecera : u.cabecera
      const filas: FilaHoja[] = []
      valores[k].slice(1).forEach((celdas, i) => {
        const fila = leeFila(t, u.cabecera, celdas)
        if (!fila) return
        filas.push({ indice: i + 1, fila, sucias: new Set() })
        this.revisaCeldas(t, u.cabecera, celdas, i + 2, avisos)
      })
      datos[t] = { u, filas, porId: new Map() }
    })
    this.enlazaReferencias(datos, avisos)
    await this.identifica(datos, avisos)
    return { datos, avisos }
  }

  private revisaCeldas(t: Tabla, cabecera: string[], celdas: Celda[], n: number, avisos: Aviso[]) {
    for (const c of columnasDe(t)) {
      const v = celdas[cabecera.indexOf(c.nombre)]
      if (vacia(v)) continue
      const leido = lee(c, v)
      const malo = ((c.tipo === 'fecha' || c.tipo === 'mes') && leido === '') || ((c.tipo === 'dinero' || c.tipo === 'numero') && leido === null) || (c.opciones && !c.opciones.includes(String(leido)))
      if (malo) avisos.push({ tabla: t, donde: `fila ${n}, ${c.nombre}`, mensaje: `No entiendo «${v}».` })
    }
  }

  private enlazaReferencias(datos: Lectura, avisos: Aviso[]) {
    // Las cuentas y categorías sin id reciben el suyo antes de enlazar, para poder citarlas ya.
    for (const t of ['Cuentas', 'Categorias'] as const) {
      const usados = new Set(datos[t].filas.map((f) => String(f.fila.id ?? '')))
      for (const f of datos[t].filas) if (!f.fila.id) { f.fila.id = idParaFila(t, f.fila, usados); usados.add(String(f.fila.id)); f.sinId = true }
    }
    for (const t of TABLAS_DATOS) for (const c of columnasDe(t)) {
      if (!c.ref) continue
      const destino = datos[c.ref].filas.map((f) => f.fila)
      const ids = new Set(destino.map((f) => f.id))
      for (const f of datos[t].filas) {
        const v = String(f.fila[c.nombre] ?? '')
        if (!v || ids.has(v)) continue
        const id = resuelveRef(destino, v)
        f.fila[c.nombre] = id
        if (!ids.has(id) && !f.fila.borrado) avisos.push({ tabla: t, donde: `fila ${f.indice! + 1}, ${c.nombre}`, mensaje: `«${v}» no existe en ${c.ref}.` })
      }
    }
    for (const t of TABLAS_DATOS) for (const f of datos[t].filas) completa(t, f.fila)
  }

  /** Pone id a las filas escritas a mano y separa los movimientos copiados con el mismo id. */
  private async identifica(datos: Lectura, avisos: Aviso[]) {
    const peticiones: Peticion[] = []
    for (const t of TABLAS_DATOS) {
      const { u, filas, porId } = datos[t]
      const clave = claveDe(t)
      const usados = new Set(filas.map((f) => String(f.fila[clave] ?? '')))
      for (const f of filas) {
        let id = String(f.fila[clave] ?? '')
        const repetido = id !== '' && porId.has(id)
        if (repetido && t !== 'Movimientos') {
          avisos.push({ tabla: t, donde: `fila ${f.indice! + 1}`, mensaje: `Clave repetida («${id}»): se usa solo la primera.` })
          continue
        }
        if (!id || repetido || f.sinId) {
          if (t === 'Config') continue
          if (!f.sinId) id = idParaFila(t, f.fila, usados)
          usados.add(id)
          f.fila[clave] = id
          peticiones.push({ updateCells: { start: { sheetId: u.info.sheetId, rowIndex: f.indice, columnIndex: u.cabecera.indexOf(clave) }, fields: 'userEnteredValue', rows: [{ values: [celda(id)] }] } })
        }
        porId.set(id, f)
      }
    }
    await this.api.lote(this.id, peticiones)
  }

  private estadoDe(datos: Lectura): Estado {
    const e = estadoVacio() as unknown as Record<string, Record<string, Fila>>
    for (const t of TABLAS_DATOS) for (const [id, f] of datos[t].porId) e[t][id] = { ...f.fila }
    return e as unknown as Estado
  }

  async cargar(): Promise<Resultado> {
    const { datos, avisos } = await this.lee()
    return { estado: this.estadoDe(datos), avisos, aplicados: [] }
  }

  async guardar(cambios: Cambio[]): Promise<Resultado> {
    // Se relee justo antes de escribir: las filas se localizan por id, no por posición,
    // y se comprueba que siguen como estaban cuando se editaron.
    const { datos, avisos } = await this.lee()
    const aplicados: string[] = []
    const registro: EntradaRegistro[] = []
    let conflicto: Resultado['conflicto']
    for (const cambio of cambios) {
      const filas = cambio.filas.map((fila) => ({ fila, actual: datos[fila.tabla].porId.get(fila.id)?.fila ?? null }))
      const malas = filas.filter((x) => decide(x.fila, x.actual) === 'conflicto')
      if (malas.length) { conflicto = { cambio, filas: malas.map((m) => ({ ...m, actual: m.actual && { ...m.actual } })) }; break }
      const buenas = filas.filter((x) => decide(x.fila, x.actual) === 'aplicar')
      registro.push(...entradasRegistro(cambio, buenas))
      for (const { fila } of buenas) {
        const tabla = datos[fila.tabla]
        const f = tabla.porId.get(fila.id)
        if (!f) {
          const nueva: FilaHoja = { indice: null, fila: { ...fila.despues }, sucias: new Set() }
          tabla.filas.push(nueva); tabla.porId.set(fila.id, nueva)
        } else {
          for (const c of columnasDe(fila.tabla)) if (f.fila[c.nombre] !== fila.despues[c.nombre]) f.sucias.add(c.nombre)
          f.fila = { ...fila.despues }
        }
      }
      aplicados.push(cambio.id)
    }
    await this.api.lote(this.id, this.peticiones(datos, registro))
    return { estado: this.estadoDe(datos), avisos, aplicados, conflicto }
  }

  private peticiones(datos: Lectura, registro: EntradaRegistro[]): Peticion[] {
    const p: Peticion[] = []
    const comoFila = (t: Tabla, cabecera: string[], f: Fila) => {
      const cols = new Map(columnasDe(t).map((c) => [c.nombre, c]))
      return { values: cabecera.map((n) => celda(cols.has(n) ? escribe(cols.get(n)!, f[n]) : '')) }
    }
    // Las modificaciones van antes que las altas: no dependen de cuántas filas se añadan.
    for (const t of TABLAS_DATOS) {
      const { u, filas } = datos[t]
      for (const f of filas) if (f.indice !== null) for (const n of f.sucias) {
        const c = columnasDe(t).find((x) => x.nombre === n)!
        p.push({ updateCells: { start: { sheetId: u.info.sheetId, rowIndex: f.indice, columnIndex: u.cabecera.indexOf(n) }, fields: 'userEnteredValue', rows: [{ values: [celda(escribe(c, f.fila[n]))] }] } })
      }
    }
    for (const t of TABLAS_DATOS) {
      const { u, filas } = datos[t]
      const nuevas = filas.filter((f) => f.indice === null)
      if (nuevas.length) p.push({ appendCells: { sheetId: u.info.sheetId, fields: 'userEnteredValue', rows: nuevas.map((f) => comoFila(t, u.cabecera, f.fila)) } })
    }
    if (registro.length) {
      const u = this.ubicacion!.Registro!
      p.push({ appendCells: { sheetId: u.info.sheetId, fields: 'userEnteredValue', rows: registro.map((r) => comoFila('Registro', u.cabecera, { id: crypto.randomUUID(), ...r })) } })
    }
    return p
  }

  async registro(limite: number): Promise<EntradaRegistro[]> {
    const { tablas } = await ubicaTablas(this.api, this.id)
    const u = tablas.Registro
    if (!u) return []
    const [v] = await this.api.leer(this.id, [rango(u.info.titulo)])
    return v.slice(1).slice(-limite).reverse().map((f) => leeFila('Registro', u.cabecera, f)).filter((f) => f !== null) as unknown as EntradaRegistro[]
  }
}

/** Alguien ha quitado o renombrado una pestaña o columna que hace falta. */
export class ErrorEstructura extends Error {}
