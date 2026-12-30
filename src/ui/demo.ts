// Datos inventados para probar la app sin conectar nada.
import { fechaEnMes, finDeMes, mesDe, sumaDias, sumaMes } from '../lib/fechas'
import { CONFIG_INICIAL } from '../datos/esquema'
import { conCambios, guardaDeuda, guardaSerie, guardaSobre, movimientoNuevo } from '../dominio/acciones'
import { filaNueva } from '../dominio/series'
import { estadoVacio, type Categoria, type CambioFila, type Cuenta, type Deuda, type Estado, type Movimiento, type Serie, type Sobre } from '../dominio/tipos'

export function estadoDemo(hoy: string): Estado {
  let e = estadoVacio()
  const mes = mesDe(hoy), ant = sumaMes(mes, -1)
  const mas = (f: CambioFila[]) => { e = conCambios(e, f) }
  for (const [clave, valor, descripcion] of CONFIG_INICIAL) e.Config[clave] = { clave, valor, descripcion }
  const cta = (id: string, nombre: string, saldo_inicial: number, orden: number, tipo = 'banco') => { e.Cuentas[id] = filaNueva<Cuenta>('Cuentas', { id, nombre, saldo_inicial, orden, tipo, fecha_saldo_inicial: `${ant}-01` }) }
  cta('norte', 'Banco Norte', 1240, 1); cta('sur', 'Banco Sur', 2100, 2); cta('efectivo', 'Efectivo', 180, 3, 'efectivo')
  const cat = (id: string, nombre: string, icono: string, p: number | null, cuenta_defecto: string, orden: number) => { e.Categorias[id] = filaNueva<Categoria>('Categorias', { id, nombre, icono, presupuesto_habitual: p, cuenta_defecto, orden }) }
  cat('compras', 'Compras', '🛒', 600, 'norte', 1); cat('ocio', 'Ocio', '🎬', 150, 'efectivo', 2); cat('combustible', 'Combustible', '⛽', 100, 'norte', 3); cat('extras', 'Extras', '📦', null, 'norte', 4)
  const s = (id: string, concepto: string, cuenta_id: string, importe: number, dia: number, d: Partial<Serie> = {}) => {
    const desfase = d.desfase_mes_presupuesto ?? 0
    mas(guardaSerie(e, filaNueva<Serie>('Series', { id, concepto, cuenta_id, importe, dia_mes: dia, tipo: importe > 0 ? 'ingreso' : 'gasto', fecha_inicio: fechaEnMes(sumaMes(ant, -desfase), dia), ...d }), sumaMes(ant, -desfase), `${ant}-01`))
  }
  s('d-nomina', 'Nómina', 'sur', 1850, 27, { desfase_mes_presupuesto: 1 })
  s('d-extra', 'Clases particulares', 'efectivo', 420, 28, { importe_estimado: true })
  s('d-alquiler', 'Alquiler', 'norte', -640, 1)
  s('d-luz', 'Luz', 'norte', -72, 10, { importe_estimado: true })
  s('d-internet', 'Internet y móviles', 'norte', -45, 5)
  s('d-agua', 'Agua', 'norte', -38, 15, { patron: 'trimestral' })
  s('d-musica', 'Escuela de música', 'norte', -35, 5, { patron: 'lectivo' })
  s('d-ingles', 'Inglés', 'sur', -55, 11, { fecha_fin: finDeMes(sumaMes(mes, 2)) })
  s('d-seguro', 'Seguro del coche', 'sur', -240, 20, { patron: 'semestral' })
  mas(guardaDeuda(e, filaNueva<Deuda>('Deudas', { id: 'd-coche', nombre: 'Préstamo coche', capital_pendiente: 2150 }), filaNueva<Serie>('Series', { id: 'd-coche-s', concepto: 'Préstamo coche', cuenta_id: 'sur', importe: -190, dia_mes: 3, tipo: 'gasto', fecha_inicio: `${ant}-03`, num_cuotas: 12, importe_ultima_cuota: -62.4 }), `${ant}-01`))
  for (const m of Object.values(e.Movimientos)) if (m.fecha <= hoy) m.estado = 'pagado'
  const g = (fecha: string, concepto: string, importe: number, categoria_id: string, cuenta_id = 'norte', d: Partial<Movimiento> = {}) => {
    if (fecha > hoy) return
    const m = movimientoNuevo({ id: `d-${fecha}-${concepto}`, fecha, concepto, importe, categoria_id, cuenta_id, ...d })
    e.Movimientos[m.id] = m
  }
  const lineas: [number, string, number, string, string?][] = [[2, 'Supermercado', -84.3, 'compras'], [4, 'Gasolinera', -48, 'combustible'], [6, 'Frutería', -18.65, 'compras'], [8, 'Cine', -31.5, 'ocio', 'efectivo'], [9, 'Supermercado', -96.12, 'compras'], [13, 'Farmacia', -14.9, 'extras'], [15, 'Ropa niños', -58.4, 'compras'], [17, 'Cena con amigos', -52, 'ocio', 'efectivo'], [19, 'Supermercado', -102.75, 'compras'], [22, 'Gasolinera', -61.2, 'combustible'], [25, 'Panadería', -7.4, 'compras'], [27, 'Supermercado', -73.9, 'compras'], [29, 'Parque de bolas', -28, 'ocio', 'efectivo']]
  for (const [d, c, i, k, q] of lineas) { g(fechaEnMes(ant, d), c, i, k, q); g(fechaEnMes(mes, d), c, Math.round(i * 104) / 100, k, q) }
  for (const m of [ant, mes]) g(`${m}-02`, 'Traspaso', -1300, '', 'sur', { tipo: 'traspaso', cuenta_destino_id: 'norte' })
  g(sumaDias(hoy, -1), 'Zapatería', -39.95, 'compras')
  mas(guardaSobre(e, filaNueva<Sobre>('Sobres', { id: 'd-viaje', nombre: 'Escapada de primavera', importe_asignado: 350, fecha_objetivo: finDeMes(sumaMes(mes, 1)) }), { norte: 150, efectivo: 100 }, hoy))
  g(sumaDias(hoy, -2), 'Reserva hotel', -100, '', 'norte', { sobre_id: 'd-viaje' })
  return e
}
