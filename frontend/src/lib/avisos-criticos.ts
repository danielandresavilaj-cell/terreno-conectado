/**
 * TSK-DOM-010 (FR-035) — Aviso en la app de un hallazgo crítico nuevo.
 *
 * Supervisión y administración de la empresa reciben un aviso cuando llega un
 * hallazgo `critical` que todavía no vieron. El administrador ve los de todas
 * las faenas; la supervisión, los de la faena en la que está trabajando
 * (`faenaId` de la sesión; sin faena, todos los de la empresa). No hay correo ni push: la app
 * consulta `GET /dashboard/findings?severidad=critical` (el mismo listado de
 * Gerencia, con RLS) al abrirse, cada 30 s mientras está visible y con red, y
 * al volver a la ventana.
 *
 * "Nuevo" = crítico, no resuelto y fuera de la lista de vistos de esta cuenta.
 * La primera vez que una cuenta consulta en un dispositivo, todo lo que ya
 * existe queda como visto: el aviso es para lo que llega desde ahora, no para
 * el historial. Lo visto se guarda en `db.meta` por empresa y cuenta, como los
 * hallazgos asignados (`hallazgos-asignados.ts`).
 */
import type { FindingDto } from '@terreno/shared'
import { getFindings, getToken } from './api'
import { db } from './db'
import type { Rol } from './types'

/** Roles que reciben el aviso: los que ven Gerencia dentro de una empresa. */
export const ROLES_AVISO_CRITICO: readonly Rol[] = ['supervisor', 'tenant_admin']

/** Cuántos críticos recientes se piden en cada consulta. */
export const LIMITE_CONSULTA = 50
/** Cuántos ids vistos se recuerdan por cuenta (los más recientes). */
export const MAX_VISTOS = 300

export interface AmbitoAviso {
  tenantId: string
  id: string
  /** Faena a vigilar; `null` = todas las de la empresa. */
  siteId?: string | null
}

/** Faena que vigila cada rol: el admin, todas; la supervisión, la suya. */
export function faenaDelAviso(u: { rol: Rol; faenaId: string }): string | null {
  return u.rol === 'supervisor' && u.faenaId ? u.faenaId : null
}

export type CriticoAviso = Pick<FindingDto, 'id' | 'severity' | 'status' | 'description' | 'faena_nombre' | 'autor' | 'captured_at'>

const clave = (a: AmbitoAviso) => `tc_criticos_vistos:${JSON.stringify([a.tenantId, a.id])}`

/** Ids ya vistos por la cuenta, o `null` si nunca consultó en este dispositivo. */
export async function leerVistosCriticos(a: AmbitoAviso): Promise<string[] | null> {
  const row = await db.meta.get(clave(a))
  if (typeof row?.value !== 'string') return null
  try {
    const ids = JSON.parse(row.value) as unknown
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}

async function guardarVistos(a: AmbitoAviso, ids: readonly string[]): Promise<void> {
  // Los más recientes al final: si se pasa del máximo, se olvidan los más antiguos.
  const unicos = [...new Set(ids)].slice(-MAX_VISTOS)
  await db.meta.put({ key: clave(a), value: JSON.stringify(unicos) })
}

/** Críticos no resueltos que la cuenta todavía no vio, del más reciente al más antiguo. */
export function criticosNuevos<T extends Pick<FindingDto, 'id' | 'severity' | 'status' | 'captured_at'>>(
  items: readonly T[],
  vistos: readonly string[],
): T[] {
  const ya = new Set(vistos)
  return items
    .filter((h) => h.severity === 'critical' && h.status !== 'resolved' && !ya.has(h.id))
    .sort((x, y) => y.captured_at.localeCompare(x.captured_at))
}

/**
 * Consulta los críticos recientes y devuelve los nuevos. Sin sesión o sin red
 * no hay aviso (devuelve `null`: no se sabe, se conserva lo que se mostraba).
 */
export async function revisarCriticos(
  a: AmbitoAviso,
  traer: () => Promise<{ items: FindingDto[] }> = () =>
    getFindings({ site_id: a.siteId ?? undefined, severidad: 'critical', limit: LIMITE_CONSULTA }),
): Promise<FindingDto[] | null> {
  if (!getToken()) return null
  let items: FindingDto[]
  try {
    items = (await traer()).items
  } catch {
    return null
  }
  const vistos = await leerVistosCriticos(a)
  if (vistos === null) {
    // Primera consulta en este dispositivo: lo que ya existe no es "nuevo".
    await guardarVistos(
      a,
      items.map((h) => h.id),
    )
    return []
  }
  return criticosNuevos(items, vistos)
}

/** Marca como vistos (al tocar "Ver en Gerencia" o "Entendido"). */
export async function marcarCriticosVistos(a: AmbitoAviso, ids: readonly string[]): Promise<void> {
  const previos = (await leerVistosCriticos(a)) ?? []
  await guardarVistos(a, [...previos, ...ids])
}

/** Título del aviso según cuántos hay. */
export function tituloAviso(n: number): string {
  return n === 1 ? 'Hallazgo crítico nuevo' : `${n} hallazgos críticos nuevos`
}
