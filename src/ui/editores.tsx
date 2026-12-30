// Editores de movimiento, fijo, categoría, cuenta, sobre y deuda.
import { useMemo, useState } from 'preact/hooks'
import { eur, r2, suma } from '../lib/dinero'
import { diaDe, fechaEnMes, finDeMes, mesDe, nombreMes, sumaMes } from '../lib/fechas'
import { plano, uuid } from '../lib/texto'
import * as A from '../dominio/acciones'
import { caducaEn, conDia, filaNueva, ocurrencias, periodoDe, ultimoMes } from '../dominio/series'
import type { Categoria, CambioFila, Cuenta, Deuda, Movimiento, Serie, Sobre, TipoMov } from '../dominio/tipos'
import { avisaPan, confirma, guarda, pregunta, useDatos, ve, vuelve } from './app'
import { Cabecera, Campo, CampoImporte, Casilla, Fichas, Segmento, SelCuenta, Texto, Vacio } from './comp'

const K_CUENTA = 'cad.ultimaCuenta'

export function EditorMov({ id, q }: { id: string; q: URLSearchParams }) {
  const { c, e, hoy, mes } = useDatos()
  const original = useMemo(() => c.movs.find((m) => m.id === id), [id])
  const nuevo = !original
  const inicial = (): Movimiento => {
    if (original) return original
    const copia = c.movs.find((m) => m.id === q.get('de'))
    if (copia) return A.movimientoNuevo({ ...copia, id: uuid(), serie_id: '', periodo: '', origen_dato: 'app', creado_en: '', version: 1 })
    const ult = localStorage.getItem(K_CUENTA) ?? ''
    return A.movimientoNuevo({
      fecha: mes === c.mesActual ? hoy : mes < c.mesActual ? finDeMes(mes) : `${mes}-01`, estado: mes > c.mesActual ? 'pendiente' : 'pagado',
      cuenta_id: q.get('cuenta') ?? (e.Cuentas[ult]?.activa ? ult : c.cuentas.find((x) => x.activa)?.id ?? ''), categoria_id: q.get('cat') ?? '', sobre_id: q.get('sobre') ?? '',
    })
  }
  const [m, setM] = useState(inicial)
  const [importe, setImporte] = useState<number | null>(m.importe ? Math.abs(m.importe) : null)
  const [negativo, setNegativo] = useState(m.importe < 0 || !m.importe)
  const [alcance, setAlcance] = useState<'mes' | 'siguientes' | 'todos'>('mes')
  const pon = (d: Partial<Movimiento>) => setM((x) => ({ ...x, ...d }))
  const conceptos = useMemo(() => { const v = new Map<string, Movimiento>(); for (const x of c.movs) if (!x.serie_id && x.concepto && x.tipo !== 'traspaso' && !A.esReserva(x)) v.set(x.concepto, x); return v }, [])
  if (id !== 'nuevo' && nuevo) return <><Cabecera titulo="Movimiento" /><Vacio>Este movimiento ya no existe.</Vacio></>
  const serie = e.Series[m.serie_id]

  const pontipo = (tipo: TipoMov) => pon({ tipo, ...(tipo === 'traspaso' ? { categoria_id: '', sobre_id: '', concepto: m.concepto || 'Traspaso' } : { cuenta_destino_id: '', concepto: m.concepto === 'Traspaso' || (m.concepto === 'AJUSTE' && tipo !== 'ajuste') ? '' : m.concepto || (tipo === 'ajuste' ? 'AJUSTE' : '') }) })
  const ponConcepto = (concepto: string) => {
    const x = nuevo && conceptos.get(concepto)
    pon({ concepto, ...(x && x.tipo === m.tipo && !m.categoria_id && !m.sobre_id ? { categoria_id: x.categoria_id } : {}) })
  }
  const ponFecha = (fecha: string) => fecha && pon({ fecha, ...(!m.serie_id && m.mes_presupuesto === mesDe(m.fecha) ? { mes_presupuesto: mesDe(fecha) } : {}) })

  const final = (): Movimiento => {
    const abs = r2(importe ?? 0)
    // Un gasto en positivo (devolución apuntada en la hoja) conserva su signo.
    const mantiene = original && original.tipo === m.tipo && m.tipo === 'gasto' && original.importe > 0
    const signo = m.tipo === 'ingreso' || mantiene ? 1 : m.tipo === 'ajuste' ? (negativo ? -1 : 1) : -1
    return { ...m, concepto: m.concepto.trim() || (m.tipo === 'traspaso' ? 'Traspaso' : m.tipo === 'ajuste' ? 'AJUSTE' : e.Categorias[m.categoria_id]?.nombre ?? e.Sobres[m.sobre_id]?.nombre ?? 'Sin concepto'), importe: signo * abs, es_estimado: m.estado === 'pagado' ? false : m.es_estimado }
  }
  const guardar = async (otro: boolean) => {
    if (!importe) return avisaPan('Escribe un importe.')
    if (!m.cuenta_id) return avisaPan('Elige una cuenta.')
    if (m.tipo === 'traspaso' && (!m.cuenta_destino_id || m.cuenta_destino_id === m.cuenta_id)) return avisaPan('Elige una cuenta de destino distinta.')
    const f = final()
    if (nuevo && A.parecido(c, f) && !(await confirma('Ya hay uno igual', 'Guardar los dos', `${f.concepto}, ${eur(f.importe)}, misma cuenta y mismo día. Si son dos cargos distintos, guárdalo sin problema.`))) return
    let filas: CambioFila[] = A.guardaMovimientos(e, [f])
    if (serie && alcance !== 'mes') {
      const n: Serie = { ...(mesDe(f.fecha) === periodoDe(f, serie) ? conDia(serie, diaDe(f.fecha)) : serie), concepto: f.concepto, cuenta_id: f.cuenta_id, categoria_id: f.categoria_id, importe: f.importe }
      const est = A.conCambios(e, filas), desde = alcance === 'todos' ? '2000-01' : periodoDe(f, serie)
      filas = A.junta([...filas, ...A.guardaSerie(est, n, desde, hoy).filter((x) => x.id !== f.id).map((x) => ({ ...x, antes: (e[x.tabla as 'Movimientos'][x.id] as unknown as CambioFila['antes']) ?? null }))])
    }
    if (!(await guarda(nuevo ? `Añadido: ${f.concepto} ${eur(f.importe)}` : `Guardado: ${f.concepto}`, filas))) return
    localStorage.setItem(K_CUENTA, f.cuenta_id)
    if (otro) { setM(A.movimientoNuevo({ fecha: f.fecha, cuenta_id: f.cuenta_id, estado: f.estado, tipo: 'gasto' })); setImporte(null); document.getElementById('importe')?.focus(); return }
    vuelve()
  }
  const elegirCat = (v: string) => (e.Sobres[v] ? pon({ sobre_id: v, categoria_id: '' }) : pon({ categoria_id: v, sobre_id: '' }))
  const sobres = Object.values(e.Sobres).filter((s) => !s.borrado && (s.estado === 'abierto' || s.id === m.sobre_id))
  const cambiado = serie && (final().importe !== original?.importe || m.cuenta_id !== original?.cuenta_id || m.fecha !== original?.fecha || m.concepto !== original?.concepto || m.categoria_id !== original?.categoria_id)
  const hecho = m.tipo === 'ingreso' ? 'Cobrado' : m.tipo === 'gasto' ? 'Pagado' : 'Hecho'

  return <><Cabecera titulo={nuevo ? 'Añadir' : 'Editar'} /><form class="pila" onSubmit={(ev) => { ev.preventDefault(); void guardar(false) }}>
    <Segmento t="Tipo" v={m.tipo} pon={pontipo} xs={[['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['traspaso', 'Traspaso'], ['ajuste', 'Ajuste']]} />
    <div class="importe-g">{m.tipo !== 'traspaso' && <span aria-hidden="true">{m.tipo === 'ingreso' || (m.tipo === 'ajuste' && !negativo) ? '+' : '−'}</span>}<CampoImporte id="importe" grande autoFocus={nuevo} placeholder="0" aria-label="Importe en euros" v={importe} pon={setImporte} /><span>€</span></div>
    {m.tipo === 'ajuste' && <Segmento t="Signo del ajuste" v={negativo ? 'n' : 'p'} pon={(v) => setNegativo(v === 'n')} xs={[['n', 'Falta dinero (−)'], ['p', 'Sobra dinero (+)']]} />}
    <Campo t="Concepto"><Texto v={m.concepto} pon={ponConcepto} list="conceptos" autocomplete="off" placeholder={m.tipo === 'ingreso' ? 'De qué es' : 'Comercio o descripción'} enterKeyHint="done" /></Campo>
    <datalist id="conceptos">{[...conceptos.keys()].slice(-80).map((x) => <option value={x} />)}</datalist>
    {m.tipo !== 'traspaso' && <div class="campo"><span>{sobres.length ? 'Categoría o sobre' : 'Categoría'}</span><Fichas t="Categoría" v={m.sobre_id || m.categoria_id} pon={(v) => elegirCat(v === (m.sobre_id || m.categoria_id) ? '' : v)} xs={[...c.categorias.filter((k) => k.activa || k.id === m.categoria_id).map((k): [string, string] => [k.id, `${k.icono} ${k.nombre}`.trim()]), ...sobres.map((s): [string, string] => [s.id, '✉ ' + s.nombre])]} /></div>}
    {m.tipo === 'traspaso' ? <div class="dos-col"><Campo t="Sale de"><SelCuenta v={m.cuenta_id} pon={(v) => pon({ cuenta_id: v })} /></Campo><Campo t="Entra en"><SelCuenta v={m.cuenta_destino_id} pon={(v) => pon({ cuenta_destino_id: v })} /></Campo></div>
      : <div class="campo"><span>Cuenta</span><Fichas t="Cuenta" v={m.cuenta_id} pon={(v) => pon({ cuenta_id: v })} xs={c.cuentas.filter((x) => x.activa || x.id === m.cuenta_id).map((x) => [x.id, x.nombre])} /></div>}
    <div class="dos-col"><Campo t="Fecha"><input type="date" required value={m.fecha} onChange={(ev) => ponFecha(ev.currentTarget.value)} /></Campo>
      <div class="campo"><span>Estado</span><Segmento t="Estado" v={m.estado} pon={(estado) => pon({ estado })} xs={[['pendiente', 'Pendiente'], ['pagado', hecho]]} /></div></div>
    {m.mes_presupuesto !== mesDe(m.fecha) && <p class="peq tenue">Cuenta en el presupuesto de {nombreMes(m.mes_presupuesto)}.</p>}
    {cambiado && !m.borrado && <div class="campo"><span>«{serie.concepto}» es un fijo. Aplicar el cambio a</span><Segmento t="Alcance" v={alcance} pon={setAlcance} xs={[['mes', 'Solo este'], ['siguientes', 'Y siguientes'], ['todos', 'Todos']]} />{alcance === 'todos' && <small class="tenue">Lo ya pagado y los meses cerrados no se tocan.</small>}</div>}
    <details><summary>Más detalles</summary><div class="pila">
      <Campo t="Cuenta en el presupuesto de"><input type="month" value={m.mes_presupuesto} onChange={(ev) => ev.currentTarget.value && pon({ mes_presupuesto: ev.currentTarget.value })} /></Campo>
      {m.estado === 'pendiente' && <Casilla v={m.es_estimado} pon={(es_estimado) => pon({ es_estimado })}>El importe es una estimación</Casilla>}
      <Campo t="Notas"><textarea rows={2} value={m.notas} onInput={(ev) => pon({ notas: ev.currentTarget.value })} /></Campo>
      {serie && <a class="enlace" href={'#/fijo/' + encodeURIComponent(serie.id)}>Abrir el fijo «{serie.concepto}»</a>}
      {!nuevo && <p class="peq tenue">Apuntado por: {({ app: 'la app', muse: 'Muse', importacion: 'importación', manual_hoja: 'edición directa en la hoja' } as Record<string, string>)[m.origen_dato] ?? m.origen_dato}</p>}
    </div></details>
    <div class="fijo-abajo"><button class="boton ancho" type="submit">Guardar</button>
      {nuevo ? <button class="boton dos ancho" type="button" onClick={() => guardar(true)}>Guardar y añadir otro</button>
        : <div class="dos-col"><button class="boton dos" type="button" onClick={() => ve('/mov/nuevo?de=' + encodeURIComponent(id), true)}>Duplicar</button><button class="boton peligro" type="button" onClick={async () => { if (await confirma(`¿Eliminar «${m.concepto}»?`, 'Eliminar', serie ? 'Se quita solo de este mes; el fijo sigue activo.' : undefined, true) && await guarda(`Eliminado: ${m.concepto}`, A.borraMovimiento(e, original!))) vuelve() }}>Eliminar</button></div>}
    </div></form></>
}

type FormSerie = { serie: Serie; fin: 'nunca' | 'mes' | 'cuotas'; importe: number | null; ultima: number | null }
const aForm = (s: Serie): FormSerie => ({ serie: s, fin: s.num_cuotas ? 'cuotas' : s.fecha_fin ? 'mes' : 'nunca', importe: s.importe ? Math.abs(s.importe) : null, ultima: s.importe_ultima_cuota == null ? null : Math.abs(s.importe_ultima_cuota) })
function deForm(f: FormSerie): Serie {
  const signo = f.serie.tipo === 'ingreso' ? 1 : -1
  return { ...f.serie, importe: signo * (f.importe ?? 0), importe_ultima_cuota: f.fin === 'nunca' || f.ultima == null ? null : signo * f.ultima, fecha_fin: f.fin === 'mes' ? f.serie.fecha_fin : '', num_cuotas: f.fin === 'cuotas' ? f.serie.num_cuotas : null, meses: ['meses_concretos', 'lectivo'].includes(f.serie.patron) ? f.serie.meses : '' }
}
const errorSerie = (s: Serie, fin: FormSerie['fin']) => !s.concepto.trim() ? 'Escribe un concepto.' : !s.importe ? 'Escribe un importe.' : !s.cuenta_id ? 'Elige una cuenta.' : !s.fecha_inicio ? 'Elige cuándo empieza.' : s.patron === 'meses_concretos' && !s.meses ? 'Elige al menos un mes.' : fin === 'mes' && !s.fecha_fin ? 'Elige hasta cuándo.' : fin === 'mes' && s.fecha_fin < s.fecha_inicio ? 'Termina antes de empezar.' : fin === 'cuotas' && !s.num_cuotas ? 'Escribe cuántas cuotas son.' : ''

function CamposSerie({ f, set, deuda }: { f: FormSerie; set: (f: FormSerie) => void; deuda?: boolean }) {
  const { c, mes } = useDatos()
  const s = f.serie, pon = (d: Partial<Serie>) => set({ ...f, serie: { ...s, ...d } })
  const elegidos = s.meses.split(',').filter(Boolean).map(Number), NOM = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
  const meses = s.patron === 'lectivo' && !elegidos.length ? c.lectivos : elegidos
  const listo = deForm(f), inicio = s.fecha_inicio ? mesDe(s.fecha_inicio) : ''
  const previas = listo.fecha_inicio && listo.importe && (f.fin !== 'cuotas' || s.num_cuotas) ? ocurrencias(listo, inicio > c.mesActual ? inicio : c.mesActual, sumaMes(inicio > c.mesActual ? inicio : c.mesActual, 80), c.lectivos).slice(0, 6) : []
  return <>
    <Campo t={deuda ? 'Cuota' : 'Importe'}><CampoImporte v={f.importe} pon={(importe) => set({ ...f, importe })} placeholder="0,00" /></Campo>
    {!deuda && <Casilla v={s.importe_estimado} pon={(importe_estimado) => pon({ importe_estimado })}>El importe varía (luz, agua…): es una estimación</Casilla>}
    <div class="dos-col"><Campo t="Cuenta"><SelCuenta v={s.cuenta_id} pon={(cuenta_id) => pon({ cuenta_id })} /></Campo>
      <Campo t="Día del mes"><input type="number" inputMode="numeric" min={1} max={31} value={s.dia_mes} onInput={(ev) => { const d = Math.min(31, Math.max(1, Number(ev.currentTarget.value) || 1)); set({ ...f, serie: conDia(s, d) }) }} /></Campo></div>
    <Campo t="Se repite"><select value={s.patron} onChange={(ev) => pon({ patron: ev.currentTarget.value, meses: '' })}><option value="mensual">Cada mes</option><option value="bimensual">Cada 2 meses</option><option value="trimestral">Cada 3 meses</option><option value="semestral">Cada 6 meses</option><option value="anual">Una vez al año</option><option value="meses_concretos">Solo estos meses</option><option value="lectivo">Meses lectivos</option></select></Campo>
    {['meses_concretos', 'lectivo'].includes(s.patron) && <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px" role="group" aria-label="Meses">{NOM.map((n, i) => <button key={i} type="button" class="ficha" style="padding:0" aria-label={nombreMes(`2000-${String(i + 1).padStart(2, '0')}`, false)} aria-pressed={meses.includes(i + 1)} onClick={() => pon({ meses: (meses.includes(i + 1) ? meses.filter((x) => x !== i + 1) : [...meses, i + 1]).sort((a, b) => a - b).join(',') })}>{n}</button>)}</div>}
    <Campo t="Empieza en"><input type="month" value={inicio} onChange={(ev) => pon({ fecha_inicio: ev.currentTarget.value && fechaEnMes(ev.currentTarget.value, s.dia_mes) })} /></Campo>
    <div class="campo"><span>Termina</span><Segmento t="Termina" v={f.fin} pon={(fin) => set({ ...f, fin, serie: fin === 'mes' && !s.fecha_fin ? { ...s, fecha_fin: finDeMes(sumaMes(inicio || mes, 11)) } : s })} xs={[['nunca', 'Sin caducidad'], ['mes', 'Hasta un mes'], ['cuotas', 'N.º de cuotas']]} /></div>
    {f.fin === 'mes' && <Campo t="Último mes"><input type="month" value={s.fecha_fin.slice(0, 7)} onChange={(ev) => pon({ fecha_fin: ev.currentTarget.value && finDeMes(ev.currentTarget.value) })} /></Campo>}
    {f.fin === 'cuotas' && <Campo t="Número de cuotas en total, desde el inicio"><input type="number" inputMode="numeric" min={1} value={s.num_cuotas ?? ''} onInput={(ev) => pon({ num_cuotas: Number(ev.currentTarget.value) || null })} /></Campo>}
    {f.fin !== 'nunca' && <Campo t="Última cuota, si es distinta (opcional)"><CampoImporte v={f.ultima} pon={(ultima) => set({ ...f, ultima })} /></Campo>}
    {!deuda && <Casilla v={s.desfase_mes_presupuesto === 1} pon={(v) => pon({ desfase_mes_presupuesto: v ? 1 : 0 })}>Cuenta para el presupuesto del mes siguiente (como una nómina cobrada a fin de mes)</Casilla>}
    {previas.length > 0 && <div class="tarjeta"><b class="peq tenue">Próximas veces</b><table>{previas.map((o) => <tr key={o.periodo}><td>{diaDe(fechaEnMes(o.periodo, s.dia_mes))} de {nombreMes(o.periodo)}{s.desfase_mes_presupuesto ? <span class="tenue peq"> → cuenta en {nombreMes(sumaMes(o.periodo, 1), false)}</span> : ''}</td><td class="der num">{eur(o.importe)}</td></tr>)}</table>{previas.length < 6 && f.fin !== 'nunca' && <p class="peq tenue">Después termina.</p>}</div>}
  </>
}

export function EditorSerie({ id, q }: { id: string; q: URLSearchParams }) {
  const { c, e, hoy, mes } = useDatos()
  const vieja = e.Series[id]
  const [f, set] = useState<FormSerie>(() => aForm(vieja ?? filaNueva<Serie>('Series', { id: uuid(), tipo: q.get('tipo') === 'ingreso' ? 'ingreso' : 'gasto', dia_mes: 1, fecha_inicio: `${mes < c.mesActual ? c.mesActual : mes}-01`, cuenta_id: e.Cuentas[localStorage.getItem(K_CUENTA) ?? ''] ? localStorage.getItem(K_CUENTA)! : c.cuentas[0]?.id ?? '' })))
  const s = f.serie, pon = (d: Partial<Serie>) => set({ ...f, serie: { ...s, ...d } })
  if (!vieja && id !== 'nuevo') return <><Cabecera titulo="Fijo" /><Vacio>Este fijo ya no existe.</Vacio></>
  const guardar = async () => {
    const n = deForm(f), mal = errorSerie(n, f.fin)
    if (mal) return avisaPan(mal)
    if (!vieja) { if (await guarda(`Fijo creado: ${n.concepto}`, A.guardaSerie(e, n, '2000-01', hoy))) vuelve(); return }
    const ref = mes < c.mesActual ? c.mesActual : mes, periodo = sumaMes(ref, -(vieja.desfase_mes_presupuesto || 0))
    const r = await pregunta('¿A qué meses afecta?', [{ valor: 'desde', texto: `${nombreMes(ref)} y siguientes` }, { valor: 'mes', texto: `Solo ${nombreMes(ref)}`, clase: 'dos' }, { valor: 'todos', texto: 'Todos los pendientes', clase: 'dos' }, { valor: '', texto: 'Cancelar', clase: 'dos' }], 'Lo ya pagado y los meses cerrados no se tocan. Si un mes lo cambiaste a mano, se respeta.')
    if (!r) return
    const filas = r === 'mes' ? A.serieSoloMes(e, n, periodo) : A.guardaSerie(e, n, r === 'desde' ? periodo : '2000-01', hoy)
    if (r === 'mes' && !filas.length) return avisaPan(`Este fijo no toca en ${nombreMes(ref)}.`)
    if (await guarda(`Guardado: ${n.concepto}`, filas)) vuelve()
  }
  const fin = vieja && ultimoMes(vieja, c.lectivos)
  return <><Cabecera titulo={vieja ? vieja.concepto : 'Nuevo fijo'} /><form class="pila" onSubmit={(ev) => { ev.preventDefault(); void guardar() }}>
    <Segmento t="Tipo" v={s.tipo} pon={(tipo) => pon({ tipo })} xs={[['gasto', 'Gasto'], ['ingreso', 'Ingreso']]} />
    <Campo t="Concepto"><Texto v={s.concepto} pon={(concepto) => pon({ concepto })} placeholder="Por ejemplo, Internet" /></Campo>
    <CamposSerie f={f} set={set} />
    <details><summary>Más detalles</summary><div class="pila">
      <Campo t="Consume el presupuesto de" ayuda="Normalmente ninguna: los fijos van aparte de las categorías."><select value={s.categoria_id} onChange={(ev) => pon({ categoria_id: ev.currentTarget.value })}><option value="">Ninguna categoría</option>{c.categorias.map((k) => <option value={k.id}>{k.nombre}</option>)}</select></Campo>
      <Campo t="Notas"><textarea rows={2} value={s.notas} onInput={(ev) => pon({ notas: ev.currentTarget.value })} placeholder="Ej.: el cargo real es mayor; me devuelven una parte" /></Campo></div></details>
    <div class="fijo-abajo"><button class="boton ancho">Guardar</button>
      {vieja && (!fin || fin >= c.mesActual) && <button type="button" class="boton peligro" onClick={async () => {
        const ref = mes < c.mesActual ? c.mesActual : mes
        const r = await pregunta('¿Cuál es el último mes?', [{ valor: ref, texto: `${nombreMes(ref)} es el último` }, { valor: sumaMes(ref, -1), texto: `${nombreMes(sumaMes(ref, -1))} fue el último` }, { valor: '', texto: 'Cancelar', clase: 'dos' }], 'Los pendientes posteriores desaparecen. El histórico se conserva.')
        if (r && await guarda(`${vieja.concepto} termina en ${nombreMes(r)}`, A.guardaSerie(e, caducaEn(vieja, r), '2000-01', hoy))) vuelve()
      }}>Terminar este fijo</button>}
    </div></form></>
}

export function EditorCategoria({ id }: { id: string }) {
  const { c, e } = useDatos()
  const vieja = e.Categorias[id]
  const [k, set] = useState<Categoria>(() => vieja ?? filaNueva<Categoria>('Categorias', { id: '', orden: c.categorias.length + 1, cuenta_defecto: c.cuentas[0]?.id ?? '' }))
  const pon = (d: Partial<Categoria>) => set((x) => ({ ...x, ...d }))
  return <><Cabecera titulo={vieja ? vieja.nombre : 'Nueva categoría'} /><form class="pila" onSubmit={async (ev) => {
    ev.preventDefault()
    if (!k.nombre.trim()) return avisaPan('Escribe un nombre.')
    if (Object.values(e.Categorias).some((x) => !x.borrado && x.id !== k.id && plano(x.nombre) === plano(k.nombre))) return avisaPan('Ya existe una categoría con ese nombre.')
    if (await guarda(`Categoría guardada: ${k.nombre}`, A.guardaCategoria(e, { ...k, id: k.id || A.idLibre(e, 'Categorias', k.nombre) }, c.mesActual))) vuelve()
  }}>
    <div class="dos-col" style="grid-template-columns:1fr 84px"><Campo t="Nombre"><Texto v={k.nombre} pon={(nombre) => pon({ nombre })} placeholder="Compras" /></Campo><Campo t="Emoji"><Texto v={k.icono} pon={(icono) => pon({ icono })} maxLength={8} /></Campo></div>
    <Campo t="Presupuesto habitual al mes" ayuda="Vacío si solo quieres registrar el gasto, sin límite."><CampoImporte v={k.presupuesto_habitual} pon={(presupuesto_habitual) => pon({ presupuesto_habitual })} /></Campo>
    <Campo t="Se paga desde" ayuda="Lo que quede por gastar se descuenta de la previsión de esta cuenta."><SelCuenta v={k.cuenta_defecto} pon={(cuenta_defecto) => pon({ cuenta_defecto })} /></Campo>
    <div class="dos-col"><Campo t="Orden"><input type="number" value={k.orden} onInput={(ev) => pon({ orden: Number(ev.currentTarget.value) || 0 })} /></Campo><div style="align-self:end"><Casilla v={k.activa} pon={(activa) => pon({ activa })}>Activa</Casilla></div></div>
    <button class="boton">Guardar</button></form></>
}

export function EditorCuenta({ id }: { id: string }) {
  const { c, e, hoy } = useDatos()
  const vieja = e.Cuentas[id]
  const [k, set] = useState<Cuenta>(() => vieja ?? filaNueva<Cuenta>('Cuentas', { id: '', orden: c.cuentas.length + 1, fecha_saldo_inicial: hoy, tipo: 'banco' }))
  const pon = (d: Partial<Cuenta>) => set((x) => ({ ...x, ...d }))
  const guardar = async (otra: boolean) => {
    if (!k.nombre.trim()) return avisaPan('Escribe un nombre.')
    if (Object.values(e.Cuentas).some((x) => !x.borrado && x.id !== k.id && plano(x.nombre) === plano(k.nombre))) return avisaPan('Ya existe una cuenta con ese nombre.')
    const n = { ...k, saldo_inicial: k.saldo_inicial ?? 0, id: k.id || A.idLibre(e, 'Cuentas', k.nombre) }
    if (!(await guarda(`Cuenta guardada: ${k.nombre}`, [A.pon(e, 'Cuentas', n)]))) return
    if (otra) set(filaNueva<Cuenta>('Cuentas', { id: '', orden: k.orden + 1, fecha_saldo_inicial: k.fecha_saldo_inicial, tipo: 'banco' })); else vuelve()
  }
  return <><Cabecera titulo={vieja ? vieja.nombre : 'Nueva cuenta'} /><form class="pila" onSubmit={(ev) => { ev.preventDefault(); void guardar(false) }}>
    <Campo t="Nombre"><Texto v={k.nombre} pon={(nombre) => pon({ nombre })} placeholder="Nombre del banco, o Efectivo" /></Campo>
    <Segmento t="Tipo" v={k.tipo} pon={(tipo) => pon({ tipo })} xs={[['banco', 'Banco'], ['efectivo', 'Efectivo'], ['otro', 'Otra']]} />
    <Campo t="Saldo inicial"><CampoImporte signo v={k.saldo_inicial} pon={(v) => pon({ saldo_inicial: v as number })} /></Campo>
    <Campo t="Fecha de ese saldo" ayuda="Lo que apuntes como pagado con fecha anterior se considera ya incluido en el saldo inicial."><input type="date" value={k.fecha_saldo_inicial} onChange={(ev) => pon({ fecha_saldo_inicial: ev.currentTarget.value })} /></Campo>
    {vieja && <div class="dos-col"><Campo t="Orden"><input type="number" value={k.orden} onInput={(ev) => pon({ orden: Number(ev.currentTarget.value) || 0 })} /></Campo><div style="align-self:end"><Casilla v={k.activa} pon={(activa) => pon({ activa })}>Activa</Casilla></div></div>}
    <button class="boton">Guardar</button>{!vieja && <button type="button" class="boton dos" onClick={() => guardar(true)}>Guardar y añadir otra</button>}</form></>
}

export function EditorSobre({ id }: { id: string }) {
  const { c, e, hoy } = useDatos()
  const viejo = e.Sobres[id]
  const [s, set] = useState<Sobre>(() => viejo ?? filaNueva<Sobre>('Sobres', { id: uuid() }))
  const info = viejo && c.sobre(viejo)
  const [reparto, setReparto] = useState<Record<string, number | null>>(() => Object.fromEntries(info?.reservas.filter(A.esReserva).map((m) => [m.cuenta_id, -m.importe]) ?? []))
  const pon = (d: Partial<Sobre>) => set((x) => ({ ...x, ...d }))
  const resto = r2((s.importe_asignado ?? 0) - (info?.gastado ?? 0)), otras = suma(info?.reservas.filter((m) => !A.esReserva(m)).map((m) => -m.importe) ?? [])
  const apartado = r2(suma(Object.values(reparto).map((x) => x ?? 0)) + otras), falta = r2(resto - apartado)
  return <><Cabecera titulo={viejo ? viejo.nombre : 'Nuevo sobre'} /><form class="pila" onSubmit={async (ev) => {
    ev.preventDefault()
    if (!s.nombre.trim()) return avisaPan('Escribe un nombre.')
    if (!s.importe_asignado) return avisaPan('Escribe el importe.')
    if (falta < 0) return avisaPan(`Has apartado ${eur(-falta)} de más.`)
    if (await guarda(`Sobre guardado: ${s.nombre}`, A.guardaSobre(e, s, Object.fromEntries(Object.entries(reparto).map(([k, v]) => [k, v ?? 0])), hoy))) vuelve()
  }}>
    <Campo t="Nombre"><Texto v={s.nombre} pon={(nombre) => pon({ nombre })} placeholder="Navidad, vacaciones…" /></Campo>
    <Campo t="Importe asignado"><CampoImporte v={s.importe_asignado || null} pon={(v) => pon({ importe_asignado: v ?? 0 })} /></Campo>
    <Campo t="Fecha objetivo" ayuda="El dinero apartado cuenta como gasto previsto de ese mes."><input type="date" value={s.fecha_objetivo} onChange={(ev) => pon({ fecha_objetivo: ev.currentTarget.value })} /></Campo>
    <div class="tarjeta pila"><div><b>¿De qué cuentas sale?</b><p class="peq tenue">{falta > 0 ? `Quedan ${eur(falta)} sin apartar: no se descuentan de ninguna cuenta.` : falta < 0 ? `Has apartado ${eur(-falta)} de más.` : s.importe_asignado ? 'Todo apartado.' : 'Reparte el importe para que se descuente de la previsión de cada cuenta.'}</p></div>
      {c.cuentas.filter((x) => x.activa).map((x) => <div key={x.id} class="fila"><span class="crece">{x.nombre}</span>{falta > 0 && <button type="button" class="enlace" onClick={() => setReparto({ ...reparto, [x.id]: r2((reparto[x.id] ?? 0) + falta) })}>Todo aquí</button>}<span class="campo" style="width:120px"><CampoImporte aria-label={`Apartado en ${x.nombre}`} placeholder="0" v={reparto[x.id] || null} pon={(v) => setReparto({ ...reparto, [x.id]: v })} /></span></div>)}</div>
    <Campo t="Notas"><textarea rows={3} value={s.notas} onInput={(ev) => pon({ notas: ev.currentTarget.value })} /></Campo>
    <button class="boton">Guardar</button></form></>
}

export function EditorDeuda({ id }: { id: string }) {
  const { c, e, hoy } = useDatos()
  const vieja = e.Deudas[id]
  const [d, setD] = useState<Deuda>(() => vieja ?? filaNueva<Deuda>('Deudas', { id: uuid() }))
  const [f, set] = useState<FormSerie>(() => aForm(e.Series[vieja?.serie_id ?? ''] ?? filaNueva<Serie>('Series', { id: uuid(), tipo: 'gasto', fecha_inicio: `${c.mesActual}-01`, cuenta_id: c.cuentas[0]?.id ?? '' })))
  return <><Cabecera titulo={vieja ? vieja.nombre : 'Nueva deuda'} /><form class="pila" onSubmit={async (ev) => {
    ev.preventDefault()
    const s = { ...deForm(f), concepto: vieja && f.serie.concepto !== vieja.nombre ? f.serie.concepto : d.nombre.trim() }, mal = errorSerie(s, f.fin)
    if (mal) return avisaPan(mal)
    if (await guarda(`Deuda guardada: ${d.nombre}`, A.guardaDeuda(e, d, s, hoy))) vuelve()
  }}>
    <Campo t="Nombre o acreedor"><Texto v={d.nombre} pon={(nombre) => setD({ ...d, nombre })} placeholder="Préstamo del coche" /></Campo>
    <Campo t="Capital pendiente (si lo sabes)"><CampoImporte v={d.capital_pendiente} pon={(capital_pendiente) => setD({ ...d, capital_pendiente })} /></Campo>
    <CamposSerie f={f} set={set} deuda />
    <Campo t="Notas"><textarea rows={2} value={d.notas} onInput={(ev) => setD({ ...d, notas: ev.currentTarget.value })} placeholder="Interés, condiciones de amortización…" /></Campo>
    {vieja && <p class="peq tenue">Los cambios se aplican a las cuotas pendientes desde este mes.</p>}
    <button class="boton">Guardar</button></form></>
}
