// Las cinco secciones de la barra inferior.
import { useState } from 'preact/hooks'
import { eur, eurSigno, suma } from '../lib/dinero'
import { diaDe, finDeMes, fechaLarga, mesDe, nombreMes, sumaDias, sumaMes } from '../lib/fechas'
import { plano } from '../lib/texto'
import type { ResumenCuenta } from '../dominio/calculos'
import { describePatron, ultimoMes } from '../dominio/series'
import type { Serie } from '../dominio/tipos'
import { pregunta, useDatos, ve } from './app'
import { CabeceraMes, Categoria, Eur, Fichas, Mov, Seccion, Vacio } from './comp'

function Cuenta({ x }: { x: ResumenCuenta }) {
  const { c, mes } = useDatos()
  const actual = mes === c.mesActual, bajo = actual && x.hoy >= 0 ? c.descubierto(x.cuenta.id, finDeMes(mes)) : null
  return <button class="item" onClick={() => ve('/cuenta/' + encodeURIComponent(x.cuenta.id))}>
    <span class="crece"><b style="font-weight:600">{x.cuenta.nombre}</b>
      <span class="peq tenue">{actual ? 'Fin de mes' : 'Empieza con'} <Eur v={actual ? x.proyectado : x.inicioMes} /></span>
      {bajo && <span class="peq malo">⚠ En negativo el día {diaDe(bajo.fecha)}</span>}</span>
    <span style="text-align:right"><b style="font-size:1.12rem"><Eur v={actual ? x.hoy : x.proyectado} /></b><small class="tenue" style="display:block">{actual ? 'hoy' : 'al terminar'}</small></span>
  </button>
}

export function Resumen() {
  const { c, mes, e, hoy } = useDatos()
  const cierre = c.cerrado(mes), vivo = c.resumen(mes)
  const r = cierre ? { ...vivo, total: cierre.total, ingresos: cierre.ingresos, gastos: cierre.gastos, ajustes: cierre.ajustes, ahorro: cierre.ahorro, liquidez: cierre.liquidez } : vivo
  const desglosa = (t: string, filas: [string, number][]) => pregunta(t, [{ valor: '', texto: 'Entendido' }], filas.filter((f, i) => f[1] || i === filas.length - 1).map(([k, v]) => `${k}: ${eur(v)}`).join('\n'))
  if (!c.cuentas.length) return <PrimerosPasos />
  const pend = c.pendientes(mes), prox = mes === c.mesActual ? c.movs.filter((m) => m.estado === 'pendiente' && m.fecha <= sumaDias(hoy, 7)) : pend.slice(0, 6)
  const fueraMes = prox.filter((m) => m.mes_presupuesto !== mes).length
  return <><CabeceraMes /><div class="pila-g">
    <div class="pila" style="gap:10px">
      <button class="heroe" onClick={() => desglosa('De dónde sale el TOTAL', [['Terminó el mes anterior', r.saldoAnterior], ['Ingresos', r.ingresos], ['Gastos', r.gastos], ['Ajustes de cuadre', r.ajustes], ['Ya incluido en el saldo inicial', r.yaEnSaldoInicial], ['TOTAL', r.total]])}>
        <span class="apoyo">{cierre ? 'Mes cerrado con' : mes < c.mesActual ? 'Terminó con' : 'Terminará el mes con'}</span>
        <span class="cifra num" style="display:block">{eur(r.total)}</span>
        <span class="apoyo">{r.ahorro >= 0 ? `Suma ${eur(r.ahorro)}` : `Resta ${eur(-r.ahorro)}`} respecto al mes anterior</span>
      </button>
      {cierre && Math.abs(cierre.total - vivo.total) > 0.005 && <div class="aviso peq">Tras el cierre hubo correcciones: recalculado hoy daría {eur(vivo.total)}.</div>}
      <div class="rejilla">
        <button onClick={() => desglosa('Ingresos', [['Cobrado', suma(c.delMes(mes).filter((m) => m.tipo === 'ingreso' && m.estado === 'pagado').map((m) => m.importe))], ['Por cobrar', suma(pend.filter((m) => m.tipo === 'ingreso').map((m) => m.importe))], ['Total', r.ingresos]])}><span class="peq tenue">Ingresos</span><Eur v={r.ingresos} signo /></button>
        <button onClick={() => desglosa('Gastos', [['Pagado', suma(c.delMes(mes).filter((m) => m.tipo === 'gasto' && m.estado === 'pagado').map((m) => m.importe))], ['Pendiente', suma(pend.filter((m) => m.tipo === 'gasto').map((m) => m.importe))], ['Presupuesto de categorías por gastar', -vivo.gastosPrevistosCategorias], ['Total', r.gastos]])}><span class="peq tenue">Gastos</span><Eur v={r.gastos} neutro /></button>
        <button onClick={() => desglosa('Ahorro', [['TOTAL', r.total], ['TOTAL del mes anterior', r.saldoAnterior], ['Ahorro', r.ahorro]])}><span class="peq tenue">Ahorro</span><Eur v={r.ahorro} signo /></button>
        <button onClick={() => desglosa('Liquidez: lo que aún tiene que entrar o salir', [['Por cobrar', suma(pend.filter((m) => m.importe > 0).map((m) => m.importe))], ['Por pagar', suma(pend.filter((m) => m.importe < 0 && m.tipo !== 'traspaso').map((m) => m.importe))], ['Presupuesto de categorías por gastar', -vivo.gastosPrevistosCategorias], ['Liquidez', r.liquidez]])}><span class="peq tenue">Liquidez pendiente</span><Eur v={r.liquidez} signo /></button>
      </div>
    </div>
    <Seccion t="Lo que queda por gastar">{c.categoriasMes(mes).length ? <div class="lista">{c.categoriasMes(mes).map((k) => <Categoria key={k.categoria.id} k={k} />)}</div> : <Vacio>Aún no hay categorías. <a href="#/categoria-editar/nueva">Crear la primera</a></Vacio>}</Seccion>
    <Seccion t="Cuentas" accion={<a class="enlace" href="#/traspaso">Calcular traspaso</a>}><div class="lista">{c.cuentasMes(mes).map((x) => <Cuenta key={x.cuenta.id} x={x} />)}</div></Seccion>
    <Seccion t={mes === c.mesActual ? 'Próximos 7 días' : 'Pendiente'} accion={<a class="enlace" href="#/movimientos?f=pendiente">Ver todo</a>}>
      {prox.length ? <div class="lista">{prox.map((m) => <Mov key={m.id} m={m} />)}</div> : <Vacio>Nada pendiente.</Vacio>}
      {fueraMes > 0 && <p class="peq tenue">Incluye {fueraMes === 1 ? 'uno que cuenta' : `${fueraMes} que cuentan`} en otro mes.</p>}
    </Seccion>
    {Object.values(e.Sobres).some((s) => !s.borrado && s.estado === 'abierto') && <Seccion t="Sobres"><Sobres abiertos /></Seccion>}
  </div></>
}

function PrimerosPasos() {
  return <><CabeceraMes /><div class="pila-g"><div class="pila"><h2 style="font-size:1.4rem">Empieza por tus cuentas</h2><p class="tenue">Añade cada banco y el efectivo con el dinero que tienen hoy. Después, las categorías y los gastos fijos.</p></div>
    <a class="boton" href="#/cuenta-editar/nueva">Añadir la primera cuenta</a>
    <a class="boton dos" href="#/importar">Importar desde una hoja «Pres.AAMM»</a></div></>
}

export function Movimientos({ q }: { q: URLSearchParams }) {
  const { c, e, mes } = useDatos()
  const [busca, setBusca] = useState('')
  const [estado, setEstado] = useState(q.get('f') ?? '')
  const [cuenta, setCuenta] = useState(''), [cat, setCat] = useState(''), [tipo, setTipo] = useState(''), [porCuenta, setPorCuenta] = useState(false)
  const t = plano(busca)
  const xs = c.delMes(mes).filter((m) => (!estado || m.estado === estado) && (!cuenta || m.cuenta_id === cuenta || m.cuenta_destino_id === cuenta) && (!cat || m.categoria_id === cat || m.sobre_id === cat) && (!tipo || m.tipo === tipo)
    && (!t || plano(`${m.concepto} ${m.notas} ${Math.abs(m.importe).toFixed(2).replace('.', ',')}`).includes(t)))
  const grupos: [string, typeof xs][] = porCuenta ? c.cuentas.map((k) => [k.nombre, xs.filter((m) => m.cuenta_id === k.id)]) : [['Pendientes', xs.filter((m) => m.estado === 'pendiente')], ['Hechos', xs.filter((m) => m.estado === 'pagado').reverse()]]
  const filtros = [cuenta, cat, tipo].filter(Boolean).length
  return <><CabeceraMes /><div class="pila">
    <input class="busca" type="search" placeholder="Buscar concepto o importe" aria-label="Buscar" value={busca} onInput={(ev) => setBusca(ev.currentTarget.value)} />
    <Fichas t="Estado" v={estado} pon={setEstado} xs={[['', 'Todos'], ['pendiente', 'Pendientes'], ['pagado', 'Hechos']]} />
    <details><summary>Filtros{filtros ? ` (${filtros})` : ''}</summary><div class="pila">
      <div class="dos-col">
        <label class="campo"><span>Cuenta</span><select value={cuenta} onChange={(ev) => setCuenta(ev.currentTarget.value)}><option value="">Todas</option>{c.cuentas.map((x) => <option value={x.id}>{x.nombre}</option>)}</select></label>
        <label class="campo"><span>Tipo</span><select value={tipo} onChange={(ev) => setTipo(ev.currentTarget.value)}><option value="">Todos</option><option value="gasto">Gastos</option><option value="ingreso">Ingresos</option><option value="traspaso">Traspasos</option><option value="ajuste">Ajustes</option></select></label>
        <label class="campo"><span>Categoría o sobre</span><select value={cat} onChange={(ev) => setCat(ev.currentTarget.value)}><option value="">Todas</option>{c.categorias.map((x) => <option value={x.id}>{x.nombre}</option>)}{Object.values(e.Sobres).filter((s) => !s.borrado).map((s) => <option value={s.id}>{s.nombre}</option>)}</select></label>
        <label class="casilla" style="align-self:end"><input type="checkbox" checked={porCuenta} onChange={(ev) => setPorCuenta(ev.currentTarget.checked)} />Agrupar por cuenta</label>
      </div></div></details>
    {grupos.filter(([, l]) => l.length).map(([n, l]) => <Seccion key={n} t={n} accion={<span class="tenue"><Eur neutro v={suma(l.filter((m) => m.tipo !== 'traspaso').map((m) => m.importe))} signo /></span>}><div class="lista">{l.map((m) => <Mov key={m.id} m={m} />)}</div></Seccion>)}
    {!xs.length && <Vacio>{c.delMes(mes).length ? 'Ningún movimiento coincide.' : `No hay movimientos en ${nombreMes(mes)}.`}</Vacio>}
  </div></>
}

export function Fijos() {
  const { c, e } = useDatos()
  const [ver, setVer] = useState<'gasto' | 'ingreso' | 'fin'>('gasto')
  const todas = Object.values(e.Series).filter((s) => !s.borrado).sort((a, b) => a.dia_mes - b.dia_mes)
  const activas = todas.filter((s) => c.serieActiva(s)), fin = (s: Serie) => ultimoMes(s, c.lectivos)
  const pronto = activas.filter((s) => { const f = fin(s); return f && f <= sumaMes(c.mesActual, 3) })
  const p = c.prorrateo()
  const lista = (xs: Serie[]) => <div class="lista">{xs.map((s) => <button key={s.id} class="item" onClick={() => ve('/fijo/' + encodeURIComponent(s.id))}>
    <span class="dia"><small>día</small><b class="num">{s.dia_mes}</b></span>
    <span class="crece"><span style="font-weight:550">{s.concepto} {s.deuda_id && <b class="etq">Deuda</b>}</span><span class="peq tenue">{e.Cuentas[s.cuenta_id]?.nombre ?? '¿Cuenta?'} · {describePatron(s, c.lectivos)}{fin(s) ? ` · hasta ${nombreMes(fin(s)!)}` : ''}</span></span>
    <span style="font-weight:600">{s.importe_estimado && <span class="tenue">≈ </span>}<Eur v={s.importe} signo neutro={s.importe < 0} /></span></button>)}</div>
  const xs = activas.filter((s) => s.tipo === ver)
  return <><CabeceraMes /><div class="pila-g">
    <button class="tarjeta" style="border:0;text-align:left;width:100%" onClick={() => ve('/prorrateo')}>
      <span class="peq tenue">Tus fijos, repartidos por mes</span><b style="font-size:1.7rem;display:block" class="num">{eur(p.total)}<small class="tenue" style="font-size:1rem"> al mes</small></b>
      <span class="peq tenue"><span class="num">{eur(p.estructural)}</span> estables{p.deuda > 0 && <> + <span class="num">{eur(p.deuda)}</span> de deudas</>}</span></button>
    <Fichas t="Mostrar" v={ver} pon={(v) => setVer(v as typeof ver)} xs={[['gasto', 'Gastos'], ['ingreso', 'Ingresos'], ['fin', 'Caducados']]} />
    {ver === 'gasto' && pronto.length > 0 && <Seccion t="Terminan pronto">{lista(pronto)}</Seccion>}
    {ver === 'fin' ? (todas.some((s) => !c.serieActiva(s)) ? lista(todas.filter((s) => !c.serieActiva(s))) : <Vacio>Ninguno ha caducado.</Vacio>)
      : xs.length ? <Seccion t={ver === 'gasto' ? 'Gastos fijos' : 'Ingresos fijos'}>{lista(xs)}</Seccion> : <Vacio>Aún no hay {ver === 'gasto' ? 'gastos' : 'ingresos'} fijos.</Vacio>}
    <a class="boton" href={'#/fijo/nuevo' + (ver === 'ingreso' ? '?tipo=ingreso' : '')}>Añadir {ver === 'ingreso' ? 'ingreso' : 'gasto'} fijo</a>
  </div></>
}

export function Sobres({ abiertos }: { abiertos: boolean }) {
  const { c, e } = useDatos()
  return <div class="lista">{Object.values(e.Sobres).filter((s) => !s.borrado && (s.estado === 'abierto') === abiertos).map((s) => { const x = c.sobre(s); return <button key={s.id} class="item" style="display:block;padding-block:12px" onClick={() => ve('/sobre/' + encodeURIComponent(s.id))}>
    <span class="fila entre"><b style="font-weight:600">{s.nombre}</b><b class={x.resto < 0 ? 'malo' : ''}>{x.resto < 0 ? 'Te pasas ' : 'Quedan '}<span class="num">{eur(Math.abs(x.resto))}</span></b></span>
    <span class={'barra' + (x.resto < 0 ? ' excedido' : '')} style="display:block">{x.gastado > 0 && <span style={`width:${Math.min(100, (x.gastado / (x.asignado || 1)) * 100)}%`} />}</span>
    <span class="peq tenue">Gastado <span class="num">{eur(x.gastado)}</span> de <span class="num">{eur(x.asignado)}</span>{s.fecha_objetivo && ` · para el ${fechaLarga(s.fecha_objetivo, false)}`}</span></button> })}</div>
}

export function Presupuestos() {
  const { c, e, mes } = useDatos()
  const hay = (abierto: boolean) => Object.values(e.Sobres).some((s) => !s.borrado && (s.estado === 'abierto') === abierto)
  return <><CabeceraMes /><div class="pila-g">
    <Seccion t="Categorías del mes" accion={<a class="enlace" href="#/categoria-editar/nueva">Añadir</a>}>{c.categoriasMes(mes).length ? <div class="lista">{c.categoriasMes(mes).map((k) => <Categoria key={k.categoria.id} k={k} />)}</div> : <Vacio>Crea categorías como «Compras» u «Ocio», con o sin presupuesto.</Vacio>}
      {mes === c.mesActual && <p class="peq tenue">La raya vertical marca el día de hoy: si la barra la supera, el gasto va más rápido que el mes.</p>}</Seccion>
    <Seccion t="Sobres" accion={<a class="enlace" href="#/sobre-editar/nuevo">Añadir</a>}>{hay(true) ? <Sobres abiertos /> : <Vacio>Un sobre aparta dinero para algo concreto: unas vacaciones, Navidad, una compra grande.</Vacio>}</Seccion>
    {hay(false) && <details><summary>Sobres cerrados</summary><Sobres abiertos={false} /></details>}
  </div></>
}

export function Cuentas() {
  const { c, e, mes } = useDatos()
  const xs = c.cuentasMes(mes), deudas = Object.values(e.Deudas).filter((d) => !d.borrado)
  return <><CabeceraMes /><div class="pila-g">
    <div class="tarjeta fila entre"><span>{mes === c.mesActual ? 'Tienes hoy' : `Al terminar ${nombreMes(mes, false)}`}</span><b style="font-size:1.5rem"><Eur v={suma(xs.map((x) => (mes === c.mesActual ? x.hoy : x.proyectado)))} /></b></div>
    <Seccion t="Cuentas" accion={<a class="enlace" href="#/cuenta-editar/nueva">Añadir</a>}>{xs.length ? <div class="lista">{xs.map((x) => <Cuenta key={x.cuenta.id} x={x} />)}</div> : <Vacio>Añade tu primera cuenta.</Vacio>}</Seccion>
    <div class="dos-col"><a class="boton dos" href="#/traspaso">Calcular traspaso</a><a class="boton dos" href="#/cuadre">Cuadrar con el banco</a></div>
    <Seccion t="Deudas" accion={<a class="enlace" href="#/deuda-editar/nueva">Añadir</a>}>{deudas.length ? <div class="lista">{deudas.map((d) => {
      const s = e.Series[d.serie_id], f = s && ultimoMes(s, c.lectivos), viva = s && c.serieActiva(s)
      const quedan = s ? c.movs.filter((m) => m.serie_id === s.id && m.estado === 'pendiente').length : 0
      return <button key={d.id} class="item" onClick={() => ve('/deuda/' + encodeURIComponent(d.id))}><span class="crece"><span style="font-weight:550">{d.nombre}</span><span class="peq tenue">{viva ? (f ? `Termina en ${nombreMes(f)}${f <= sumaMes(mesDe(c.hoy), 12) ? ` · quedan ${quedan}` : ''}` : 'Sin fecha de fin') : 'Terminada'}{d.capital_pendiente != null && ` · debes ${eur(d.capital_pendiente)}`}</span></span><b class="num" style="font-weight:600">{viva && s ? eurSigno(s.importe) : ''}</b></button> })}</div> : <Vacio>Sin deudas apuntadas.</Vacio>}</Seccion>
  </div></>
}
