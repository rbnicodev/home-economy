// Conexión con la hoja, ajustes, revisión de datos, historial, conflictos e importación.
import { useEffect, useState } from 'preact/hooks'
import { eur } from '../lib/dinero'
import { finDeMes, hoyISO, mesDe, nombreMes, sumaMes } from '../lib/fechas'
import * as A from '../dominio/acciones'
import { ErrorAcceso, enlaceHoja } from '../datos/hojas/api'
import { aplicaEstructura, planificaEstructura, type PlanEstructura } from '../datos/hojas/estructura'
import { ErrorEstructura } from '../datos/hojas/repositorio'
import { fechasRaras, importa, leeAntiguas, mesDePestana, proponSeries, valida, type MesAntiguo, type Propuesta } from '../datos/hojas/importarAntigua'
import { cierraSesion, eligeHoja, idDeEnlace, iniciaSesion, preparaSesion, token } from '../datos/hojas/sesion'
import { camposDistintos } from '../datos/filas'
import { ErrorSesion, type EntradaRegistro } from '../datos/repositorio'
import { describePatron } from '../dominio/series'
import { apiGoogle, conexionGuardada, credenciales, guardaConexion, guardaCredenciales, type Credenciales } from './conexion'
import { avisaPan, confirma, g, guarda, repinta, useDatos, ve } from './app'
import { Cabecera, Campo, Casilla, Icono, Seccion, Texto, Vacio } from './comp'

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function Bienvenida({ demo, conectar }: { demo: () => void; conectar: () => void }) {
  return <main class="app pila-g" style="padding-top:max(8vh,24px)"><img src="./icono.svg" width="72" height="72" alt="" style="border-radius:18px" />
    <div class="pila"><h1 style="font-size:2rem;line-height:1.15;letter-spacing:-.02em">Casa al día</h1><p style="font-size:1.1rem">El presupuesto de casa, claro en el móvil y guardado en una hoja de cálculo tuya.</p></div>
    <div class="pila"><button class="boton" onClick={conectar}>Conectar con Google</button><button class="boton dos" onClick={demo}>Probar con datos inventados</button></div>
    <p class="peq tenue">Los datos van directamente de este navegador a tu Google Drive. No hay servidor intermedio ni analítica.</p></main>
}

export function ConectarHojas({ abre, vuelve, reparar }: { abre: (id: string, nombre: string) => void; vuelve: () => void; reparar?: string }) {
  const [cred, setCred] = useState<Credenciales | null>(null), [editaCred, setEditaCred] = useState(false)
  const [sesion, setSesion] = useState(!!token()), [ocupado, setOcupado] = useState(''), [error, setError] = useState('')
  const [lista, setLista] = useState<{ id: string; nombre: string; modificada: string }[] | null>(null)
  const [nombre, setNombre] = useState('Casa al día'), [pegado, setPegado] = useState(''), [plan, setPlan] = useState<{ id: string; p: PlanEstructura } | null>(null)
  useEffect(() => { void credenciales().then((c) => { setCred(c); setEditaCred(!c.clientId) }); preparaSesion().catch((e) => setError(mensajeDe(e))) }, [])
  const hace = async (que: string, f: () => Promise<void>) => {
    setOcupado(que); setError('')
    try { await f() } catch (e) { if (e instanceof ErrorSesion) setSesion(false); setError(mensajeDe(e)) } finally { setOcupado('') }
  }
  useEffect(() => { if (sesion && !lista) void hace('Buscando tus hojas…', async () => setLista(await apiGoogle.listar())); if (sesion && reparar && !plan) void prepara(reparar) }, [sesion])

  const prepara = (id: string) => hace('Comprobando la hoja…', async () => {
    try { const p = await planificaEstructura(apiGoogle, id); if (p.peticiones.length) setPlan({ id, p }); else abre(id, p.titulo) }
    catch (e) { if (!(e instanceof ErrorAcceso)) throw e; setError('La app todavía no tiene permiso sobre esa hoja. Elígela en el selector de Drive para dárselo.'); await elige(id) }
  })
  const elige = async (id?: string) => { const h = await eligeHoja(cred!.clientId, cred!.apiKey, id); if (h) { setError(''); await prepara(h.id) } }
  const crea = () => hace('Creando la hoja…', async () => {
    const id = await apiGoogle.crear(nombre.trim() || 'Casa al día')
    await aplicaEstructura(apiGoogle, id, await planificaEstructura(apiGoogle, id))
    abre(id, nombre.trim() || 'Casa al día')
  })
  return <main class="app"><header class="cabecera"><button class="icono" aria-label="Volver" onClick={vuelve}><Icono n="atras" /></button><h1>Conectar con Google</h1></header><div class="pila-g">
    {error && <div class="aviso malo" role="alert">{error}</div>}{ocupado && <div class="aviso" role="status">{ocupado}</div>}
    {cred && editaCred && <form class="pila" onSubmit={(ev) => { ev.preventDefault(); if (!/\.apps\.googleusercontent\.com$/.test(cred.clientId.trim())) return setError('El identificador de cliente termina en .apps.googleusercontent.com'); const c = { clientId: cred.clientId.trim(), apiKey: cred.apiKey.trim() }; guardaCredenciales(c); setCred(c); setEditaCred(false); setError('') }}>
      <p>Para que solo tú controles el acceso, la app usa un proyecto de Google tuyo. Se prepara una vez, en unos diez minutos, siguiendo la guía del <a href="https://github.com/rbnicodev/home-economy#readme" target="_blank" rel="noreferrer">README</a>.</p>
      <p class="peq">Origen que debes autorizar: <code>{location.origin}</code></p>
      <Campo t="Identificador de cliente OAuth"><Texto v={cred.clientId} pon={(clientId) => setCred({ ...cred, clientId })} placeholder="123-abc.apps.googleusercontent.com" autocomplete="off" /></Campo>
      <Campo t="Clave de API (para elegir hojas que ya existan)"><Texto v={cred.apiKey} pon={(apiKey) => setCred({ ...cred, apiKey })} autocomplete="off" /></Campo><button class="boton">Continuar</button></form>}
    {cred && !editaCred && !sesion && <div class="pila"><p>Google te pedirá permiso para los archivos que uses con esta app. No podrá ver ni tocar el resto de tu Drive.</p>
      <button class="boton" disabled={!!ocupado} onClick={() => hace('Esperando a Google…', async () => { await iniciaSesion(cred.clientId); setSesion(true) })}>Iniciar sesión</button><button class="enlace" onClick={() => setEditaCred(true)}>Cambiar el proyecto de Google</button></div>}
    {cred && !editaCred && sesion && (plan ? <div class="pila"><h2>«{plan.p.titulo}» necesita algunos cambios</h2><p>Solo se añade lo que falta. No se borra ni se modifica nada de lo que ya hay.</p>
      <div class="tarjeta">{plan.p.pestanasNuevas.length > 0 && <p><b>Pestañas nuevas:</b> {plan.p.pestanasNuevas.join(', ')}.</p>}{plan.p.columnasNuevas.map((x) => <p><b>Columnas nuevas en {x.tabla}:</b> {x.columnas.join(', ')}.</p>)}{!plan.p.pestanasNuevas.length && !plan.p.columnasNuevas.length && <p>Algunos ajustes de la pestaña Config.</p>}</div>
      {plan.p.teniaDatos && <p class="tenue">Antes se guardará una copia de seguridad en tu Drive.</p>}
      <button class="boton" disabled={!!ocupado} onClick={() => hace('Preparando la hoja…', async () => { const { copia } = await aplicaEstructura(apiGoogle, plan.id, plan.p); if (copia) avisaPan(`Copia guardada en tu Drive: «${copia}»`, { texto: 'Vale', hacer: () => { g.pan = null; repinta() } }); abre(plan.id, plan.p.titulo) })}>Preparar la hoja</button><button class="boton dos" onClick={() => setPlan(null)}>Elegir otra</button></div>
      : <><form class="pila" onSubmit={(ev) => { ev.preventDefault(); void crea() }}><h2>Crear una hoja nueva</h2><p class="tenue">Recomendado. Se crea en tu Drive con todas las tablas preparadas.</p><Campo t="Nombre"><Texto v={nombre} pon={setNombre} /></Campo><button class="boton" disabled={!!ocupado}>Crear hoja</button></form>
        {!!lista?.length && <Seccion t="Usar una que ya conoce la app"><div class="lista">{lista.map((h) => <button key={h.id} class="item" onClick={() => prepara(h.id)}><span class="crece"><span>{h.nombre}</span><span class="peq tenue">Modificada el {new Date(h.modificada).toLocaleDateString('es-ES')}</span></span></button>)}</div></Seccion>}
        <Seccion t="Usar otra de tu Drive"><button class="boton dos" onClick={() => hace('', () => elige())}>Elegir en Google Drive</button><form class="fila" onSubmit={(ev) => { ev.preventDefault(); const id = idDeEnlace(pegado); if (id) void prepara(id); else setError('Ese enlace no parece de una hoja de cálculo de Google.') }}><span class="campo crece"><input aria-label="Enlace de la hoja" placeholder="…o pega su enlace" value={pegado} onInput={(ev) => setPegado(ev.currentTarget.value)} /></span><button class="boton dos">Usar</button></form></Seccion></>)}
  </div></main>
}

export async function reconecta() {
  try { await iniciaSesion((await credenciales()).clientId); await g.almacen!.sincroniza() } catch (e) { avisaPan(mensajeDe(e)) }
}

/** Aviso de sincronización sobre cualquier pantalla. */
export function EstadoSinc() {
  const { a } = useDatos()
  const n = a.cola.length, pend = n ? ` ${n === 1 ? 'Hay 1 cambio' : `Hay ${n} cambios`} sin guardar en la hoja.` : ''
  const cuando = a.ultima ? ` Datos de las ${new Date(a.ultima).toLocaleString('es-ES', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}.` : ''
  if (a.situacion === 'sin-sesion') return <div class="aviso peq" style="margin-bottom:12px"><span class="crece">Hay que renovar la sesión con Google.{pend || cuando}</span><button class="boton" onClick={reconecta}>Conectar</button></div>
  if (a.situacion === 'sin-conexion') return <div class="aviso peq" style="margin-bottom:12px"><span class="crece">Sin conexión.{cuando}{pend}</span><button class="enlace" onClick={() => a.sincroniza()}>Reintentar</button></div>
  if (a.situacion === 'error') return <div class="aviso malo peq" role="alert" style="margin-bottom:12px"><span class="crece">{a.mensaje}{pend}</span>{a.error instanceof ErrorEstructura ? <button class="boton" onClick={() => { const c = conexionGuardada(); if (c?.tipo === 'hojas') dispatchEvent(new CustomEvent('reparar', { detail: c.hojaId })) }}>Reparar</button> : <button class="enlace" onClick={() => a.sincroniza()}>Reintentar</button>}</div>
  return null
}

export function Conflicto() {
  const { a } = useDatos()
  const c = a.conflicto
  if (!c) return null
  const txt = (v: unknown) => (v === '' || v == null ? '—' : v === true ? 'sí' : v === false ? 'no' : typeof v === 'number' ? String(v).replace('.', ',') : String(v))
  return <main class="app"><header class="cabecera"><h1>Este dato ha cambiado en la hoja</h1></header><div class="pila-g"><p>Mientras editabas «{c.cambio.etiqueta}», alguien tocó lo mismo. No se ha sobrescrito nada.</p>
    {c.filas.map(({ fila, actual }) => { const difs = actual ? camposDistintos(fila.tabla, actual, fila.despues) : []; return <div class="tarjeta" key={fila.id}><b>{String((actual ?? fila.despues).concepto ?? (actual ?? fila.despues).nombre ?? fila.tabla)}</b>{actual ? <table><tr><th>Dato</th><th>En la hoja</th><th>Lo tuyo</th></tr>{difs.map((k) => <tr><td>{k.nombre.replace(/_/g, ' ')}</td><td>{txt(actual[k.nombre])}</td><td>{txt(fila.antes && fila.antes[k.nombre] === fila.despues[k.nombre] ? actual[k.nombre] : fila.despues[k.nombre])}</td></tr>)}</table> : <p>La fila ya no está en la hoja.</p>}</div> })}
    <div class="pila"><button class="boton" onClick={() => a.resuelve('mio')}>Aplicar lo mío encima</button><button class="boton dos" onClick={() => a.resuelve('suyo')}>Quedarme con lo de la hoja</button><p class="peq tenue">«Aplicar lo mío» cambia solo los datos que tú tocaste. La otra opción descarta por completo tu cambio.</p></div></div></main>
}

export function Mas({ cambia }: { cambia: () => void }) {
  const { a, mes } = useDatos()
  const demo = conexionGuardada()?.tipo !== 'hojas'
  const L = ({ h, t, s }: { h: string; t: string; s?: string }) => <a class="item" href={h}><span class="crece"><span style="font-weight:550">{t}</span>{s && <span class="peq tenue">{s}</span>}</span><Icono n="adelante" /></a>
  return <><Cabecera titulo="Más" /><div class="pila-g">
    <div class="lista"><L h="#/diario" t="Resumen del día" s="Para leer, copiar o compartir" /><L h="#/informes" t="Comparar meses" s="Ingresos, gastos, categorías y CSV" /><L h="#/prorrateo" t="Gasto fijo mensual" /></div>
    <div class="lista"><L h="#/cuadre" t="Cuadrar con el banco" /><L h="#/cierre" t={`Cierre de ${nombreMes(mes)}`} /></div>
    <Seccion t="Datos"><div class="lista">
      <button class="item" onClick={() => a.sincroniza()}><span class="crece"><span style="font-weight:550">{a.situacion === 'sincronizando' ? 'Sincronizando…' : 'Sincronizar ahora'}</span><span class="peq tenue">{a.ultima ? `Última vez: ${new Date(a.ultima).toLocaleString('es-ES')}` : 'Todavía no'}{a.cola.length ? ` · ${a.cola.length} sin guardar` : ''}</span></span></button>
      {a.repo.enlace && <a class="item" href={a.repo.enlace} target="_blank" rel="noreferrer"><span class="crece"><span style="font-weight:550">Abrir la hoja «{a.repo.nombre}»</span><span class="peq tenue">La pestaña LEEME explica cómo escribir en ella</span></span></a>}
      <L h="#/revision" t="Revisar datos" s={a.avisos.length ? `${a.avisos.length} por revisar` : 'Todo se entiende bien'} /><L h="#/historial" t="Historial de cambios" />{!demo && <L h="#/importar" t="Importar de una hoja «Pres.AAMM»" />}</div></Seccion>
    <button class={'boton ' + (demo ? '' : 'dos')} onClick={async () => {
      if (!demo && !(await confirma('¿Desconectar este dispositivo?', 'Desconectar', a.cola.length ? `Se perderían ${a.cola.length} cambios que aún no están en la hoja.` : 'Se borra la copia local. La hoja no se toca.', true))) return
      if (!demo) { await a.olvida(); cierraSesion() }
      guardaConexion(null); cambia()
    }}>{demo ? 'Salir de la demostración y conectar mi hoja' : 'Desconectar este dispositivo'}</button></div></>
}

export function Revision() {
  const { a } = useDatos()
  return <><Cabecera titulo="Revisar datos" /><div class="pila">{a.avisos.length ? <><p>Estas celdas de la hoja no se entienden o apuntan a algo que no existe. Los movimientos sin fecha, importe o cuenta válidos <b>no entran en los cálculos</b> hasta que se corrijan.</p><div class="lista">{a.avisos.map((x) => <div class="item"><span class="crece"><span style="font-weight:550">{x.tabla}, {x.donde}</span><span class="peq tenue">{x.mensaje}</span></span></div>)}</div>{a.repo.enlace && <a class="boton" href={a.repo.enlace} target="_blank" rel="noreferrer">Abrir la hoja</a>}</> : <Vacio>Todo lo que hay en la hoja se entiende bien.</Vacio>}</div></>
}

export function Historial() {
  const { a } = useDatos()
  const [xs, setXs] = useState<EntradaRegistro[] | null>(null), [error, setError] = useState('')
  useEffect(() => { a.repo.registro(200).then(setXs, (e) => setError(mensajeDe(e))) }, [])
  return <><Cabecera titulo="Historial de cambios" />{error ? <div class="aviso malo">{error}</div> : !xs ? <Vacio>Cargando…</Vacio> : !xs.length ? <Vacio>Aún no hay cambios.</Vacio> : <div class="lista">{xs.map((x) => <div class="item"><span class="crece"><span style="font-weight:550">{x.accion}</span><span class="peq tenue">{x.entidad} · {x.campo.replace(/_/g, ' ')}{x.valor_anterior || x.valor_nuevo ? `: ${x.valor_anterior ? x.valor_anterior + ' → ' : ''}${x.valor_nuevo || '(vacío)'}` : ''}</span><span class="peq tenue">{new Date(x.fecha).toLocaleString('es-ES')} · {x.quien}</span></span></div>)}</div>}</>
}

export function Importar() {
  const { e, hoy } = useDatos()
  const [origen, setOrigen] = useState<{ id: string; titulos: string[] } | null>(null), [desde, setDesde] = useState(''), [datos, setDatos] = useState<{ ms: MesAntiguo[]; ps: (Propuesta & { ok: boolean })[] } | null>(null)
  const [error, setError] = useState(''), [ocupado, setOcupado] = useState(false)
  const hace = async (f: () => Promise<void>) => { setOcupado(true); setError(''); try { await f() } catch (x) { setError(mensajeDe(x)) } finally { setOcupado(false) } }
  const hayDatos = Object.values(e.Cuentas).some((c) => !c.borrado)
  const elige = () => hace(async () => {
    const c = await credenciales(), h = await eligeHoja(c.clientId, c.apiKey)
    if (!h) return
    const titulos = (await planificaEstructura(apiGoogle, h.id)).mesesAntiguos
    if (!titulos.length) throw new Error('Esa hoja no tiene pestañas «Pres.AAMM».')
    const actual = titulos.find((t) => mesDePestana(t) >= mesDe(hoyISO()))
    setOrigen({ id: h.id, titulos }); setDesde(actual ?? titulos.at(-1)!)
  })
  const lee = () => hace(async () => { const ms = await leeAntiguas(apiGoogle, origen!.id, origen!.titulos.filter((t) => mesDePestana(t) >= mesDePestana(desde))); setDatos({ ms, ps: proponSeries(ms).map((p) => ({ ...p, ok: true })) }) })
  const pon = (i: number, d: Partial<Propuesta & { ok: boolean }>) => setDatos({ ...datos!, ps: datos!.ps.map((p, k) => (k === i ? { ...p, ...d } : p)) })
  const res = datos && (() => { const f = importa(e, datos.ms, datos.ps.filter((p) => p.ok)), extra = A.mantenimiento(A.conCambios(e, f), hoy); return { f, v: valida(e, [...f, ...extra], datos.ms, hoy) } })()
  const difs = res?.v.filter((x) => Math.abs(x.hoja - x.app) > 0.05) ?? [], raras = datos ? fechasRaras(datos.ms) : []
  return <><Cabecera titulo="Importar" /><div class="pila-g">{error && <div class="aviso malo" role="alert">{error}</div>}
    <p>Lee una sola vez una hoja con una pestaña por mes («Pres.2701»…) y copia sus datos aquí. La hoja original no se modifica.</p>
    {conexionGuardada()?.tipo !== 'hojas' ? <Vacio>Disponible al conectar con Google.</Vacio> : hayDatos ? <Vacio>Solo se puede importar en una hoja vacía, para no mezclar ni duplicar datos. Crea una hoja nueva desde «Desconectar este dispositivo».</Vacio>
      : !origen ? <button class="boton" disabled={ocupado} onClick={elige}>Elegir la hoja antigua</button>
      : !datos ? <div class="pila"><p><a href={enlaceHoja(origen.id)} target="_blank" rel="noreferrer">Hoja elegida</a>, con {origen.titulos.length} meses.</p><Campo t="Importar desde" ayuda="Los saldos de partida se toman de ese mes. Lo habitual es el mes en curso."><select value={desde} onChange={(ev) => setDesde(ev.currentTarget.value)}>{origen.titulos.map((t) => <option value={t}>{nombreMes(mesDePestana(t))}</option>)}</select></Campo><button class="boton" disabled={ocupado} onClick={lee}>Leer los datos</button></div>
      : <><Seccion t="Fijos encontrados"><p class="peq tenue">Desmarca los que no sean recurrentes: se importan igual, como movimientos sueltos.</p><div class="lista">{datos.ps.map((p, i) => <div style="padding:4px 14px 10px" key={p.clave}><Casilla v={p.ok} pon={(ok) => pon(i, { ok })}><b style="font-weight:600">{p.serie.concepto}</b> <span class="num">{eur(p.serie.importe)}</span><span class="peq tenue" style="display:block">{describePatron(p.serie, [])} · día {p.serie.dia_mes} · visto en {p.meses.length} meses{p.serie.desfase_mes_presupuesto ? ' · cuenta para el mes siguiente' : ''}</span></Casilla>
          {p.ok && p.serie.patron === 'mensual' && p.finPropuesto && <Fin p={p} pon={(serie) => pon(i, { serie })} />}</div>)}</div></Seccion>
        <Seccion t="Comprobación"><div class="tarjeta pila"><p>{difs.length ? <b class="ojo">{difs.length} de {res!.v.length} cifras no coinciden con la hoja.</b> : <b class="bueno">✓ Coinciden las {res!.v.length} cifras comparadas: totales, liquidez, saldos y categorías de cada mes.</b>}</p>{difs.length > 0 && <table class="peq"><tr><th>Dato</th><th class="der">Hoja</th><th class="der">App</th></tr>{difs.slice(0, 40).map((x) => <tr><td>{x.dato}<div class="tenue">{nombreMes(x.mes)}</div></td><td class="der num">{eur(x.hoja)}</td><td class="der num">{eur(x.app)}</td></tr>)}</table>}{raras.length > 0 && <details><summary>{raras.length} fechas fuera de su mes</summary>{raras.map((x) => <p class="peq">{x}</p>)}</details>}</div></Seccion>
        <button class="boton" onClick={async () => { if (difs.length && !(await confirma('Hay cifras que no coinciden', 'Importar igualmente'))) return; if (await guarda('Importación de la hoja antigua', res!.f, { mudo: true })) { avisaPan('Datos importados.'); ve('/resumen', true) } }}>Importar {res!.f.length} registros</button></>}</div></>
}

function Fin({ p, pon }: { p: Propuesta; pon: (s: Propuesta['serie']) => void }) {
  return <label class="campo"><span class="ojo">Deja de aparecer después de {nombreMes(p.finPropuesto)}. ¿Caduca?</span><select value={p.serie.fecha_fin ? 'si' : 'no'} onChange={(ev) => pon({ ...p.serie, fecha_fin: ev.currentTarget.value === 'si' ? finDeMes(p.finPropuesto) : '' })}><option value="si">Sí, su último mes es {nombreMes(p.finPropuesto)}</option><option value="no">No, sigue desde {nombreMes(sumaMes(p.finPropuesto, 1))}</option></select></label>
}
