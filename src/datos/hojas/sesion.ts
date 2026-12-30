// Inicio de sesión con Google y selector de archivos. El permiso es solo `drive.file`: la app
// únicamente alcanza las hojas que crea o que el usuario elige en el selector.
import { ErrorRed } from '../repositorio'

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const google: any
declare const gapi: any

const PERMISO = 'https://www.googleapis.com/auth/drive.file'
const CLAVE = 'cad.token'

function script(src: string): Promise<void> {
  const previo = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)
  if (previo?.dataset.listo) return Promise.resolve()
  previo?.remove()
  return new Promise((ok, mal) => {
    const s = document.createElement('script')
    s.src = src; s.async = true
    s.onload = () => { s.dataset.listo = '1'; ok() }
    s.onerror = () => { s.remove(); mal(new ErrorRed('No se ha podido cargar el acceso de Google. ¿Hay conexión?')) }
    document.head.append(s)
  })
}

export function token(): string | null {
  try { const t = JSON.parse(localStorage.getItem(CLAVE) ?? 'null'); return t && t.caduca > Date.now() + 30_000 ? t.valor : null } catch { return null }
}
export const olvidaToken = () => localStorage.removeItem(CLAVE)

/** Carga la librería por adelantado: así la ventana de Google se abre dentro del toque del usuario. */
export const preparaSesion = () => script('https://accounts.google.com/gsi/client')

export async function iniciaSesion(clientId: string): Promise<void> {
  await preparaSesion()
  const r = await new Promise<any>((ok, mal) => {
    google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: PERMISO, callback: ok,
      error_callback: (e: any) => mal(new Error(e?.type === 'popup_closed' ? 'Has cerrado la ventana de Google.' : e?.type === 'popup_failed_to_open' ? 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes para esta página.' : 'No se ha podido iniciar sesión.')),
    }).requestAccessToken({ prompt: '' })
  })
  if (r.error) throw new Error(r.error === 'access_denied' ? 'Has rechazado el permiso.' : `Google ha respondido: ${r.error}`)
  if (!google.accounts.oauth2.hasGrantedAllScopes(r, PERMISO)) throw new Error('Hace falta marcar el permiso para los archivos que uses con la app.')
  localStorage.setItem(CLAVE, JSON.stringify({ valor: r.access_token, caduca: Date.now() + Number(r.expires_in) * 1000 }))
}

export function cierraSesion() {
  const t = token()
  if (t && typeof google !== 'undefined') google.accounts.oauth2.revoke(t, () => {})
  olvidaToken()
}

/** Abre el selector de Google Drive. Elegir un archivo ahí es lo que da permiso a la app sobre él. */
export async function eligeHoja(clientId: string, apiKey: string, idSugerido?: string): Promise<{ id: string; nombre: string } | null> {
  await script('https://apis.google.com/js/api.js')
  await new Promise<void>((ok, mal) => gapi.load('picker', { callback: ok, onerror: () => mal(new ErrorRed('No se ha podido abrir el selector.')) }))
  return new Promise((ok) => {
    const P = google.picker
    const vista = new P.DocsView(P.ViewId.SPREADSHEETS).setMode(P.DocsViewMode.LIST)
    if (idSugerido) vista.setFileIds(idSugerido)
    const b = new P.PickerBuilder().addView(vista).setOAuthToken(token()).setAppId(clientId.split('-')[0]).setLocale('es').setTitle('Elige la hoja de cálculo')
      .setCallback((d: any) => {
        if (d.action === P.Action.PICKED) ok({ id: d.docs[0].id, nombre: d.docs[0].name })
        else if (d.action === P.Action.CANCEL) ok(null)
      })
    if (apiKey) b.setDeveloperKey(apiKey)
    b.build().setVisible(true)
  })
}

export const idDeEnlace = (t: string) => /\/d\/([\w-]{20,})/.exec(t)?.[1] ?? (/^[\w-]{20,}$/.test(t.trim()) ? t.trim() : null)
