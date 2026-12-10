/* Aviso de hallazgo crítico nuevo — TSK-DOM-010 (FR-035).
 *
 * Tarjeta fija para supervisión y administración: aparece cuando llega un
 * hallazgo crítico que la cuenta no ha visto. "Ver en Gerencia" lleva al panel;
 * "Entendido" lo descarta. Mientras hay aviso, el título de la pestaña lleva la
 * cuenta, para quien tiene la app abierta en otra pestaña del computador.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FindingDto } from '@terreno/shared'
import { Boton } from './ui'
import { useEstado } from '../lib/store'
import { haceLegible } from '../lib/cola-vista'
import { faenaDelAviso, marcarCriticosVistos, revisarCriticos, ROLES_AVISO_CRITICO, tituloAviso } from '../lib/avisos-criticos'

const CADA_MS = 30_000

export function AvisoCritico() {
  const { usuario, online, ir } = useEstado()
  const reducir = useReducedMotion()
  const [nuevos, setNuevos] = useState<FindingDto[]>([])
  const habilitado = !!usuario && ROLES_AVISO_CRITICO.includes(usuario.rol)
  const ambito = habilitado ? { tenantId: usuario.tenantId, id: usuario.id, siteId: faenaDelAviso(usuario) } : null
  const ambitoId = ambito ? `${ambito.tenantId}:${ambito.id}:${ambito.siteId ?? '*'}` : null
  const tituloBase = useRef(typeof document !== 'undefined' ? document.title : '')

  const revisar = useCallback(async () => {
    if (!ambito || !navigator.onLine) return
    const r = await revisarCriticos(ambito)
    if (r !== null) setNuevos(r)
  }, [ambitoId])

  useEffect(() => {
    setNuevos([])
    if (!ambitoId) return
    void revisar()
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void revisar()
    }, CADA_MS)
    const alVolver = () => {
      if (document.visibilityState === 'visible') void revisar()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [ambitoId, revisar])

  /* Al volver la señal se consulta de inmediato. */
  useEffect(() => {
    if (online) void revisar()
  }, [online, revisar])

  /* "(2) Terreno Conectado" mientras hay avisos sin ver. */
  useEffect(() => {
    const base = tituloBase.current
    document.title = nuevos.length > 0 ? `(${nuevos.length}) ${base}` : base
    return () => {
      document.title = base
    }
  }, [nuevos.length])

  const descartar = async (irAGerencia: boolean) => {
    if (!ambito) return
    const ids = nuevos.map((h) => h.id)
    setNuevos([])
    await marcarCriticosVistos(ambito, ids)
    if (irAGerencia) ir('dashboard')
  }

  const ultimo = nuevos[0]

  return (
    <AnimatePresence>
      {ultimo && (
        <motion.section
          key="aviso-critico"
          initial={reducir ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ type: 'spring', duration: 0.45, bounce: 0.12 }}
          className="fixed z-50 top-[calc(env(safe-area-inset-top)+4.25rem)] inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[380px] panel p-4 shadow-2xl border-sev-critica/60 bg-s1"
          role="alert"
          aria-labelledby="aviso-critico-titulo"
          data-testid="aviso-critico"
        >
          <div className="flex items-start gap-3">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-sev-critica" aria-hidden />
            <div className="min-w-0 flex-1">
              <p id="aviso-critico-titulo" className="text-[15px] font-semibold text-sev-critica">
                {tituloAviso(nuevos.length)}
              </p>
              <p className="mt-1 text-[14px] leading-snug line-clamp-3">{ultimo.description}</p>
              <p className="mt-1.5 text-[12px] text-ink-2">
                {[ultimo.faena_nombre, ultimo.autor, haceLegible(ultimo.captured_at, new Date())]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Boton tamano="sm" variante="primaria" onClick={() => void descartar(true)}>
                  Ver en Gerencia
                </Boton>
                <Boton tamano="sm" variante="fantasma" onClick={() => void descartar(false)}>
                  Entendido
                </Boton>
              </div>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
