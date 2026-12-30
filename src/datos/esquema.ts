// Definición única de la «base de datos». De aquí salen las pestañas y columnas que la app
// comprueba (y crea si faltan), la lectura y escritura de celdas y la pestaña LEEME.

export const VERSION_ESQUEMA = 1

export type TipoColumna = 'texto' | 'dinero' | 'numero' | 'fecha' | 'mes' | 'si_no' | 'lista'
export interface Columna {
  nombre: string
  tipo: TipoColumna
  desc: string
  /** Valores admitidos (tipo «lista»). */
  opciones?: string[]
  /** Tabla a la que apunta (clave ajena). */
  ref?: Tabla
  /** Valor que se asume si la celda está vacía. */
  defecto?: string | number | boolean
}

const c = (nombre: string, tipo: TipoColumna, desc: string, extra: Partial<Columna> = {}): Columna => ({ nombre, tipo, desc, ...extra })

const control: Columna[] = [
  c('notas', 'texto', 'Texto libre'),
  c('modificado_en', 'texto', 'Última modificación (fecha y hora ISO)'),
  c('version', 'numero', 'Contador: súmale 1 cada vez que cambies la fila', { defecto: 1 }),
  c('borrado', 'si_no', 'Borrado lógico: pon «sí» en vez de eliminar la fila', { defecto: false }),
]

export const PATRONES = ['mensual', 'bimensual', 'trimestral', 'semestral', 'anual', 'meses_concretos', 'lectivo']

export const ESQUEMA = {
  Config: {
    clave: 'clave',
    desc: 'Ajustes generales, uno por fila.',
    columnas: [
      c('clave', 'texto', 'Nombre del ajuste'),
      c('valor', 'texto', 'Valor'),
      c('descripcion', 'texto', 'Para qué sirve'),
    ],
  },
  Cuentas: {
    clave: 'id',
    desc: 'Bancos y efectivo.',
    columnas: [
      c('id', 'texto', 'Identificador estable'),
      c('nombre', 'texto', 'Nombre visible'),
      c('tipo', 'lista', 'Tipo de cuenta', { opciones: ['banco', 'efectivo', 'otro'], defecto: 'banco' }),
      c('saldo_inicial', 'dinero', 'Saldo de partida', { defecto: 0 }),
      c('fecha_saldo_inicial', 'fecha', 'Lo pagado antes de esta fecha ya está incluido en el saldo inicial'),
      c('orden', 'numero', 'Orden de visualización', { defecto: 0 }),
      c('activa', 'si_no', 'Sí/no', { defecto: true }),
      ...control,
    ],
  },
  Categorias: {
    clave: 'id',
    desc: 'Categorías de gasto variable.',
    columnas: [
      c('id', 'texto', 'Identificador estable'),
      c('nombre', 'texto', 'Nombre visible'),
      c('presupuesto_habitual', 'dinero', 'Importe mensual en positivo; vacío si no tiene presupuesto'),
      c('cuenta_defecto', 'texto', 'Cuenta de la que se reserva el presupuesto', { ref: 'Cuentas' }),
      c('icono', 'texto', 'Emoji opcional'),
      c('orden', 'numero', 'Orden de visualización', { defecto: 0 }),
      c('activa', 'si_no', 'Sí/no', { defecto: true }),
      ...control,
    ],
  },
  Deudas: {
    clave: 'id',
    desc: 'Préstamos y financiaciones. Sus cuotas las genera la serie enlazada.',
    columnas: [
      c('id', 'texto', 'Identificador'),
      c('nombre', 'texto', 'Nombre o acreedor'),
      c('cuenta_id', 'texto', 'Cuenta de cargo', { ref: 'Cuentas' }),
      c('cuota', 'dinero', 'Importe de la cuota, en positivo'),
      c('dia_mes', 'numero', 'Día de cargo'),
      c('capital_pendiente', 'dinero', 'En positivo; vacío si no se conoce'),
      c('fecha_fin', 'fecha', 'Última cuota prevista'),
      c('serie_id', 'texto', 'Serie que genera las cuotas'),
      ...control,
    ],
  },
  Series: {
    clave: 'id',
    desc: 'Ingresos y gastos fijos. La app crea en Movimientos una fila por ocurrencia.',
    columnas: [
      c('id', 'texto', 'Identificador'),
      c('concepto', 'texto', 'Nombre visible'),
      c('tipo', 'lista', 'ingreso o gasto', { opciones: ['ingreso', 'gasto'] }),
      c('cuenta_id', 'texto', 'Cuenta de cargo o abono', { ref: 'Cuentas' }),
      c('importe', 'dinero', 'CON SIGNO: ingreso positivo, gasto negativo'),
      c('importe_estimado', 'si_no', '«sí» si el importe varía (luz, agua…)', { defecto: false }),
      c('dia_mes', 'numero', 'Día habitual (1-31; se ajusta a fin de mes)', { defecto: 1 }),
      c('patron', 'lista', 'Cada cuánto se repite', { opciones: PATRONES, defecto: 'mensual' }),
      c('meses', 'texto', 'Solo para meses_concretos o lectivo. Ej.: 1,3,5'),
      c('fecha_inicio', 'fecha', 'Mes de la primera ocurrencia'),
      c('fecha_fin', 'fecha', 'Mes de la última; vacío = no caduca'),
      c('num_cuotas', 'numero', 'Alternativa a fecha_fin'),
      c('importe_ultima_cuota', 'dinero', 'Con signo; solo si difiere'),
      c('desfase_mes_presupuesto', 'numero', '1 si cuenta para el mes siguiente (nómina)', { defecto: 0 }),
      c('categoria_id', 'texto', 'Solo si consume el presupuesto de una categoría', { ref: 'Categorias' }),
      c('deuda_id', 'texto', 'Si es la cuota de una deuda', { ref: 'Deudas' }),
      ...control,
    ],
  },
  Sobres: {
    clave: 'id',
    desc: 'Presupuestos puntuales con nombre propio.',
    columnas: [
      c('id', 'texto', 'Identificador'),
      c('nombre', 'texto', 'Nombre visible'),
      c('importe_asignado', 'dinero', 'Total asignado, en positivo', { defecto: 0 }),
      c('fecha_objetivo', 'fecha', 'Fecha del evento'),
      c('estado', 'lista', 'abierto o cerrado', { opciones: ['abierto', 'cerrado'], defecto: 'abierto' }),
      ...control,
    ],
  },
  Movimientos: {
    clave: 'id',
    desc: 'La tabla central: todo lo previsto y todo lo ocurrido.',
    columnas: [
      c('id', 'texto', 'Identificador; puedes dejarlo vacío y la app lo pone'),
      c('fecha', 'fecha', 'Cuándo entra o sale el dinero'),
      c('mes_presupuesto', 'mes', 'aaaa-mm; vacío = el mes de la fecha'),
      c('concepto', 'texto', 'Comercio o descripción'),
      c('tipo', 'lista', 'Clase de movimiento', { opciones: ['ingreso', 'gasto', 'traspaso', 'ajuste'] }),
      c('cuenta_id', 'texto', 'Cuenta (la que envía, en un traspaso)', { ref: 'Cuentas' }),
      c('cuenta_destino_id', 'texto', 'Solo en traspasos: la que recibe', { ref: 'Cuentas' }),
      c('categoria_id', 'texto', 'Categoría, si aplica', { ref: 'Categorias' }),
      c('sobre_id', 'texto', 'Sobre, si aplica', { ref: 'Sobres' }),
      c('serie_id', 'texto', 'Serie de la que procede', { ref: 'Series' }),
      c('deuda_id', 'texto', 'Deuda a la que afecta', { ref: 'Deudas' }),
      c('periodo', 'mes', 'aaaa-mm de la ocurrencia de la serie'),
      c('importe', 'dinero', 'CON SIGNO: ingreso positivo, gasto y traspaso negativo'),
      c('estado', 'lista', 'pendiente o pagado', { opciones: ['pendiente', 'pagado'], defecto: 'pendiente' }),
      c('es_estimado', 'si_no', '«sí» si el importe es una previsión', { defecto: false }),
      c('origen_dato', 'lista', 'Quién lo apuntó', { opciones: ['app', 'muse', 'importacion', 'manual_hoja'], defecto: 'manual_hoja' }),
      c('creado_en', 'texto', 'Fecha y hora de creación (ISO)'),
      ...control,
    ],
  },
  PresupuestosMes: {
    clave: 'id',
    desc: 'Presupuesto de una categoría en un mes. Sin fila, vale el presupuesto habitual.',
    columnas: [
      c('id', 'texto', 'aaaa-mm_categoria; puedes dejarlo vacío'),
      c('mes', 'mes', 'aaaa-mm'),
      c('categoria_id', 'texto', 'Categoría', { ref: 'Categorias' }),
      c('importe', 'dinero', 'Presupuesto de ese mes, en positivo', { defecto: 0 }),
      c('cuenta_id', 'texto', 'Cuenta asignada ese mes', { ref: 'Cuentas' }),
      c('liquidado', 'si_no', '«sí» = ya no se espera más gasto; deja de reservarse lo que queda', { defecto: false }),
      ...control,
    ],
  },
  Cierres: {
    clave: 'id',
    desc: 'Cifras congeladas de los meses cerrados.',
    columnas: [
      c('id', 'texto', 'aaaa-mm'),
      c('cerrado_en', 'texto', 'Cuándo se cerró'),
      c('total', 'dinero', 'TOTAL del mes'),
      c('ingresos', 'dinero', 'Ingresos'),
      c('gastos', 'dinero', 'Gastos (negativo)'),
      c('ajustes', 'dinero', 'Ajustes de cuadre'),
      c('ahorro', 'dinero', 'TOTAL menos el del mes anterior'),
      c('liquidez', 'dinero', 'Lo que quedaba pendiente'),
      c('detalle', 'texto', 'Saldos y categorías en JSON'),
      ...control,
    ],
  },
  Registro: {
    clave: 'id',
    desc: 'Historial de cambios: una fila por campo modificado.',
    columnas: [
      c('id', 'texto', 'Identificador'),
      c('fecha', 'texto', 'Fecha y hora (ISO)'),
      c('quien', 'texto', 'app, muse o usuario'),
      c('accion', 'texto', 'Qué se hizo'),
      c('entidad', 'texto', 'Pestaña'),
      c('entidad_id', 'texto', 'id de la fila'),
      c('campo', 'texto', 'Columna'),
      c('valor_anterior', 'texto', ''),
      c('valor_nuevo', 'texto', ''),
    ],
  },
} satisfies Record<string, { clave: string; desc: string; columnas: Columna[] }>

export type Tabla = 'Config' | 'Cuentas' | 'Categorias' | 'Deudas' | 'Series' | 'Sobres' | 'Movimientos' | 'PresupuestosMes' | 'Cierres' | 'Registro'
export const TABLAS = Object.keys(ESQUEMA) as Tabla[]
/** Tablas que la app carga en memoria (el Registro solo se lee al abrir el historial). */
export const TABLAS_DATOS = TABLAS.filter((t) => t !== 'Registro')
export const columnasDe = (t: Tabla): Columna[] => ESQUEMA[t].columnas
export const claveDe = (t: Tabla): string => ESQUEMA[t].clave

export const CONFIG_INICIAL: [string, string, string][] = [
  ['esquema_version', String(VERSION_ESQUEMA), 'Versión de la estructura de esta hoja. No tocar.'],
  ['moneda', 'EUR', 'Moneda (informativo)'],
  ['horizonte_meses', '12', 'Cuántos meses por delante se escriben los movimientos fijos en la hoja'],
  ['meses_lectivos', '9,10,11,12,1,2,3,4,5,6', 'Meses del patrón «lectivo»'],
]
