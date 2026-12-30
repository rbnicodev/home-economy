// Punto único donde se decide qué almacén se usa. Para cambiar a SQL: añadir aquí el nuevo tipo.
import { Almacen } from '../datos/almacen'
import { DiscoNavegador } from '../datos/disco'
import { RepositorioMemoria } from '../datos/memoria'
import type { Repositorio } from '../datos/repositorio'
import { ApiGoogle } from '../datos/hojas/api'
import { RepositorioHojas } from '../datos/hojas/repositorio'
import { olvidaToken, token } from '../datos/hojas/sesion'
import { hoyISO } from '../lib/fechas'
import { estadoDemo } from './demo'

export type Conexion = { tipo: 'demo' } | { tipo: 'hojas'; hojaId: string; hojaNombre: string }
export interface Credenciales { clientId: string; apiKey: string }

const K = 'cad.conexion', KC = 'cad.credenciales'
const lee = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }

export const conexionGuardada = () => lee<Conexion>(K)
export const guardaConexion = (c: Conexion | null) => (c ? localStorage.setItem(K, JSON.stringify(c)) : localStorage.removeItem(K))

/** Del despliegue (config.json) o, si no, las que se escriban en la app. No son secretos. */
export async function credenciales(): Promise<Credenciales> {
  const propias = lee<Credenciales>(KC)
  if (propias?.clientId) return propias
  try {
    const r = await (await fetch('./config.json')).json()
    return { clientId: r.googleClientId ?? '', apiKey: r.googleApiKey ?? '' }
  } catch { return { clientId: '', apiKey: '' } }
}
export const guardaCredenciales = (c: Credenciales) => localStorage.setItem(KC, JSON.stringify(c))

export const apiGoogle = new ApiGoogle(token, olvidaToken)

export function creaAlmacen(c: Conexion): Almacen {
  const repo: Repositorio = c.tipo === 'demo' ? new RepositorioMemoria(estadoDemo(hoyISO())) : new RepositorioHojas(apiGoogle, c.hojaId, c.hojaNombre)
  // La demostración vive solo en memoria: al recargar vuelve a empezar.
  const disco = c.tipo === 'demo' ? { lee: async () => undefined, guarda: async () => {}, borra: async () => {} } : new DiscoNavegador()
  return new Almacen(repo, disco, c.tipo === 'demo' ? 'demo' : c.hojaId, hoyISO)
}
