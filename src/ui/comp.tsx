import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { eur, eurSigno, leeImporte, num } from '../lib/dinero'
import { diaDe, mesCorto, mesDe, nombreMes, sumaMes } from '../lib/fechas'
import { alternaEstado, esReserva } from '../dominio/acciones'
import type { ResumenCategoria } from '../dominio/calculos'
import type { Estado, Movimiento } from '../dominio/tipos'
import { eligeMes, g, guarda, useDatos, useGlobal, ve, vuelve } from './app'

const TRAZOS: Record<string, string> = {
  atras: 'M15 5l-7 7 7 7', adelante: 'M9 5l7 7-7 7', mas: 'M12 5v14M5 12h14', menu: 'M4 7h16M4 12h16M4 17h16',
  casa: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM10 20v-6h4v6', lista: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  repite: 'M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4', tarta: 'M12 3a9 9 0 1 0 9 9h-9zM16 3.9A9 9 0 0 1 20.1 8H16z',
  banco: 'M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18', nube: 'M7 18a4 4 0 0 1-.6-7.95A6 6 0 0 1 18 11a3.5 3.5 0 0 1-.5 7z', lapiz: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
}
export const Icono = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={TRAZOS[n]} /></svg>

export const Eur = ({ v, signo, neutro }: { v: number; signo?: boolean; neutro?: boolean }) =>
  <span class={'num' + (neutro ? '' : v < 0 ? ' malo' : signo && v > 0 ? ' bueno' : '')}>{signo ? eurSigno(v) : eur(v)}</span>

export function Cabecera({ titulo, children }: { titulo: string; children?: ComponentChildren }) {
  return <header class="cabecera"><button class="icono" aria-label="Volver" onClick={vuelve}><Icono n="atras" /></button><h1>{titulo}</h1>{children}</header>
}

export function CabeceraMes() {
  const { mes, a } = useDatos()
  const pend = a.cola.length
  const txt: Record<string, string> = { sincronizando: 'Guardando…', 'al-dia': 'Al día', 'sin-conexion': 'Sin conexión', 'sin-sesion': 'Sesión caducada', error: 'Error al guardar', inicio: '' }
  return <header class="cabecera">
    <button class="icono" aria-label="Mes anterior" onClick={() => eligeMes(sumaMes(mes, -1))}><Icono n="atras" /></button>
    <label class="mes"><span style="display:grid;min-height:44px;place-items:center">{nombreMes(mes)}</span>
      <input type="month" aria-label="Elegir mes" value={mes} onClick={(ev) => { try { ev.currentTarget.showPicker() } catch { /* el navegador ya lo abre */ } }} onChange={(ev) => ev.currentTarget.value && eligeMes(ev.currentTarget.value)} /></label>
    <button class="icono" aria-label="Mes siguiente" onClick={() => eligeMes(sumaMes(mes, 1))}><Icono n="adelante" /></button>
    <a class="icono" href="#/mas" aria-label={`Más opciones. ${txt[a.situacion]}${pend ? `, ${pend} sin guardar` : ''}`} style="position:relative"><Icono n="menu" />
      {(a.situacion !== 'al-dia' || pend > 0) && <i style={`position:absolute;top:8px;right:7px;width:11px;height:11px;border-radius:50%;border:2px solid var(--fondo);background:${a.situacion === 'sincronizando' ? 'var(--tenue)' : 'var(--ojo)'}`} />}</a>
  </header>
}

export function Nav() {
  const actual = (location.hash.slice(2) || 'resumen').split(/[/?]/)[0]
  const xs = [['resumen', 'Resumen', 'casa'], ['movimientos', 'Movimientos', 'lista'], ['fijos', 'Fijos', 'repite'], ['presupuestos', 'Presupuestos', 'tarta'], ['cuentas', 'Cuentas', 'banco']]
  return <>
    <a class="mas" href="#/mov/nuevo" aria-label="Añadir movimiento"><Icono n="mas" /></a>
    <nav class="nav" aria-label="Secciones"><div>{xs.map(([k, t, i]) => <a key={k} href={'#/' + k} aria-current={k === actual ? 'page' : undefined}><Icono n={i} />{t}</a>)}</div></nav>
  </>
}

export const Campo = ({ t, children, ayuda }: { t: string; children: ComponentChildren; ayuda?: string }) =>
  <label class="campo"><span>{t}</span>{children}{ayuda && <small class="tenue">{ayuda}</small>}</label>

interface PropsTexto { v: string; pon: (v: string) => void; list?: string; autocomplete?: string; placeholder?: string; enterKeyHint?: 'done'; maxLength?: number }
export const Texto = ({ v, pon, ...r }: PropsTexto) =>
  <input type="text" {...(r as object)} value={v} onInput={(ev) => pon(ev.currentTarget.value)} />

const aTexto = (v: number | null) => (v == null ? '' : num(v).replace(/\./g, '').replace(/,00$/, ''))

/** Importe con coma decimal y teclado numérico. Con `signo`, un botón ± (el teclado del móvil no lo trae). */
export function CampoImporte({ v, pon, signo, grande, ...r }: { v: number | null; pon: (v: number | null) => void; signo?: boolean; grande?: boolean; id?: string; autoFocus?: boolean; 'aria-label'?: string; placeholder?: string }) {
  const [t, setT] = useState(aTexto(v))
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { if (leeImporte(t) !== v) setT(aTexto(v)) }, [v])
  useEffect(() => { if (r.autoFocus) ref.current?.focus() }, [])
  const cambia = (x: string) => { setT(x); const n = leeImporte(x); pon(n == null ? null : signo ? n : Math.abs(n)) }
  const input = <input {...r} ref={ref} type="text" inputMode="decimal" autocomplete="off" value={t} style={grande ? `width:${Math.max(4, t.length + 1)}ch` : undefined}
    onFocus={(ev) => ev.currentTarget.select()} onInput={(ev) => cambia(ev.currentTarget.value)} />
  return signo ? <div class="con-signo"><button type="button" aria-label="Cambiar signo" onClick={() => cambia(t.startsWith('-') ? t.slice(1) : '-' + t)}>±</button>{input}</div> : input
}

export function Segmento<T extends string>({ v, pon, xs, t }: { v: T; pon: (v: T) => void; xs: [T, string][]; t: string }) {
  return <div class="segmento" role="group" aria-label={t}>{xs.map(([k, n]) => <button key={k} type="button" aria-pressed={k === v} onClick={() => pon(k)}>{n}</button>)}</div>
}
export function Fichas({ v, pon, xs, t, carril }: { v: string; pon: (v: string) => void; xs: [string, string][]; t: string; carril?: boolean }) {
  return <div class={'fichas' + (carril ? ' carril' : '')} role="group" aria-label={t}>{xs.map(([k, n]) => <button key={k} type="button" class="ficha" aria-pressed={k === v} onClick={() => pon(k)}>{n}</button>)}</div>
}
export const Casilla = ({ v, pon, children }: { v: boolean; pon: (v: boolean) => void; children: ComponentChildren }) =>
  <label class="casilla"><input type="checkbox" checked={v} onChange={(ev) => pon(ev.currentTarget.checked)} /><span>{children}</span></label>
export const SelCuenta = ({ v, pon, vacio }: { v: string; pon: (v: string) => void; vacio?: string }) => {
  const { c } = useDatos()
  return <select value={v} onChange={(ev) => pon(ev.currentTarget.value)}>{(vacio !== undefined || !v) && <option value="">{vacio ?? 'Elige…'}</option>}{c.cuentas.filter((x) => x.activa || x.id === v).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
}

export const marca = (e: Estado, m: Movimiento) => {
  const nuevo = m.estado === 'pagado' ? 'pendiente' : 'pagado'
  return guarda(`${m.concepto}: ${nuevo === 'pagado' ? (m.importe > 0 ? 'cobrado' : 'pagado') : 'pendiente'}`, alternaEstado(e, m))
}

export function Mov({ m, cuenta = true, dia = true }: { m: Movimiento; cuenta?: boolean; dia?: boolean }) {
  const { e, hoy, mes } = useDatos()
  const pagado = m.estado === 'pagado', tarde = !pagado && m.fecha < hoy && !esReserva(m)
  const cat = e.Categorias[m.categoria_id]?.nombre ?? e.Sobres[m.sobre_id]?.nombre
  const donde = m.tipo === 'traspaso' ? `${e.Cuentas[m.cuenta_id].nombre} → ${e.Cuentas[m.cuenta_destino_id].nombre}` : [cuenta && e.Cuentas[m.cuenta_id].nombre, cat].filter(Boolean).join(' · ')
  const abre = () => {
    if (esReserva(m)) return ve('/sobre/' + m.sobre_id)
    ve('/mov/' + encodeURIComponent(m.id))
  }
  return <div class="mov">
    <button class="item" onClick={abre}>
      {dia && <span class="dia"><b class="num">{diaDe(m.fecha)}</b><small>{mesCorto(mesDe(m.fecha))}</small></span>}
      <span class="crece"><span style="font-weight:550">{m.concepto || '(sin concepto)'}</span>
        <span class="peq tenue">{donde} {m.tipo === 'ajuste' && <b class="etq">Ajuste</b>} {esReserva(m) && <b class="etq">Reservado</b>} {tarde && <b class="etq ojo">Fecha pasada</b>} {m.es_estimado && !pagado && <b class="etq">Estimado</b>} {mesDe(m.fecha) !== m.mes_presupuesto && <b class="etq">Cuenta en {nombreMes(m.mes_presupuesto, mes.slice(0, 4) !== m.mes_presupuesto.slice(0, 4))}</b>}</span></span>
      <span style="font-weight:600">{m.tipo === 'traspaso' ? <span class="num tenue">⇄ {eur(Math.abs(m.importe))}</span> : <Eur v={m.importe} signo neutro={m.importe < 0} />}</span>
    </button>
    {esReserva(m) ? <span class="estado" /> : <button class={'estado' + (pagado ? ' si' : '')} aria-label={`${m.concepto}: ${pagado ? 'hecho; marcar como pendiente' : 'pendiente; marcar como ' + (m.importe > 0 ? 'cobrado' : 'pagado')}`} onClick={() => marca(e, m)}><i>{pagado ? '✓' : ''}</i></button>}
  </div>
}

export function Barra({ k }: { k: ResumenCategoria }) {
  if (k.presupuesto == null) return null
  const t = Math.max(k.presupuesto, k.gastado) || 1, p = (x: number) => Math.min(100, Math.max(0, (x / t) * 100))
  const enMes = k.ritmoMes > 0 && k.ritmoMes < 1
  return <div class={'barra ' + k.aviso} role="img" aria-label={`Gastado ${eur(k.gastado)} de ${eur(k.presupuesto)}${enMes ? `; ha pasado el ${Math.round(k.ritmoMes * 100)} % del mes` : ''}`}>
    {k.previsto > 0 && <span class="prev" style={`width:${p(k.gastado + k.previsto)}%`} />}
    {k.gastado > 0 && <span style={`width:${p(k.gastado)}%`} />}
    {enMes && <i style={`left:${p(k.presupuesto * k.ritmoMes)}%`} title="Hoy" />}
  </div>
}

export function Categoria({ k }: { k: ResumenCategoria }) {
  return <button class="item" style="display:block;padding-block:12px" onClick={() => ve('/categoria/' + encodeURIComponent(k.categoria.id))}>
    <span class="fila entre"><b style="font-weight:600">{k.categoria.icono} {k.categoria.nombre}</b>
      {k.queda == null ? <span class="tenue"><span class="num">{eur(k.gastado)}</span> gastados</span> : k.queda < 0 ? <b class="malo">Te pasas <span class="num">{eur(-k.queda)}</span></b> : <b>Quedan <span class="num">{eur(k.queda)}</span></b>}</span>
    <Barra k={k} />
    {k.presupuesto != null && <span class="fila entre peq tenue"><span>Gastado <span class="num">{eur(k.gastado)}</span> de <span class="num">{eur(k.presupuesto)}</span></span>{k.aviso === 'ritmo' && <b class="ojo">Por encima del ritmo</b>}{k.liquidado && <span>Terminado</span>}</span>}
  </button>
}

export const Seccion = ({ t, accion, children }: { t: string; accion?: ComponentChildren; children: ComponentChildren }) =>
  <section class="pila" style="gap:8px"><div class="fila entre" style="min-height:32px"><h2>{t}</h2>{accion}</div>{children}</section>

export const Vacio = ({ children }: { children: ComponentChildren }) => <div class="tarjeta tenue">{children}</div>

export function Dialogos() {
  useGlobal()
  const ref = useRef<HTMLDialogElement>(null)
  const d = g.dialogo
  useEffect(() => { if (d && !ref.current?.open) ref.current?.showModal(); if (!d) ref.current?.close() }, [d])
  return <>
    <dialog ref={ref} onCancel={(ev) => { ev.preventDefault(); d?.responde('') }}>
      {d && <div class="pila"><h2>{d.titulo}</h2>{d.texto && <p class="tenue" style="white-space:pre-line">{d.texto}</p>}{d.opciones.map((o) => <button key={o.valor} class={'boton ancho ' + (o.clase ?? '')} onClick={() => d.responde(o.valor)}>{o.texto}</button>)}</div>}
    </dialog>
    <div aria-live="polite">{g.pan && !g.almacen?.conflicto && <div class="pan"><span>{g.pan.texto}</span>{g.pan.accion && <button onClick={g.pan.accion.hacer}>{g.pan.accion.texto}</button>}</div>}</div>
  </>
}


