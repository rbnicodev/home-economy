export const plano = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
export const slug = (s: string) => plano(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'
export const uuid = () => crypto.randomUUID()
