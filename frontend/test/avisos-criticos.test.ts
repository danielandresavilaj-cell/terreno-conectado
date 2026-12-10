import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FindingDto } from '@terreno/shared'
import { db } from '../src/lib/db'
import {
  criticosNuevos,
  faenaDelAviso,
  leerVistosCriticos,
  marcarCriticosVistos,
  MAX_VISTOS,
  revisarCriticos,
  ROLES_AVISO_CRITICO,
  tituloAviso,
} from '../src/lib/avisos-criticos'
import { getFindings, getToken } from '../src/lib/api'
import { TENANT_A, uuid } from './fixtures'

vi.mock('../src/lib/api', () => ({ getFindings: vi.fn(), getToken: vi.fn() }))

const admin = { tenantId: TENANT_A, id: uuid(60) }
const supervisor = { tenantId: TENANT_A, id: uuid(61) }

function hallazgo(n: number, extra: Partial<FindingDto> = {}): FindingDto {
  return {
    id: uuid(70 + n),
    severity: 'critical',
    status: 'open',
    description: `Crítico ${n}`,
    faena_id: null,
    faena_nombre: 'Faena El Roble',
    autor_id: null,
    autor: 'Ana Pérez',
    captured_at: `2026-12-10T10:0${n}:00.000Z`,
    synced_at: null,
    foto_id: null,
    fotos_ids: [],
    foto_mime: null,
    foto_bytes: null,
    foto_ancho: null,
    foto_alto: null,
    assignee_id: null,
    responsable: null,
    due_date: null,
    resolution_note: null,
    progress_note: null,
    reported_at: null,
    ...extra,
  }
}

const respuesta = (items: FindingDto[]) => ({ items, total: items.length })

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.resetAllMocks()
  vi.mocked(getToken).mockReturnValue('token-de-prueba')
})

describe('aviso de hallazgo crítico nuevo (TSK-DOM-010, FR-035)', () => {
  it('lo reciben supervisión y administración de la empresa, no terreno ni plataforma', () => {
    expect([...ROLES_AVISO_CRITICO].sort()).toEqual(['supervisor', 'tenant_admin'])
  })

  it('el admin vigila todas las faenas; la supervisión, la suya', async () => {
    expect(faenaDelAviso({ rol: 'tenant_admin', faenaId: uuid(80) })).toBeNull()
    expect(faenaDelAviso({ rol: 'supervisor', faenaId: uuid(80) })).toBe(uuid(80))
    expect(faenaDelAviso({ rol: 'supervisor', faenaId: '' })).toBeNull()
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([]))
    await revisarCriticos({ ...supervisor, siteId: uuid(80) })
    expect(getFindings).toHaveBeenCalledWith(expect.objectContaining({ site_id: uuid(80) }))
  })

  it('pide sólo los críticos al listado de Gerencia', async () => {
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([]))
    await revisarCriticos(admin)
    expect(getFindings).toHaveBeenCalledWith(expect.objectContaining({ severidad: 'critical' }))
  })

  it('la primera consulta en el dispositivo no avisa del historial', async () => {
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([hallazgo(1), hallazgo(2)]))
    expect(await revisarCriticos(admin)).toEqual([])
    expect(await leerVistosCriticos(admin)).toEqual([hallazgo(1).id, hallazgo(2).id])
  })

  it('avisa de lo que llega después, del más reciente al más antiguo', async () => {
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([hallazgo(1)]))
    await revisarCriticos(admin)
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([hallazgo(3), hallazgo(2), hallazgo(1)]))
    const nuevos = await revisarCriticos(admin)
    expect(nuevos?.map((h) => h.description)).toEqual(['Crítico 3', 'Crítico 2'])
  })

  it('lo marcado como visto no vuelve a avisar', async () => {
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([]))
    await revisarCriticos(admin)
    await marcarCriticosVistos(admin, [hallazgo(4).id])
    vi.mocked(getFindings).mockResolvedValueOnce(respuesta([hallazgo(4)]))
    expect(await revisarCriticos(admin)).toEqual([])
  })

  it('cada cuenta lleva sus propios vistos', async () => {
    vi.mocked(getFindings).mockResolvedValue(respuesta([]))
    await revisarCriticos(admin)
    await revisarCriticos(supervisor)
    await marcarCriticosVistos(admin, [hallazgo(5).id])
    vi.mocked(getFindings).mockResolvedValue(respuesta([hallazgo(5)]))
    expect(await revisarCriticos(admin)).toEqual([])
    expect((await revisarCriticos(supervisor))?.map((h) => h.id)).toEqual([hallazgo(5).id])
  })

  it('sin sesión o sin red no hay respuesta (se conserva lo que se mostraba)', async () => {
    vi.mocked(getToken).mockReturnValueOnce(null)
    expect(await revisarCriticos(admin)).toBeNull()
    vi.mocked(getFindings).mockRejectedValueOnce(new Error('offline'))
    expect(await revisarCriticos(admin)).toBeNull()
    // Un fallo no cuenta como primera consulta.
    expect(await leerVistosCriticos(admin)).toBeNull()
  })

  it('no avisa de resueltos ni de otras severidades', () => {
    const lista = [hallazgo(1, { status: 'resolved' }), hallazgo(2, { severity: 'high' }), hallazgo(3)]
    expect(criticosNuevos(lista, []).map((h) => h.id)).toEqual([hallazgo(3).id])
  })

  it('recuerda como máximo los vistos más recientes', async () => {
    const ids = Array.from({ length: MAX_VISTOS + 20 }, (_, i) => `id-${i}`)
    await marcarCriticosVistos(admin, ids)
    const vistos = await leerVistosCriticos(admin)
    expect(vistos).toHaveLength(MAX_VISTOS)
    expect(vistos?.at(-1)).toBe(`id-${MAX_VISTOS + 19}`)
    expect(vistos).not.toContain('id-0')
  })

  it('título en singular y plural', () => {
    expect(tituloAviso(1)).toBe('Hallazgo crítico nuevo')
    expect(tituloAviso(3)).toBe('3 hallazgos críticos nuevos')
  })
})
