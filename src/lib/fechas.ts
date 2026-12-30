// Fechas como texto ISO «aaaa-mm-dd» y meses como «aaaa-mm»: se ordenan y comparan como texto
// y no sufren problemas de zona horaria.

const p2 = (n: number) => String(n).padStart(2, '0')

export const iso = (a: number, m: number, d: number) => `${a}-${p2(m)}-${p2(d)}`

export function hoyISO(d = new Date()): string {
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

export const mesDe = (fecha: string) => fecha.slice(0, 7)
export const diaDe = (fecha: string) => Number(fecha.slice(8, 10))

export function indiceMes(mes: string): number {
  return Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1
}
export const mesDeIndice = (i: number) => `${Math.floor(i / 12)}-${p2((i % 12) + 1)}`
export const sumaMes = (mes: string, n: number) => mesDeIndice(indiceMes(mes) + n)

export function diasDelMes(mes: string): number {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate()
}
export const finDeMes = (mes: string) => `${mes}-${p2(diasDelMes(mes))}`
export const fechaEnMes = (mes: string, dia: number) =>
  `${mes}-${p2(Math.min(Math.max(1, dia || 1), diasDelMes(mes)))}`

export function sumaDias(fecha: string, n: number): string {
  const d = new Date(fecha + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5)
}

export function fechaValida(a: number, m: number, d: number): boolean {
  return a > 1990 && a < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= diasDelMes(`${a}-${p2(m)}`)
}

// Google Sheets guarda las fechas como días desde el 30/12/1899.
export const aSerial = (fecha: string) => diasEntre('1899-12-30', fecha)
export const deSerial = (n: number) => sumaDias('1899-12-30', Math.floor(n))

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const nombreMes = (mes: string, conAno = true) =>
  MESES[Number(mes.slice(5, 7)) - 1] + (conAno ? ` de ${mes.slice(0, 4)}` : '')
export const mesCorto = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1].slice(0, 3)
export const fechaLarga = (f: string, conAno = true) => `${diaDe(f)} de ${nombreMes(mesDe(f), conAno)}`
export const fechaCorta = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`
