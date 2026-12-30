import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import './estilo.css'
import { g, repinta, ruta, useGlobal, ve } from './app'
import { Dialogos, Nav } from './comp'
import { conexionGuardada, creaAlmacen, guardaConexion, type Conexion } from './conexion'
import { Cierre, Cuadre, DetalleCategoria, DetalleCuenta, DetalleDeuda, DetalleSobre, Diario, Informes, Prorrateo, Traspaso } from './detalles'
import { EditorCategoria, EditorCuenta, EditorDeuda, EditorMov, EditorSerie, EditorSobre } from './editores'
import { Cuentas, Fijos, Movimientos, Presupuestos, Resumen } from './principales'
import { Bienvenida, ConectarHojas, Conflicto, EstadoSinc, Historial, Importar, Mas, Revision } from './sistema'
import { hoyISO, mesDe } from '../lib/fechas'

const PRINCIPALES = ['resumen', 'movimientos', 'fijos', 'presupuestos', 'cuentas']

function Pantalla({ salir }: { salir: () => void }) {
  const { partes: [p, id = ''], q } = ruta()
  switch (p) {
    case 'movimientos': return <Movimientos q={q} />
    case 'fijos': return <Fijos />
    case 'presupuestos': return <Presupuestos />
    case 'cuentas': return <Cuentas />
    case 'mov': return <EditorMov id={id} q={q} />
    case 'fijo': return <EditorSerie id={id} q={q} />
    case 'categoria': return <DetalleCategoria id={id} />
    case 'categoria-editar': return <EditorCategoria id={id} />
    case 'sobre': return <DetalleSobre id={id} />
    case 'sobre-editar': return <EditorSobre id={id} />
    case 'cuenta': return <DetalleCuenta id={id} />
    case 'cuenta-editar': return <EditorCuenta id={id} />
    case 'deuda': return <DetalleDeuda id={id} />
    case 'deuda-editar': return <EditorDeuda id={id} />
    case 'traspaso': return <Traspaso q={q} />
    case 'cuadre': return <Cuadre />
    case 'cierre': return <Cierre />
    case 'prorrateo': return <Prorrateo />
    case 'diario': return <Diario />
    case 'informes': return <Informes />
    case 'mas': return <Mas cambia={salir} />
    case 'revision': return <Revision />
    case 'historial': return <Historial />
    case 'importar': return <Importar />
    default: return <Resumen />
  }
}

function App() {
  useGlobal()
  const [fase, setFase] = useState<'cargando' | 'bienvenida' | 'conectar' | 'app'>('cargando')
  const [reparar, setReparar] = useState<string | undefined>()

  const abre = async (c: Conexion) => {
    guardaConexion(c)
    const a = creaAlmacen(c)
    a.suscribe(repinta)
    await a.abre()
    g.almacen = a; g.mes = mesDe(hoyISO())
    setReparar(undefined); setFase('app')
    void a.sincroniza()
  }
  useEffect(() => {
    const c = conexionGuardada()
    if (c) void abre(c); else setFase('bienvenida')
    // Lo que se edite fuera (Muse, la propia hoja) aparece al volver a la app.
    let ultima = Date.now(), dia = hoyISO()
    const relee = () => {
      if (document.visibilityState !== 'visible' || !g.almacen) return
      if (dia !== hoyISO()) { dia = hoyISO(); repinta() }
      if (Date.now() - ultima > 15_000) { ultima = Date.now(); void g.almacen.sincroniza() }
    }
    const red = () => void g.almacen?.sincroniza()
    const rep = (ev: Event) => { setReparar((ev as CustomEvent<string>).detail); setFase('conectar') }
    document.addEventListener('visibilitychange', relee); addEventListener('online', red); addEventListener('reparar', rep)
    return () => { document.removeEventListener('visibilitychange', relee); removeEventListener('online', red); removeEventListener('reparar', rep) }
  }, [])
  const { partes } = ruta(), p = partes[0] ?? 'resumen', principal = PRINCIPALES.includes(p) || !p
  useEffect(() => scrollTo(0, 0), [location.hash])

  if (fase === 'cargando') return null
  const salir = () => { g.almacen = null; location.hash = ''; setFase('bienvenida') }
  return <>
    {fase === 'bienvenida' && <Bienvenida demo={() => abre({ tipo: 'demo' })} conectar={() => setFase('conectar')} />}
    {fase === 'conectar' && <ConectarHojas reparar={reparar} vuelve={() => setFase(g.almacen ? 'app' : 'bienvenida')} abre={(hojaId, hojaNombre) => { ve('/resumen', true); void abre({ tipo: 'hojas', hojaId, hojaNombre }) }} />}
    {fase === 'app' && g.almacen && (g.almacen.conflicto ? <Conflicto /> : <>
      <main class={'app' + (principal ? '' : ' sin-nav')}><EstadoSinc /><Pantalla key={location.hash} salir={salir} /></main>
      {principal && <Nav />}
    </>)}
    <Dialogos />
  </>
}

render(<App />, document.getElementById('app')!)
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}))
