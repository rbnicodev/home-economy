import type { Persistencia } from './almacen'

/** Almacén clave-valor en IndexedDB para la última lectura y los cambios sin enviar. */
export class DiscoNavegador implements Persistencia {
  private db: Promise<IDBDatabase> | null = null
  private abre() {
    return (this.db ??= new Promise((ok, mal) => {
      const r = indexedDB.open('casa-al-dia', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('kv')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => mal(r.error)
    }))
  }
  private async pide<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.abre()
    return new Promise((ok, mal) => {
      const r = f(db.transaction('kv', modo).objectStore('kv'))
      r.onsuccess = () => ok(r.result as T)
      r.onerror = () => mal(r.error)
    })
  }
  lee<T>(k: string) { return this.pide<T | undefined>('readonly', (s) => s.get(k)).catch(() => undefined) }
  async guarda(k: string, v: unknown) { await this.pide('readwrite', (s) => s.put(v, k)) }
  async borra(k: string) { await this.pide('readwrite', (s) => s.delete(k)) }
}
