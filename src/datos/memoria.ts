// Implementación en memoria: modo demostración y referencia mínima del contrato.
import { estadoVacio, type Cambio, type Estado, type Fila } from '../dominio/tipos'
import { decide, entradasRegistro, type EntradaRegistro, type Repositorio, type Resultado } from './repositorio'

export class RepositorioMemoria implements Repositorio {
  readonly nombre = 'Demostración'
  private log: EntradaRegistro[] = []
  constructor(public estado: Estado = estadoVacio()) {}

  async cargar(): Promise<Resultado> {
    return { estado: structuredClone(this.estado), avisos: [], aplicados: [] }
  }

  async guardar(cambios: Cambio[]): Promise<Resultado> {
    const aplicados: string[] = []
    for (const cambio of cambios) {
      const tablas = this.estado as unknown as Record<string, Record<string, Fila>>
      const filas = cambio.filas.map((fila) => ({ fila, actual: tablas[fila.tabla][fila.id] ?? null }))
      const malas = filas.filter((x) => decide(x.fila, x.actual) === 'conflicto')
      if (malas.length) return { ...(await this.cargar()), aplicados, conflicto: { cambio, filas: malas } }
      const buenas = filas.filter((x) => decide(x.fila, x.actual) === 'aplicar')
      this.log.push(...entradasRegistro(cambio, buenas))
      for (const { fila } of buenas) tablas[fila.tabla][fila.id] = structuredClone(fila.despues)
      aplicados.push(cambio.id)
    }
    return { ...(await this.cargar()), aplicados }
  }

  async registro(limite: number) { return this.log.slice(-limite).reverse() }
}
