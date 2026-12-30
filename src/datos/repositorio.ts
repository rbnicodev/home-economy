// CONTRATO DE ALMACENAMIENTO
// Es lo único que la app conoce de «la base de datos». Hoy lo cumple Google Sheets
// (datos/hojas/repositorio.ts). Para pasar a SQL basta con otra clase que implemente
// `Repositorio` y con crearla en ui/conexion.ts; dominio e interfaz no cambian.
// tests/repositorio.test.ts comprueba el contrato contra cualquier implementación.
import type { Cambio, CambioFila, Estado, Fila } from '../dominio/tipos'
import { camposDistintos, mismaFila } from './filas'

/** Dato que el almacén ha podido leer, pero que alguien debería revisar. */
export interface Aviso { tabla: string; donde: string; mensaje: string }

export interface Conflicto { cambio: Cambio; filas: { fila: CambioFila; actual: Fila | null }[] }

export interface Resultado {
  estado: Estado
  avisos: Aviso[]
  /** ids de los cambios ya guardados, en orden. */
  aplicados: string[]
  /** Primer cambio que no se ha podido guardar porque otra persona tocó la misma fila. */
  conflicto?: Conflicto
}

export interface EntradaRegistro { fecha: string; quien: string; accion: string; entidad: string; entidad_id: string; campo: string; valor_anterior: string; valor_nuevo: string }

export interface Repositorio {
  /** Nombre visible del origen de datos y enlace para abrirlo, si lo hay. */
  readonly nombre: string
  readonly enlace?: string
  /** Lee todo. No debe devolver datos cacheados. */
  cargar(): Promise<Resultado>
  /**
   * Guarda los cambios en orden. Cada `Cambio` se guarda entero o no se guarda, y reintentar uno
   * ya guardado no lo duplica. Si una fila ya no coincide con `antes`, se detiene en ese cambio y
   * lo devuelve en `conflicto` sin sobrescribir nada.
   */
  guardar(cambios: Cambio[]): Promise<Resultado>
  registro(limite: number): Promise<EntradaRegistro[]>
}

/** No hay sesión o ha caducado: hay que volver a identificarse. */
export class ErrorSesion extends Error {}
/** No se ha podido llegar al servidor: se puede reintentar más tarde. */
export class ErrorRed extends Error {}

export type Decision = 'aplicar' | 'ya-aplicado' | 'respetar' | 'conflicto'

/** Regla de concurrencia compartida por todas las implementaciones. */
export function decide(f: CambioFila, actual: Fila | null): Decision {
  if (actual && f.soloSiFalta) return 'respetar'
  if (actual && mismaFila(f.tabla, actual, f.despues)) return 'ya-aplicado'
  if (!f.antes) return actual ? 'conflicto' : 'aplicar'
  return actual && mismaFila(f.tabla, actual, f.antes) ? 'aplicar' : 'conflicto'
}

const texto = (v: unknown) => (v === null || v === undefined ? '' : v === true ? 'sí' : v === false ? 'no' : String(v))

/** Líneas de auditoría de un cambio. */
export function entradasRegistro(c: Cambio, filas: { fila: CambioFila; actual: Fila | null }[]): EntradaRegistro[] {
  const base = { fecha: c.fecha, quien: 'app', accion: c.etiqueta }
  if (c.resumido) return filas.length ? [{ ...base, entidad: filas[0].fila.tabla, entidad_id: '', campo: '(varias filas)', valor_anterior: '', valor_nuevo: `${filas.length} filas` }] : []
  return filas.flatMap(({ fila, actual }) => {
    const e = { ...base, entidad: fila.tabla, entidad_id: fila.id }
    if (!actual) {
      const d = fila.despues
      return [{ ...e, campo: '(fila nueva)', valor_anterior: '', valor_nuevo: [d.concepto ?? d.nombre ?? d.valor, d.importe, d.fecha ?? d.mes].map(texto).filter(Boolean).join(' · ') }]
    }
    return camposDistintos(fila.tabla, actual, fila.despues).map((col) => ({
      ...e, campo: col.nombre, valor_anterior: texto(actual[col.nombre]), valor_nuevo: texto(fila.despues[col.nombre]),
    }))
  })
}
