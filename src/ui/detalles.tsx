// Detalles y herramientas: categoría, sobre, cuenta, traspaso, cuadre, deuda, cierre e informes.
import { useRef, useState } from 'preact/hooks'
import { eur, eurSigno, num, r2, suma } from '../lib/dinero'
import { diaDe, fechaLarga, finDeMes, mesCorto, mesDe, nombreMes, sumaDias, sumaMes } from '../lib/fechas'
import * as A from '../dominio/acciones'
import { bloquesGasto, csvMovimientos, diarioMarkdown, evaluaCobertura, leeCoberturas, resumenDiario, type Cobertura } from '../dominio/informes'
import { ultimoMes, vecesAlAno } from '../dominio/series'
import { avisaPan, confirma, guarda, pregunta, useDatos, vuelve } from './app'
import { Barra, Cabecera, Campo, CampoImporte, Casilla, Eur, Fichas, Mov, Seccion, Segmento, SelCuenta, Vacio } from './comp'

const enc = encodeURIComponent
const pct = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) : 100) + ' %'

export function DetalleCategoria({ id }: { id: string }) {
  const { c, e, mes } = useDatos()
  const k = c.categoriasMes(mes).find((x) => x.categoria.id === id)
  const [edita, setEdita] = useState(false), [p, setP] = useState<number | null>(k?.presupuesto ?? null)
  const cat = e.Categorias[id]
  if (!cat) return <><Cabecera titulo="Categoría" /><Vacio>No existe.</Vacio></>
  const movs = c.delMes(mes).filter((m) => m.categoria_id === id), pm = A.presupuestoDe(e, id, mes)
  return <><Cabecera titulo={`${cat.nombre} · ${nombreMes(mes)}`}><a class="icono" href={'#/categoria-editar/' + enc(id)} aria-label="Editar categoría"><svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" /></svg></a></Cabecera><div class="pila-g">
    {k && <div class="tarjeta">
      {k.queda != null ? <><span class="tenue">{k.queda < 0 ? 'Te has pasado' : 'Quedan'}</span><b class={'num' + (k.queda < 0 ? ' malo' : '')} style="display:block;font-size:2.2rem;line-height:1.15">{eur(Math.abs(k.queda))}</b><Barra k={k} /></> : <><span class="tenue">Gastado, sin límite fijado</span><b class="num" style="display:block;font-size:2.2rem">{eur(k.gastado)}</b></>}
      {k.presupuesto != null && <table><tr><td>Gastado</td><td class="der num">{eur(k.gastado)}</td></tr><tr><td>Previsto, aún sin pagar</td><td class="der num">{eur(k.previsto)}</td></tr><tr><td>Presupuesto de {nombreMes(mes, false)}</td><td class="der num">{eur(k.presupuesto)}</td></tr>{mes === c.mesActual && <tr><td>Ritmo</td><td class="der">{pct(k.ritmoGasto)} gastado · {pct(k.ritmoMes)} del mes</td></tr>}</table>}
      {edita ? <form class="pila" style="margin-top:12px" onSubmit={async (ev) => { ev.preventDefault(); if (p != null && await guarda(`${cat.nombre}: ${eur(p)} en ${nombreMes(mes, false)}`, [A.pon(e, 'PresupuestosMes', { ...pm, importe: p })])) setEdita(false) }}><Campo t={`Presupuesto solo de ${nombreMes(mes)}`}><CampoImporte autoFocus v={p} pon={setP} /></Campo><button class="boton">Guardar</button></form>
        : <button class="enlace" onClick={() => setEdita(true)}>{k.presupuesto == null ? 'Poner presupuesto este mes' : 'Cambiar solo este mes'}</button>}
      {k.presupuesto != null && mes >= c.mesActual && <Casilla v={k.liquidado} pon={(liquidado) => void guarda(liquidado ? `${cat.nombre}: no se espera más gasto` : `${cat.nombre}: se vuelve a reservar`, [A.pon(e, 'PresupuestosMes', { ...pm, liquidado })])}>No voy a gastar más este mes: libera lo que queda</Casilla>}
    </div>}
    {(['pendiente', 'pagado'] as const).map((est) => { const l = movs.filter((m) => m.estado === est).reverse(); return l.length > 0 && <Seccion key={est} t={est === 'pendiente' ? 'Previsto' : 'Gastado'}><div class="lista">{l.map((m) => <Mov key={m.id} m={m} />)}</div></Seccion> })}
    {!movs.length && <Vacio>Sin gastos en {nombreMes(mes, false)}.</Vacio>}
    <a class="boton" href={'#/mov/nuevo?cat=' + enc(id)}>Añadir gasto</a>
  </div></>
}

export function DetalleSobre({ id }: { id: string }) {
  const { c, e, mes } = useDatos()
  const s = e.Sobres[id]
  const [ajusta, setAjusta] = useState(false), [imp, setImp] = useState<number | null>(null), [mas, setMas] = useState<'mas' | 'menos'>('mas'), [desde, setDesde] = useState(''), [cta, setCta] = useState('')
  if (!s || s.borrado) return <><Cabecera titulo="Sobre" /><Vacio>Este sobre ya no existe.</Vacio></>
  const x = c.sobre(s), cuenta = cta || x.reservas[0]?.cuenta_id || c.cuentas[0]?.id
  const cierra = async () => {
    const ops = x.resto > 0 ? [{ valor: 'liberar', texto: 'Devolverlo a las cuentas' }, ...c.categoriasMes(c.mesActual).filter((k) => k.presupuesto != null).map((k) => ({ valor: 'cat:' + k.categoria.id, texto: `Pasarlo a ${k.categoria.nombre} este mes`, clase: 'dos' })), { valor: 'gastado', texto: 'Darlo por gastado', clase: 'dos' }] : [{ valor: 'liberar', texto: 'Cerrar sobre' }]
    const r = await pregunta(x.resto > 0 ? `Quedan ${eur(x.resto)}. ¿Qué hago con ellos?` : `¿Cerrar «${s.nombre}»?`, [...ops, { valor: '', texto: 'Cancelar', clase: 'dos' }])
    if (!r) return
    await guarda(`Sobre cerrado: ${s.nombre}`, A.cierraSobre(e, c, s, r.startsWith('cat:') ? { modo: 'categoria', categoriaId: r.slice(4) } : r === 'gastado' ? { modo: 'gastado', cuentaId: cuenta } : { modo: 'liberar' }))
  }
  return <><Cabecera titulo={s.nombre}><a class="icono" href={'#/sobre-editar/' + enc(id)} aria-label="Editar sobre"><svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" /></svg></a></Cabecera><div class="pila-g">
    <div class="tarjeta"><span class="tenue">{x.resto < 0 ? 'Te has pasado' : s.estado === 'cerrado' ? 'Cerrado. Sobraron' : 'Quedan sin gastar'}</span><b class={'num' + (x.resto < 0 ? ' malo' : '')} style="display:block;font-size:2.2rem;line-height:1.15">{eur(Math.abs(x.resto))}</b>
      <table style="margin-top:8px"><tr><td>Asignado</td><td class="der num">{eur(x.asignado)}</td></tr><tr><td>Gastado</td><td class="der num">{eur(x.gastado)}</td></tr>{x.reservas.map((m) => <tr key={m.id}><td>{A.esReserva(m) ? 'Apartado en' : m.concepto + ','} {e.Cuentas[m.cuenta_id].nombre}</td><td class="der num">{eur(-m.importe)}</td></tr>)}{x.sinReservar > 0 && <tr><td class="ojo">Sin apartar en ninguna cuenta</td><td class="der num">{eur(x.sinReservar)}</td></tr>}{s.fecha_objetivo && <tr><td>Para el</td><td class="der">{fechaLarga(s.fecha_objetivo)}</td></tr>}</table></div>
    {s.estado === 'abierto' && <div class="pila"><a class="boton" href={'#/mov/nuevo?sobre=' + enc(id)}>Añadir gasto al sobre</a><div class="dos-col"><button class="boton dos" onClick={() => setAjusta(!ajusta)}>Subir o bajar</button><button class="boton dos" onClick={cierra}>Cerrar sobre</button></div></div>}
    {ajusta && s.estado === 'abierto' && <form class="tarjeta pila" onSubmit={async (ev) => { ev.preventDefault(); if (!imp) return avisaPan('Escribe un importe.'); const n = mas === 'mas' ? imp : -imp; if (await guarda(`${s.nombre}: ${eurSigno(n)}`, A.ajustaSobre(e, c, s, n, cuenta, desde ? { categoriaId: desde, mes } : null))) { setAjusta(false); setImp(null) } }}>
      <Segmento t="Sentido" v={mas} pon={setMas} xs={[['mas', 'Aumentar'], ['menos', 'Reducir']]} /><Campo t="Importe"><CampoImporte autoFocus v={imp} pon={setImp} /></Campo>
      <Campo t={mas === 'mas' ? 'Quitándolo de' : 'Pasándolo a'}><select value={desde} onChange={(ev) => setDesde(ev.currentTarget.value)}><option value="">Ninguna categoría</option>{c.categoriasMes(mes).filter((k) => k.presupuesto != null).map((k) => <option value={k.categoria.id}>{k.categoria.nombre} de {nombreMes(mes, false)} (quedan {eur(k.queda!)})</option>)}</select></Campo>
      <Campo t={mas === 'mas' ? 'Se aparta en' : 'Se libera de'}><SelCuenta v={cuenta} pon={setCta} /></Campo><button class="boton">Aplicar</button></form>}
    <Seccion t="Gastos">{x.partidas.length ? <div class="lista">{[...x.partidas].reverse().map((m) => <Mov key={m.id} m={m} />)}</div> : <Vacio>Todavía nada.</Vacio>}</Seccion>
    {s.notas && <Seccion t="Notas"><div class="tarjeta" style="white-space:pre-line">{s.notas}</div></Seccion>}
    <button class="enlace malo" onClick={async () => { if (await confirma(`¿Eliminar «${s.nombre}»?`, 'Eliminar', 'Los gastos ya apuntados se conservan.', true)) { const f = [A.pon(e, 'Sobres', { ...s, borrado: true }), ...x.reservas.filter(A.esReserva).map((m) => A.pon(e, 'Movimientos', { ...m, borrado: true }))]; if (await guarda(`Sobre eliminado: ${s.nombre}`, f)) vuelve() } }}>Eliminar sobre</button>
  </div></>
}

/** Saldo previsto día a día. Una sola serie: el título hace de leyenda. */
function GraficoSaldo({ dias, hoy }: { dias: { fecha: string; saldo: number; real: boolean }[]; hoy: string }) {
  const [i, setI] = useState<number | null>(null), ref = useRef<SVGSVGElement>(null)
  const W = 340, H = 170, izq = 46, der = 8, arr = 34, aba = 20
  const v = dias.map((d) => d.saldo), bruto = [Math.min(0, ...v), Math.max(0, ...v)]
  const paso = [1, 2, 5].flatMap((k) => [10, 100, 1000, 10000].map((p) => k * p)).sort((a, b) => a - b).find((p) => (bruto[1] - bruto[0]) / p <= 4) ?? 100000
  const min = Math.floor(bruto[0] / paso) * paso, max = Math.max(min + paso, Math.ceil(bruto[1] / paso) * paso)
  const x = (k: number) => izq + (k / Math.max(1, dias.length - 1)) * (W - izq - der), y = (n: number) => arr + ((max - n) / (max - min)) * (H - arr - aba)
  const linea = (a: number, b: number) => dias.slice(a, b).map((d, k) => (k ? `H${x(a + k)}V${y(d.saldo)}` : `M${x(a)} ${y(d.saldo)}`)).join('')
  const kh = dias.findIndex((d) => d.fecha === hoy), corte = kh < 0 ? (dias[0].fecha > hoy ? 0 : dias.length - 1) : kh
  const marcas = Array.from({ length: Math.round((max - min) / paso) + 1 }, (_, k) => min + k * paso)
  const mueve = (cx: number) => { const r = ref.current!.getBoundingClientRect(); setI(Math.min(dias.length - 1, Math.max(0, Math.round((((cx - r.left) / r.width) * W - izq) / (W - izq - der) * (dias.length - 1))))) }
  return <div class="grafico"><svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`Saldo del ${fechaLarga(dias[0].fecha)} al ${fechaLarga(dias.at(-1)!.fecha)}: mínimo ${eur(Math.min(...v))}, final ${eur(v.at(-1)!)}`}
    onPointerMove={(ev) => mueve(ev.clientX)} onPointerDown={(ev) => mueve(ev.clientX)} onPointerLeave={() => setI(null)} onBlur={() => setI(null)}
    onKeyDown={(ev) => { if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); setI(Math.min(dias.length - 1, Math.max(0, (i ?? corte) + (ev.key === 'ArrowRight' ? 1 : -1)))) } }}>
    {marcas.map((m) => <g key={m}><line x1={izq} x2={W - der} y1={y(m)} y2={y(m)} stroke={m === 0 ? 'var(--tenue)' : 'var(--linea)'} /><text x={izq - 6} y={y(m) + 4} text-anchor="end">{m.toLocaleString('es-ES')}</text></g>)}
    {[0, Math.floor((dias.length - 1) / 2), dias.length - 1].map((k, n) => <text key={k} x={x(k)} y={H - 4} text-anchor={['start', 'middle', 'end'][n]}>{diaDe(dias[k].fecha)} {mesCorto(mesDe(dias[k].fecha))}</text>)}
    <path d={linea(0, corte + 1)} fill="none" stroke="var(--serie-1)" stroke-width="2" /><path d={linea(corte, dias.length)} fill="none" stroke="var(--serie-1)" stroke-width="2" stroke-dasharray="5 4" />
    {i != null && <><line x1={x(i)} x2={x(i)} y1={arr} y2={H - aba} stroke="var(--tenue)" /><circle cx={x(i)} cy={y(dias[i].saldo)} r="5" fill="var(--serie-1)" stroke="var(--papel)" stroke-width="2" /></>}
  </svg>{i != null && <div class="globo num" style={`left:${Math.min(80, Math.max(22, (x(i) / W) * 100))}%`}>{fechaLarga(dias[i].fecha, false)}: <b>{eur(dias[i].saldo)}</b></div>}</div>
}

export function DetalleCuenta({ id }: { id: string }) {
  const { c, e, mes, hoy } = useDatos()
  const k = e.Cuentas[id], x = c.cuentasMes(mes).find((y) => y.cuenta.id === id)
  if (!k || !x) return <><Cabecera titulo="Cuenta" /><Vacio>No existe.</Vacio></>
  const actual = mes === c.mesActual, dias = c.simula(id, `${mes}-01`, finDeMes(mes)), neg = dias.find((d) => d.fecha >= hoy && d.saldo < 0)
  const pend = c.pendientes(mes).filter((m) => c.efecto(m, id)), res = c.categoriasMes(mes).filter((r) => r.cuentaReserva === id && r.reserva), hechos = c.delMes(mes).filter((m) => m.estado === 'pagado' && c.efecto(m, id)).reverse()
  const otros = c.movs.filter((m) => m.estado === 'pagado' && m.mes_presupuesto > mes && c.efecto(m, id))
  return <><Cabecera titulo={`${k.nombre} · ${nombreMes(mes)}`}><a class="icono" href={'#/cuenta-editar/' + enc(id)} aria-label="Editar cuenta"><svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" /></svg></a></Cabecera><div class="pila-g">
    <div class="tarjeta"><span class="tenue">{actual ? 'Hoy hay' : 'El mes empieza con'}</span><b style="display:block;font-size:2.2rem;line-height:1.15"><Eur v={actual ? x.hoy : x.inicioMes} /></b>
      <table style="margin-top:8px">{actual && x.otrosMeses !== 0 && <tr><td>Ya movido, pero cuenta en otro mes{otros.length ? ` (${otros.map((m) => m.concepto).join(', ')})` : ''}</td><td class="der"><Eur v={-x.otrosMeses} signo neutro /></td></tr>}
        {!actual && <tr><td>Hecho en el mes</td><td class="der"><Eur v={r2(x.actual - x.inicioMes)} signo neutro /></td></tr>}
        <tr><td>Pendiente del mes</td><td class="der"><Eur v={suma(pend.map((m) => c.efecto(m, id)))} signo neutro /></td></tr>{res.map((r) => <tr key={r.categoria.id}><td>Por gastar de {r.categoria.nombre}</td><td class="der"><Eur v={-r.reserva} neutro /></td></tr>)}
        <tr><td><b>Terminará el mes con</b></td><td class="der"><b><Eur v={x.proyectado} /></b></td></tr></table></div>
    {neg && <div class="aviso malo"><span class="crece">⚠ El {fechaLarga(neg.fecha)} se quedaría en {eur(neg.saldo)}.</span><a class="enlace" href={'#/traspaso?a=' + enc(id)}>Cubrir</a></div>}
    <Seccion t="Saldo día a día"><div class="tarjeta"><GraficoSaldo dias={dias} hoy={hoy} /><p class="peq tenue">{dias.some((d) => !d.real) && 'Línea discontinua: previsión. '}Aquí cada movimiento cuenta en su fecha real.</p>
      <details><summary>Ver los números</summary><table>{dias.filter((d) => d.eventos.some((ev) => ev.mov)).map((d) => <tr key={d.fecha}><td style="vertical-align:top">{diaDe(d.fecha)}</td><td class="peq">{d.eventos.filter((ev) => ev.mov).map((ev) => <div>{ev.concepto} <span class="num tenue">{eurSigno(ev.importe)}</span></div>)}</td><td class="der" style="vertical-align:top"><Eur v={d.saldo} /></td></tr>)}</table></details></div></Seccion>
    {pend.length > 0 && <Seccion t="Pendiente"><div class="lista">{pend.map((m) => <Mov key={m.id} m={m} cuenta={false} />)}</div></Seccion>}
    {hechos.length > 0 && <Seccion t="Hecho"><div class="lista">{hechos.map((m) => <Mov key={m.id} m={m} cuenta={false} />)}</div></Seccion>}
    <div class="dos-col"><a class="boton dos" href={'#/traspaso?a=' + enc(id)}>Calcular traspaso</a><a class="boton dos" href="#/cuadre">Cuadrar</a></div>
  </div></>
}

export function Traspaso({ q }: { q: URLSearchParams }) {
  const { c, e, hoy, mes } = useDatos()
  const base = mes < c.mesActual ? c.mesActual : mes
  const orden = c.cuentasMes(base).filter((x) => x.cuenta.activa).sort((a, b) => a.proyectado - b.proyectado).map((x) => x.cuenta.id)
  const [d, setD] = useState(q.get('a') ?? orden[0] ?? ''), [o, setO] = useState(orden.filter((x) => x !== (q.get('a') ?? orden[0])).at(-1) ?? '')
  const [hasta, setHasta] = useState(finDeMes(base)), [colchon, setColchon] = useState<number | null>(0)
  if (c.cuentas.length < 2) return <><Cabecera titulo="Traspaso" /><Vacio>Hacen falta al menos dos cuentas.</Vacio></>
  const colchonNum = colchon ?? 0, ok = d && o && d !== o, t = ok ? c.traspaso(o, d, hasta, colchon ?? 0) : null, N = (id: string) => e.Cuentas[id].nombre
  const minimo = t && c.simula(d, hoy, hasta).reduce((a, b) => (b.saldo < a.saldo ? b : a)), baja = minimo && t && r2(minimo.saldo + t.necesario) < 0 ? minimo : null
  const Prev = ({ p }: { p: NonNullable<typeof t>['destino'] }) => <>{p.meses.map((m) => <details key={m.mes}><summary style="justify-content:space-between;color:inherit;font-weight:400"><span>Pendiente de {nombreMes(m.mes, false)} ▾</span><Eur v={m.total} signo neutro /></summary><table class="peq">{m.eventos.map((ev) => <tr><td>{diaDe(ev.fecha)} · {ev.concepto}</td><td class="der"><Eur v={ev.importe} neutro /></td></tr>)}</table></details>)}</>
  const L = ({ t: k, v, fuerte }: { t: string; v: number; fuerte?: boolean }) => <div class="fila entre" style={'min-height:40px' + (fuerte ? ';font-weight:700' : '')}><span>{k}</span><Eur v={v} /></div>
  return <><Cabecera titulo="Calcular traspaso" /><div class="pila">
    <div class="dos-col"><Campo t="Cubrir la cuenta"><SelCuenta v={d} pon={setD} /></Campo><Campo t="Con dinero de"><SelCuenta v={o} pon={setO} /></Campo></div>
    <Fichas carril t="Hasta" v={hasta} pon={setHasta} xs={[0, 1, 2].map((n) => [finDeMes(sumaMes(c.mesActual, n)), `Fin de ${nombreMes(sumaMes(c.mesActual, n), false)}`])} />
    <div class="dos-col"><Campo t="Hasta el día"><input type="date" min={hoy} value={hasta} onChange={(ev) => ev.currentTarget.value >= hoy && setHasta(ev.currentTarget.value)} /></Campo><Campo t="Dejando al menos"><CampoImporte v={colchon} pon={setColchon} placeholder="0" /></Campo></div>
    {!ok && <Vacio>Elige dos cuentas distintas.</Vacio>}
    {t && <><div class="heroe"><span class="apoyo">{t.necesario ? `Pasa de ${N(o)} a ${N(d)}` : `${N(d)} no necesita dinero`}</span><span class="cifra num" style="display:block">{eur(t.necesario)}</span></div>
      <div class="tarjeta"><b>{N(d)}</b><L t="Hoy" v={t.destino.hoy} /><Prev p={t.destino} />{t.necesario > 0 && <L t="Traspaso" v={t.necesario} />}<L t={`Queda el ${fechaLarga(hasta, false)}`} v={t.finalDestino} fuerte /></div>
      <div class="tarjeta"><b>{N(o)}</b><L t="Hoy" v={t.origen.hoy} /><Prev p={t.origen} />{t.necesario > 0 && <L t="Traspaso" v={-t.necesario} />}<L t={`Queda el ${fechaLarga(hasta, false)}`} v={t.finalOrigen} fuerte />{t.finalOrigen < 0 && <p class="malo peq">⚠ {N(o)} acabaría en negativo.</p>}{!t.necesario && t.finalOrigen < colchonNum && <button class="boton dos ancho" onClick={() => { setD(o); setO(d) }}>Calcular al revés: cubrir {N(o)}</button>}</div>
      {baja && <div class="aviso"><span>Aun así, {N(d)} bajaría a {eur(r2(baja.saldo + t.necesario))} el {fechaLarga(baja.fecha, false)}. Para evitarlo harían falta {eur(r2(-baja.saldo))}.</span></div>}
      <p class="peq tenue">No cuenta lo que pertenece al presupuesto de meses posteriores, como la siguiente nómina.</p>
      {t.necesario > 0 && <button class="boton" onClick={async () => { if (await guarda(`Traspaso de ${eur(t.necesario)} apuntado`, A.guardaMovimientos(e, [A.movimientoNuevo({ tipo: 'traspaso', concepto: 'Traspaso', fecha: hoy, cuenta_id: o, cuenta_destino_id: d, importe: -t.necesario })]))) vuelve() }}>Ya lo he hecho: apuntarlo</button>}</>}
  </div></>
}

export function Cuadre() {
  const { c, e, hoy } = useDatos()
  const [v, setV] = useState<Record<string, number | null>>({})
  const [cat, setCat] = useState(c.categorias.find((k) => k.activa && k.presupuesto_habitual == null)?.id ?? '')
  return <><Cabecera titulo="Cuadrar con el banco" /><div class="pila"><p class="tenue">Escribe lo que dice cada banco ahora mismo.</p>
    {c.cuentas.filter((x) => x.activa).map((x) => { const s = c.saldoHoy(x), r = v[x.id], dif = r == null ? null : r2(r - s)
      return <div class="tarjeta pila" key={x.id}><div class="fila entre"><b>{x.nombre}</b><span class="tenue">En la app <Eur v={s} /></span></div><Campo t="Saldo real"><CampoImporte signo v={r ?? null} pon={(n) => setV({ ...v, [x.id]: n })} /></Campo>
        {dif === 0 && <p class="bueno">✓ Cuadra.</p>}
        {dif ? <><p>{dif > 0 ? 'En el banco hay' : 'En el banco faltan'} <b class="num">{eur(Math.abs(dif))}</b>{dif > 0 ? ' más' : ''}.</p>
          {c.movs.filter((m) => c.efecto(m, x.id) && Math.abs(Math.abs(m.importe) - Math.abs(dif)) < 0.005 && m.fecha >= sumaDias(hoy, -45) && m.fecha <= sumaDias(hoy, 15)).slice(0, 3).map((m) => <div key={m.id}><p class="peq tenue">Puede ser este, por el importe:</p><div class="lista" style="background:var(--fondo)"><Mov m={m} /></div></div>)}
          <div class="dos-col"><a class="boton dos" href="#/movimientos">Revisar</a><button class="boton" onClick={() => guarda(`Ajuste de ${eurSigno(dif)} en ${x.nombre}`, A.guardaMovimientos(e, [A.ajusteCuadre(x, dif, hoy, cat)]))}>Crear ajuste</button></div></> : null}</div> })}
    <Campo t="Los ajustes van a la categoría"><select value={cat} onChange={(ev) => setCat(ev.currentTarget.value)}><option value="">Ninguna</option>{c.categorias.map((k) => <option value={k.id}>{k.nombre}</option>)}</select></Campo>
  </div></>
}

export function DetalleDeuda({ id }: { id: string }) {
  const { c, e, hoy } = useDatos()
  const d = e.Deudas[id]
  const [abre, setAbre] = useState(false), [imp, setImp] = useState<number | null>(null), [fecha, setFecha] = useState(hoy), [cta, setCta] = useState(d?.cuenta_id ?? ''), [pagada, setPagada] = useState<'si' | 'no'>('no')
  const [modo, setModo] = useState<'cancelar' | 'igual' | 'cuota' | 'plazo'>('cancelar'), [cuota, setCuota] = useState<number | null>(null), [mesFin, setMesFin] = useState('')
  if (!d || d.borrado) return <><Cabecera titulo="Deuda" /><Vacio>Esta deuda ya no existe.</Vacio></>
  const s = e.Series[d.serie_id], fin = s && ultimoMes(s, c.lectivos)
  const pend = c.movs.filter((m) => m.serie_id === d.serie_id && m.serie_id && m.estado === 'pendiente'), amort = c.movs.filter((m) => m.deuda_id === id && !m.serie_id)
  return <><Cabecera titulo={d.nombre}><a class="icono" href={'#/deuda-editar/' + enc(id)} aria-label="Editar deuda"><svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" /></svg></a></Cabecera><div class="pila-g">
    <div class="tarjeta"><table>{d.capital_pendiente != null && <tr><td>Debes</td><td class="der"><b class="num">{eur(d.capital_pendiente)}</b></td></tr>}{s && <><tr><td>Cuota</td><td class="der num">{eur(Math.abs(s.importe))}</td></tr><tr><td>Se carga</td><td class="der">Día {s.dia_mes}, {e.Cuentas[s.cuenta_id]?.nombre}</td></tr></>}<tr><td>Termina</td><td class="der">{fin ? nombreMes(fin) : 'Sin fecha'}</td></tr>{fin && fin <= sumaMes(c.mesActual, 12) && <><tr><td>Cuotas pendientes</td><td class="der">{pend.length}</td></tr><tr><td>Suman</td><td class="der num">{eur(-suma(pend.map((m) => m.importe)))}</td></tr></>}</table>{d.notas && <p class="peq tenue" style="white-space:pre-line">{d.notas}</p>}</div>
    <button class="boton dos" onClick={() => setAbre(!abre)}>Amortizar o cancelar</button>
    {abre && <form class="tarjeta pila" onSubmit={async (ev) => {
      ev.preventDefault()
      if (!imp) return avisaPan('Escribe un importe.')
      if (!cta) return avisaPan('Elige una cuenta.')
      if (modo === 'cuota' && !cuota) return avisaPan('Escribe la nueva cuota.')
      if (modo === 'plazo' && !mesFin) return avisaPan('Elige el nuevo último mes.')
      const cuotas = modo === 'cuota' ? { modo, importe: cuota! } : modo === 'plazo' ? { modo, mes: mesFin } : { modo }
      if (await guarda(`${modo === 'cancelar' ? 'Cancelación' : 'Amortización'} de ${eur(imp)}`, A.amortiza(e, d, { importe: imp, fecha, cuentaId: cta, pagada: pagada === 'si', cuotas }, hoy))) setAbre(false)
    }}>
      <Campo t="Importe"><CampoImporte v={imp} pon={setImp} /></Campo>{d.capital_pendiente != null && <button type="button" class="enlace" onClick={() => setImp(d.capital_pendiente)}>Todo lo pendiente: {eur(d.capital_pendiente)}</button>}
      <div class="dos-col"><Campo t="Fecha"><input type="date" value={fecha} onChange={(ev) => ev.currentTarget.value && setFecha(ev.currentTarget.value)} /></Campo><Campo t="Cuenta"><SelCuenta v={cta} pon={setCta} /></Campo></div>
      <Segmento t="Estado" v={pagada} pon={setPagada} xs={[['no', 'Prevista'], ['si', 'Ya pagada']]} />
      <Campo t="Después, las cuotas"><select value={modo} onChange={(ev) => setModo(ev.currentTarget.value as typeof modo)}><option value="cancelar">Desaparecen: queda cancelada</option><option value="igual">Siguen igual</option><option value="cuota">Bajan de importe</option><option value="plazo">Terminan antes</option></select></Campo>
      {modo === 'cuota' && <Campo t="Nueva cuota"><CampoImporte v={cuota} pon={setCuota} /></Campo>}{modo === 'plazo' && <Campo t="Nuevo último mes"><input type="month" value={mesFin} onChange={(ev) => setMesFin(ev.currentTarget.value)} /></Campo>}
      <button class="boton">Guardar</button></form>}
    {amort.length > 0 && <Seccion t="Amortizaciones"><div class="lista">{amort.map((m) => <Mov key={m.id} m={m} />)}</div></Seccion>}
    {pend.length > 0 && <Seccion t="Próximas cuotas"><div class="lista">{pend.slice(0, 12).map((m) => <Mov key={m.id} m={m} />)}</div></Seccion>}
    <button class="enlace malo" onClick={async () => { if (await confirma(`¿Eliminar «${d.nombre}»?`, 'Eliminar', 'También se quitan sus cuotas pendientes. Lo pagado se conserva.', true)) { const f = s ? A.guardaSerie(e, { ...s, borrado: true }, '2000-01', hoy).filter((x) => x.tabla !== 'Deudas') : []; if (await guarda(`Deuda eliminada: ${d.nombre}`, [...f, A.pon(e, 'Deudas', { ...d, borrado: true })])) vuelve() } }}>Eliminar deuda</button>
  </div></>
}

export function Prorrateo() {
  const { c } = useDatos()
  const p = c.prorrateo(), ult = p.filas.filter((f) => f.deuda && f.fin).map((f) => f.fin!).sort().at(-1)
  const T = ({ deuda }: { deuda: boolean }) => <div class="tarjeta"><table>{p.filas.filter((f) => f.deuda === deuda).map((f) => <tr key={f.serie.id}><td>{f.serie.concepto}<div class="peq tenue">{eur(Math.abs(f.serie.importe))} × {f.veces} al año{f.fin && ` · hasta ${nombreMes(f.fin)}`}</div></td><td class="der num">{eur(f.mensual)}</td></tr>)}</table></div>
  return <><Cabecera titulo="Gasto fijo mensual" /><div class="pila-g"><p>Tus fijos estables son <b class="num">{eur(p.estructural)}</b> al mes{p.deuda > 0 && <>; con las deudas actuales, <b class="num">{eur(p.total)}</b>{ult && ` hasta que termine la última, en ${nombreMes(ult)}`}</>}. Los pagos que no son mensuales se reparten entre los doce meses.</p>
    {p.estructural > 0 && <Seccion t="Estables"><T deuda={false} /></Seccion>}{p.deuda > 0 && <Seccion t="Deudas"><T deuda /></Seccion>}</div></>
}

export function Cierre() {
  const { c, e, hoy, mes } = useDatos()
  const [pasar, setPasar] = useState(true)
  const m = c.cerrado(mes), r = c.resumen(mes), pend = c.pendientes(mes)
  if (m) return <><Cabecera titulo={`Cierre de ${nombreMes(mes)}`} /><div class="pila"><p>Cerrado el {fechaLarga(m.cerrado_en.slice(0, 10))} con un TOTAL de <b class="num">{eur(m.total)}</b>.</p><button class="boton dos" onClick={async () => { if (await confirma(`¿Reabrir ${nombreMes(mes)}?`, 'Reabrir', 'Sus cifras vuelven a calcularse con los movimientos.')) void guarda(`${nombreMes(mes)} reabierto`, [A.pon(e, 'Cierres', { ...m, borrado: true })], { cierre: true }) }}>Reabrir el mes</button></div></>
  return <><Cabecera titulo={`Cerrar ${nombreMes(mes)}`} /><div class="pila-g">
    <div class="tarjeta"><b>1. Comprueba los saldos</b><p class="peq tenue">Antes de cerrar conviene que la app y los bancos coincidan.</p><a class="enlace" href="#/cuadre">Cuadrar con el banco</a></div>
    <Seccion t="2. Revisa lo pendiente">{pend.length ? <><div class="lista">{pend.map((x) => <Mov key={x.id} m={x} />)}</div><Casilla v={pasar} pon={setPasar}>Pasar lo pendiente a {nombreMes(sumaMes(mes, 1), false)}</Casilla></> : <Vacio>No queda nada pendiente.</Vacio>}</Seccion>
    <Seccion t="3. Cierra"><div class="tarjeta"><table><tr><td>Ingresos</td><td class="der num">{eur(r.ingresos)}</td></tr><tr><td>Gastos</td><td class="der num">{eur(r.gastos)}</td></tr><tr><td>TOTAL previsto</td><td class="der num"><b>{eur(r.total)}</b></td></tr></table><p class="peq tenue">Al cerrar, estas cifras quedan congeladas{r.gastosPrevistosCategorias > 0 && ` y se liberan los ${eur(r.gastosPrevistosCategorias)} de categorías sin gastar`}.</p></div>
      {mes > c.mesActual ? <p class="tenue">Este mes aún no ha empezado.</p> : <button class="boton" onClick={async () => { if (await confirma(`¿Cerrar ${nombreMes(mes)}?`, 'Cerrar mes', mes === c.mesActual && diaDe(hoy) < 25 ? 'El mes todavía no ha terminado.' : undefined) && await guarda(`${nombreMes(mes)} cerrado`, A.cierraMes(e, hoy, mes, pasar, new Date().toISOString()), { cierre: true })) vuelve() }}>Cerrar {nombreMes(mes)}</button>}</Seccion></div></>
}

async function copia(t: string) { try { await navigator.clipboard.writeText(t); avisaPan('Copiado.') } catch { avisaPan('No se ha podido copiar: selecciona el texto a mano.') } }

export function Diario() {
  const { c } = useDatos()
  const d = resumenDiario(c), md = diarioMarkdown(d)
  return <><Cabecera titulo={d.titulo} /><div class="pila-g">
    <div class="dos-col"><button class="boton" onClick={() => copia(md)}>Copiar texto</button>{'share' in navigator && <button class="boton dos" onClick={() => navigator.share({ title: d.titulo, text: md }).catch(() => {})}>Compartir</button>}</div>
    <Seccion t={`Gastos de ayer, ${fechaLarga(d.ayer, false)}`}><div class="tarjeta">{d.gastosAyer.length ? <table>{d.gastosAyer.map((g) => <tr><td>{g.concepto}<div class="peq tenue">{g.detalle}</div></td><td class="der num">{eur(g.importe)}</td></tr>)}</table> : 'Sin gastos ayer.'}</div></Seccion>
    <Seccion t={`Balance de ${nombreMes(c.mesActual, false)}`}><div class="tarjeta"><table>{d.balance.map(([k, v]) => <tr><td>{k}</td><td class="der"><Eur v={v} /></td></tr>)}</table></div></Seccion>
    {d.categorias.length > 0 && <Seccion t="Lo que queda"><div class="tarjeta"><table class="peq"><tr><th>Categoría</th><th class="der">Gastado</th><th class="der">Presup.</th><th class="der">Queda</th></tr>{d.categorias.map((k) => <tr><td>{k.nombre}</td><td class="der num">{eur(k.gastado)}</td><td class="der num">{eur(k.presupuesto)}</td><td class="der"><Eur v={k.queda} /></td></tr>)}</table></div></Seccion>}
    <Seccion t="Conclusión"><div class="tarjeta">{d.conclusion.join(' ')}</div></Seccion></div></>
}

export function Informes() {
  const { c, e, mes } = useDatos()
  const [n, setN] = useState('6')
  const conDatos = [...new Set(c.movs.map((m) => m.mes_presupuesto))].filter((m) => m <= mes).sort().slice(-Number(n))
  const xs = conDatos.map((m) => c.resumen(m)), max = Math.max(1, ...xs.flatMap((x) => [x.ingresos, -x.gastos]))
  const [sel, setSel] = useState<string | null>(null), s = xs.find((x) => x.mes === sel)
  const W = 340, H = 150, ancho = W / Math.max(1, xs.length), b = Math.min(20, ancho / 2 - 5), alto = (v: number) => (Math.max(0, v) / max) * (H - 24)
  const barra = (x: number, h: number) => { const r = Math.min(4, h), y = H - 20; return `M${x} ${y}V${y - h + r}q0 ${-r} ${r} ${-r}h${b - 2 * r}q${r} 0 ${r} ${r}V${y}z` }
  const baja = () => { const u = URL.createObjectURL(new Blob([csvMovimientos(c, conDatos)], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = u; a.download = `movimientos-${conDatos[0]}-a-${conDatos.at(-1)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000) }
  return <><Cabecera titulo="Comparar meses" /><div class="pila-g">
    <Fichas t="Meses" v={n} pon={setN} xs={[['3', '3 meses'], ['6', '6 meses'], ['12', '12 meses']]} />
    {!xs.length ? <Vacio>Aún no hay movimientos.</Vacio> : <>
      <Seccion t="Ingresos y gastos"><div class="tarjeta"><div class="leyenda"><span><i style="background:var(--serie-1)" />Ingresos</span><span><i style="background:var(--serie-2)" />Gastos</span></div>
        <div class="grafico" style="margin-top:34px"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ingresos y gastos por mes; los valores están en la tabla de abajo" onPointerLeave={() => setSel(null)}><line x1="0" x2={W} y1={H - 20} y2={H - 20} stroke="var(--linea)" />
          {xs.map((x, i) => { const cx = ancho * (i + 0.5); return <g key={x.mes} onPointerEnter={() => setSel(x.mes)} onPointerDown={() => setSel(x.mes)}><rect x={ancho * i} y="0" width={ancho} height={H} fill={sel === x.mes ? 'var(--hueco)' : 'transparent'} rx="6" /><path d={barra(cx - b - 1, alto(x.ingresos))} fill="var(--serie-1)" /><path d={barra(cx + 1, alto(-x.gastos))} fill="var(--serie-2)" /><text x={cx} y={H - 5} text-anchor="middle">{mesCorto(x.mes)}</text></g> })}</svg>
          {s && <div class="globo num" style="left:50%;top:-34px">{nombreMes(s.mes)}: {eur(s.ingresos)} / {eur(-s.gastos)}</div>}</div></div></Seccion>
      <Seccion t="En cifras (€)"><div class="tarjeta"><table class="peq"><tr><th>Mes</th><th class="der">Ingresos</th><th class="der">Gastos</th><th class="der">Ahorro</th></tr>{[...xs].reverse().map((x) => <tr><td>{mesCorto(x.mes)} {x.mes.slice(2, 4)}</td><td class="der num">{num(x.ingresos)}</td><td class="der num">{num(-x.gastos)}</td><td class={'der num' + (x.ahorro < 0 ? ' malo' : '')}>{num(x.ahorro)}</td></tr>)}</table></div></Seccion>
      <Seccion t="Gasto por categoría">{c.categorias.map((k) => { const f = conDatos.map((m) => ({ m, k: c.categoriasMes(m).find((y) => y.categoria.id === k.id) })), t = f.map((y) => y.k?.gastado ?? 0); return t.some(Boolean) && <details class="tarjeta" key={k.id} style="padding-block:4px"><summary style="justify-content:space-between;color:inherit"><span>{k.icono} {k.nombre}</span><span class="tenue">media <span class="num">{eur(suma(t) / t.length)}</span></span></summary><table class="peq">{[...f].reverse().map((y) => <tr><td>{nombreMes(y.m)}</td><td class="der num">{eur(y.k?.gastado ?? 0)}{y.k?.presupuesto != null && <span class="tenue"> de {eur(y.k.presupuesto)}</span>}</td></tr>)}</table></details> })}</Seccion>
      <button class="boton dos" onClick={baja}>Descargar movimientos en CSV</button></>}
    <Coberturas key={e.Config.coberturas?.valor} /></div></>
}

function Coberturas() {
  const { c, e } = useDatos()
  const cobs = leeCoberturas(e), [ed, setEd] = useState<{ i: number; v: Cobertura } | null>(null)
  const ingresos = Object.values(e.Series).filter((s) => s.tipo === 'ingreso' && c.serieActiva(s)), bloques = bloquesGasto(c)
  const mensual = (id: string) => { const s = e.Series[id]; return s && c.serieActiva(s) ? r2((s.importe * vecesAlAno(s, c.lectivos)) / 12) : 0 }
  const salva = (l: Cobertura[]) => guarda('Coberturas actualizadas', [A.ponConfig(e, 'coberturas', JSON.stringify(l), 'Qué ingresos cubren qué gastos (lo edita la app)')], { mudo: true })
  const alterna = (l: string[], x: string) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x])
  return <Seccion t="Qué ingreso cubre qué" accion={!ed && <button class="enlace" onClick={() => setEd({ i: cobs.length, v: { nombre: '', ingresos: [], gastos: [] } })}>Añadir</button>}>
    {cobs.map((x, i) => { const r = evaluaCobertura(c, x, mensual); return <button class="tarjeta" style="border:0;text-align:left" key={i} onClick={() => setEd({ i, v: x })}>
      <span class="fila entre"><b>{x.ingresos.map((k) => e.Series[k]?.concepto ?? '¿?').join(' + ')}</b><b class={'etq ' + (r.margen < 0 ? 'malo' : r.juicio === 'Suficiente' ? '' : 'ojo')}>{r.juicio}</b></span>
      <span class="tenue peq" style="display:block">cubre {x.gastos.map((k) => bloques.find((b) => b.id === k)?.nombre ?? '—').join(' + ')}</span><span class="peq num" style="white-space:normal">{eur(r.entra)} − {eur(r.sale)} = <Eur v={r.margen} signo /></span></button> })}
    {!cobs.length && !ed && <Vacio>Asigna ingresos a bloques de gasto para ver si llegan: por ejemplo, la nómina para los fijos.</Vacio>}
    {ed && <div class="tarjeta pila"><b>Estos ingresos…</b>{ingresos.map((s) => <Casilla key={s.id} v={ed.v.ingresos.includes(s.id)} pon={() => setEd({ ...ed, v: { ...ed.v, ingresos: alterna(ed.v.ingresos, s.id) } })}>{s.concepto} <span class="tenue num">{eur(mensual(s.id))}/mes</span></Casilla>)}{!ingresos.length && <p class="tenue">Primero añade ingresos fijos.</p>}
      <b>…cubren estos gastos</b>{bloques.map((b) => <Casilla key={b.id} v={ed.v.gastos.includes(b.id)} pon={() => setEd({ ...ed, v: { ...ed.v, gastos: alterna(ed.v.gastos, b.id) } })}>{b.nombre} <span class="tenue num">{eur(b.importe)}/mes</span></Casilla>)}
      <button class="boton" disabled={!ed.v.ingresos.length || !ed.v.gastos.length} onClick={() => { const l = [...cobs]; l[ed.i] = ed.v; void salva(l); setEd(null) }}>Guardar</button><div class="dos-col"><button class="boton dos" onClick={() => setEd(null)}>Cancelar</button>{ed.i < cobs.length && <button class="boton peligro" onClick={() => { void salva(cobs.filter((_, i) => i !== ed.i)); setEd(null) }}>Quitar</button>}</div></div>}
  </Seccion>
}

