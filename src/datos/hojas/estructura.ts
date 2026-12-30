// Comprueba que la hoja tiene las pestañas y columnas necesarias y prepara lo que falte.
// Nunca borra, renombra ni reordena nada: solo añade.
import { plano } from '../../lib/texto'
import { columnasDe, CONFIG_INICIAL, ESQUEMA, TABLAS, type Columna, type Tabla } from '../esquema'
import type { ApiHojas, InfoHoja, Peticion } from './api'
import type { Celda } from './codec'

export interface PlanEstructura {
  titulo: string
  /** La hoja ya contenía algo: hay que hacer copia de seguridad antes de escribir. */
  teniaDatos: boolean
  pestanasNuevas: string[]
  columnasNuevas: { tabla: string; columnas: string[] }[]
  /** Meses del formato antiguo «Pres.AAMM», por si se quieren importar. */
  mesesAntiguos: string[]
  peticiones: Peticion[]
}

export const rango = (titulo: string, r = '') => `'${titulo.replace(/'/g, "''")}'${r ? '!' + r : ''}`
export const celda = (v: string | number) => ({ userEnteredValue: v === '' ? {} : typeof v === 'number' ? { numberValue: v } : { stringValue: v } })
export const cabeceraLimpia = (fila: Celda[] | undefined) => (fila ?? []).map((v) => plano(String(v ?? '')).replace(/\s+/g, '_'))

export function letra(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

export interface Ubicacion { info: InfoHoja; cabecera: string[] }

export async function ubicaTablas(api: ApiHojas, id: string) {
  const meta = await api.metadatos(id)
  const busca = (t: string) => meta.hojas.find((h) => plano(h.titulo) === plano(t))
  const presentes = TABLAS.filter((t) => busca(t))
  const cabeceras = await api.leer(id, presentes.map((t) => rango(busca(t)!.titulo, '1:1')))
  const tablas: Partial<Record<Tabla, Ubicacion>> = {}
  presentes.forEach((t, i) => { tablas[t] = { info: busca(t)!, cabecera: cabeceraLimpia(cabeceras[i][0]) } })
  return { meta, tablas, leeme: busca('LEEME') }
}

const FORMATO: Partial<Record<Columna['tipo'], object>> = {
  dinero: { type: 'NUMBER', pattern: '#,##0.00\\ "€"' },
  fecha: { type: 'DATE', pattern: 'dd/mm/yyyy' },
  // Como texto, para que Sheets no convierta «2027-01» o «1,3,5» en una fecha o un número.
  mes: { type: 'TEXT' },
  texto: { type: 'TEXT' },
}

function preparaColumna(sheetId: number, i: number, col: Columna, tablaRef: string | undefined): Peticion[] {
  const range = { sheetId, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 }
  const p: Peticion[] = []
  const formato = FORMATO[col.tipo]
  if (formato) p.push({ repeatCell: { range, cell: { userEnteredFormat: { numberFormat: formato } }, fields: 'userEnteredFormat.numberFormat' } })
  const opciones = col.tipo === 'si_no' ? ['sí', 'no'] : col.opciones
  const condition = opciones
    ? { type: 'ONE_OF_LIST', values: opciones.map((o) => ({ userEnteredValue: o })) }
    : tablaRef ? { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: `=${rango(tablaRef, 'A2:A')}` }] } : null
  // No estricta: avisa, pero no impide escribir otra cosa.
  if (condition) p.push({ setDataValidation: { range, rule: { condition, strict: false, showCustomUi: true } } })
  return p
}

let semilla = Date.now() % 1e8
const nuevoSheetId = () => 1e8 + ((semilla += 7919) % 1e9)

export async function planificaEstructura(api: ApiHojas, id: string): Promise<PlanEstructura> {
  const { meta, tablas, leeme } = await ubicaTablas(api, id)
  const plan: PlanEstructura = {
    titulo: meta.titulo, pestanasNuevas: [], columnasNuevas: [], peticiones: [],
    teniaDatos: meta.hojas.some((h) => h !== leeme),
    mesesAntiguos: meta.hojas.map((h) => h.titulo).filter((t) => /^Pres\.\d{4}$/.test(t)).sort(),
  }
  const despues: Peticion[] = []
  for (const t of TABLAS) {
    let u = tablas[t]
    if (!u) {
      const sheetId = nuevoSheetId()
      plan.pestanasNuevas.push(t)
      plan.peticiones.push({ addSheet: { properties: { sheetId, title: t, gridProperties: { rowCount: 200, columnCount: columnasDe(t).length, frozenRowCount: 1 } } } })
      u = { info: { sheetId, titulo: t, filas: 200, columnas: columnasDe(t).length }, cabecera: [] }
    }
    const { info, cabecera } = u
    const faltan = columnasDe(t).filter((c) => !cabecera.includes(c.nombre))
    if (!faltan.length) continue
    if (tablas[t]) plan.columnasNuevas.push({ tabla: t, columnas: faltan.map((c) => c.nombre) })
    const desde = cabecera.length
    if (desde + faltan.length > info.columnas)
      plan.peticiones.push({ appendDimension: { sheetId: info.sheetId, dimension: 'COLUMNS', length: desde + faltan.length - info.columnas } })
    plan.peticiones.push({
      updateCells: {
        start: { sheetId: info.sheetId, rowIndex: 0, columnIndex: desde }, fields: 'userEnteredValue,userEnteredFormat.textFormat.bold',
        rows: [{ values: faltan.map((c) => ({ ...celda(c.nombre), userEnteredFormat: { textFormat: { bold: true } } })) }],
      },
    })
    // Los desplegables apuntan a otras pestañas: se añaden cuando ya existen todas.
    faltan.forEach((c, k) => {
      const colId = c.ref && (tablas[c.ref]?.cabecera.indexOf('id') ?? 0)
      despues.push(...preparaColumna(info.sheetId, desde + k, c, colId === 0 ? tablas[c.ref!]?.info.titulo ?? c.ref : undefined))
    })
  }
  plan.peticiones.push(...despues)

  let config: Celda[][] = []
  if (tablas.Config) config = (await api.leer(id, [rango(tablas.Config.info.titulo)]))[0]
  const cab = tablas.Config?.cabecera ?? []
  const iClave = Math.max(0, cab.indexOf('clave'))
  const claves = new Set(config.slice(1).map((f) => String(f[iClave] ?? '')))
  const faltan = CONFIG_INICIAL.filter(([k]) => !claves.has(k))
  if (faltan.length) {
    const orden = [...cab, ...columnasDe('Config').map((c) => c.nombre).filter((n) => !cab.includes(n))]
    plan.peticiones.push({
      appendCells: {
        sheetId: tablas.Config?.info.sheetId ?? sheetIdNuevo(plan, 'Config'), fields: 'userEnteredValue',
        rows: faltan.map(([clave, valor, descripcion]) => ({ values: orden.map((n) => celda(({ clave, valor, descripcion } as Record<string, string>)[n] ?? '')) })),
      },
    })
  }
  if (plan.peticiones.length || !leeme) {
    let sheetId = leeme?.sheetId
    const filas = textoLeeme()
    if (sheetId === undefined) {
      sheetId = nuevoSheetId()
      plan.pestanasNuevas.unshift('LEEME')
      plan.peticiones.push({ addSheet: { properties: { sheetId, title: 'LEEME', index: 0, gridProperties: { rowCount: filas.length + 20, columnCount: 4 } } } })
    } else if (leeme!.filas < filas.length || leeme!.columnas < 4) {
      plan.peticiones.push({ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: Math.max(leeme!.filas, filas.length + 20), columnCount: Math.max(leeme!.columnas, 4) } }, fields: 'gridProperties(rowCount,columnCount)' } })
    }
    plan.peticiones.push({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, fields: 'userEnteredValue', rows: filas.map((f) => ({ values: [0, 1, 2, 3].map((i) => celda(f[i] ?? '')) })) } })
  }
  return plan
}

function sheetIdNuevo(plan: PlanEstructura, titulo: string): number {
  for (const p of plan.peticiones) {
    const a = p.addSheet as { properties: { sheetId: number; title: string } } | undefined
    if (a?.properties.title === titulo) return a.properties.sheetId
  }
  throw new Error(`Falta la pestaña ${titulo}`)
}

/** Documentación dentro de la propia hoja, para personas y asistentes. */
export function textoLeeme(): string[][] {
  return [
    ['LEEME · Cómo usar esta hoja'],
    ['Esta hoja es la base de datos de la app «Casa al día». Cada pestaña es una tabla: una fila por registro y los nombres de columna en la fila 1.'],
    ['Puedes leerla y escribir en ella directamente (tú o un asistente como Muse). La app relee la hoja al abrirse, al volver a ella y antes de cada guardado.'],
    [],
    ['REGLAS'],
    ['1. No cambies los nombres de las pestañas ni los de la fila 1. Puedes reordenar columnas o añadir otras: la app las respeta.'],
    ['2. Signos: ingresos en positivo; gastos y traspasos en negativo. Los ajustes, con el signo de la diferencia.'],
    ['3. Un traspaso es UNA sola fila: cuenta_id = la que envía, cuenta_destino_id = la que recibe, importe negativo.'],
    ['4. Fechas dd/mm/aaaa. Los meses (mes_presupuesto, periodo, mes) son texto aaaa-mm.'],
    ['5. No elimines filas: pon borrado = sí. Si borras la fila de un movimiento fijo futuro, la app la volverá a crear.'],
    ['6. Al modificar una fila, suma 1 a version. Si no lo haces, la app detecta igualmente el cambio comparando el contenido.'],
    ['7. Si una previsión se cumple, corrige ESA fila (importe, fecha, estado = pagado, es_estimado = no). No añadas otra.'],
    ['8. En las columnas *_id se puede escribir el id o el nombre (por ejemplo, el nombre de la cuenta).'],
    ['9. No quites los movimientos parecidos: dos cargos iguales pueden ser legítimos.'],
    [],
    ['CÓMO APUNTAR UN GASTO'],
    ['Añade una fila al final de Movimientos con: fecha, concepto, tipo = gasto, cuenta_id, categoria_id, importe negativo, estado = pagado y origen_dato = muse. El resto puede ir vacío; la app completa el id.'],
    ['fecha', 'concepto', 'tipo · cuenta_id · categoria_id', 'importe · estado · origen_dato'],
    ['15/03/2030', 'Supermercado', 'gasto · Banco · compras', '-42,10 · pagado · muse'],
    ['15/03/2030', 'Traspaso', 'traspaso · Banco → cuenta_destino_id = Efectivo', '-100,00 · pagado · muse'],
    [],
    ['CÁLCULOS'],
    ['Saldo de hoy de una cuenta = saldo_inicial + movimientos pagados con fecha igual o posterior a fecha_saldo_inicial (los traspasos restan en el origen y suman en el destino).'],
    ['Queda de una categoría = presupuesto del mes (PresupuestosMes o, si no hay fila, presupuesto_habitual) − pagado en esa categoría con ese mes_presupuesto.'],
    ['Reservado de una categoría = lo que queda menos lo previsto pendiente en ella, nunca menos de 0. Es 0 en meses pasados o si liquidado = sí.'],
    ['Liquidez del mes = movimientos pendientes del mes − reservado de las categorías.'],
    ['Saldo de una cuenta en un mes = saldo previsto al final del mes anterior + pagado con ese mes_presupuesto. El previsto a fin de mes le suma lo pendiente y le resta lo reservado.'],
    ['TOTAL del mes = suma de saldos de las cuentas en ese mes + liquidez. Ahorro = TOTAL − TOTAL del mes anterior.'],
    ['Sobre: resto = importe_asignado − pagado con ese sobre_id. Las filas pendientes «Reserva …» son el dinero apartado en cada cuenta; la app las reduce al apuntar gastos del sobre.'],
    [],
    ['TABLAS Y COLUMNAS'],
    ...TABLAS.flatMap((t) => [
      [], [t, ESQUEMA[t].desc],
      ...columnasDe(t).map((c) => ['', c.nombre, c.tipo + (c.ref ? ` → ${c.ref}` : ''), c.desc + (c.opciones ? ` (${c.opciones.join(' / ')})` : '')]),
    ]),
  ]
}

/** Aplica el plan. Si la hoja ya tenía contenido, antes crea una copia de seguridad en Drive. */
export async function aplicaEstructura(api: ApiHojas, id: string, plan: PlanEstructura, ahora = new Date()): Promise<{ copia?: string }> {
  if (!plan.peticiones.length) return {}
  let copia: string | undefined
  if (plan.teniaDatos) {
    const f = ahora.toLocaleString('sv-SE').slice(0, 16)
    copia = (await api.copiar(id, `${plan.titulo} · copia de seguridad ${f}`)).nombre
  }
  await api.lote(id, plan.peticiones)
  return { copia }
}
