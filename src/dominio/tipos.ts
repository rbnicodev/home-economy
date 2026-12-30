import type { Tabla } from '../datos/esquema'

interface Control { id: string; notas: string; modificado_en: string; version: number; borrado: boolean }
export interface Cuenta extends Control { nombre: string; tipo: string; saldo_inicial: number; fecha_saldo_inicial: string; orden: number; activa: boolean }
export interface Categoria extends Control { nombre: string; presupuesto_habitual: number | null; cuenta_defecto: string; icono: string; orden: number; activa: boolean }
export interface Serie extends Control {
  concepto: string; tipo: 'ingreso' | 'gasto'; cuenta_id: string; importe: number; importe_estimado: boolean; dia_mes: number
  patron: string; meses: string; fecha_inicio: string; fecha_fin: string; num_cuotas: number | null; importe_ultima_cuota: number | null
  desfase_mes_presupuesto: number; categoria_id: string; deuda_id: string
}
export type TipoMov = 'ingreso' | 'gasto' | 'traspaso' | 'ajuste'
export interface Movimiento extends Control {
  fecha: string; mes_presupuesto: string; concepto: string; tipo: TipoMov; cuenta_id: string; cuenta_destino_id: string
  categoria_id: string; sobre_id: string; serie_id: string; deuda_id: string; periodo: string; importe: number
  estado: 'pendiente' | 'pagado'; es_estimado: boolean; origen_dato: string; creado_en: string
}
export interface PresupuestoMes extends Control { mes: string; categoria_id: string; importe: number; cuenta_id: string; liquidado: boolean }
export interface Sobre extends Control { nombre: string; importe_asignado: number; fecha_objetivo: string; estado: 'abierto' | 'cerrado' }
export interface Deuda extends Control { nombre: string; cuenta_id: string; cuota: number | null; dia_mes: number | null; capital_pendiente: number | null; fecha_fin: string; serie_id: string }
export interface Cierre extends Control { cerrado_en: string; total: number; ingresos: number; gastos: number; ajustes: number; ahorro: number; liquidez: number; detalle: string }
export interface FilaConfig { clave: string; valor: string; descripcion: string }

export interface Estado {
  Config: Record<string, FilaConfig>
  Cuentas: Record<string, Cuenta>
  Categorias: Record<string, Categoria>
  Deudas: Record<string, Deuda>
  Series: Record<string, Serie>
  Sobres: Record<string, Sobre>
  Movimientos: Record<string, Movimiento>
  PresupuestosMes: Record<string, PresupuestoMes>
  Cierres: Record<string, Cierre>
}
export type TablaDatos = keyof Estado
export type Fila = Record<string, string | number | boolean | null>

export const estadoVacio = (): Estado => ({
  Config: {}, Cuentas: {}, Categorias: {}, Deudas: {}, Series: {}, Sobres: {}, Movimientos: {}, PresupuestosMes: {}, Cierres: {},
})

/** Cambio de una fila: `antes` es null si la fila es nueva. */
export interface CambioFila {
  tabla: Exclude<Tabla, 'Registro'>
  id: string
  antes: Fila | null
  despues: Fila
  /** Filas que genera la app (ocurrencias de series): si ya existen en la hoja, se respetan. */
  soloSiFalta?: boolean
}
/** Conjunto de cambios que se guarda entero o no se guarda. */
export interface Cambio { id: string; etiqueta: string; fecha: string; filas: CambioFila[]; resumido?: boolean }
