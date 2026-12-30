export const r2 = (n: number) => (Math.round((n + Math.sign(n) * 1e-9) * 100) / 100) || 0
export const suma = (ns: number[]) => ns.reduce((a, n) => a + Math.round(n * 100), 0) / 100

const formato = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions)
export const num = (n: number) => formato.format(r2(n))
export const eur = (n: number) => `${num(n)} €`
export const eurSigno = (n: number) => (n > 0 ? '+' : '') + eur(n)

/** Entiende «1.202,75 €», «-90», «42.10» y «1,5». Devuelve null si no es un importe. */
export function leeImporte(texto: string): number | null {
  let t = texto.replace(/[€\s\u00a0\u202f]|EUR/gi, '').replace(/[−–]/g, '-')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null
  return r2(Number(t))
}
