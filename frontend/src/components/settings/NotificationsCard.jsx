import { useState, useEffect, useRef } from 'react'
import { Bell, Search, X, TrendingUp } from 'lucide-react'
import toast from 'react-hot-toast'
import Button from '../common/Button'
import Select from '../common/Select'
import { usePushNotifications } from '../../hooks/usePushNotifications'
import { useInstallPrompt } from '../../hooks/useInstallPrompt'
import {
  getNotificationSettings, updateNotificationSettings, addPriceWatch, removePriceWatch, sendTestNotification,
} from '../../services/notificationService'
import { getMarketPrices } from '../../services/marketPriceService'
import { formatCurrency } from '../../utils/formatCurrency'

const cardStyle = { background: 'rgba(255,255,255,0.08)', backdropFilter: 'blur(20px)', border: '1px solid rgba(255,255,255,0.13)' }

const HOUR_OPTIONS = Array.from({ length: 18 }, (_, i) => {
  const h = i + 4 // de 4:00 a. m. a 9:00 p. m.
  const h12 = h % 12 === 0 ? 12 : h % 12
  return { value: String(h), label: `${h12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}` }
})
const PCT_OPTIONS = [3, 5, 10, 15, 20].map((p) => ({ value: String(p), label: `${p} %` }))

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)}
        className="mt-1 w-4 h-4 accent-emerald-500 flex-shrink-0" />
      <span>
        <span className="block text-sm font-semibold text-white/85">{label}</span>
        {hint && <span className="block text-xs text-white/45 mt-0.5">{hint}</span>}
      </span>
    </label>
  )
}

// Notificaciones al celular: resumen diario, pagos y eventos próximos, y cambios de precio de los productos que se vigilan
export default function NotificationsCard() {
  const { supported, permission, subscribed, checking, busy, enable, disable } = usePushNotifications()
  const { installed, isIOS } = useInstallPrompt()
  const [settings, setSettings] = useState(null)
  const [testing, setTesting] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const searchSeq = useRef(0)

  useEffect(() => {
    getNotificationSettings()
      .then((res) => setSettings(res.data.data))
      .catch(() => {})
  }, [])

  // Búsqueda de productos con un pequeño retraso para no consultar en cada letra
  useEffect(() => {
    const text = query.trim()
    if (text.length < 2) { setResults([]); return undefined }
    const seq = ++searchSeq.current
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await getMarketPrices({ search: text, limit: 8 })
        if (seq === searchSeq.current) setResults(res.data.prices || [])
      } catch {
        if (seq === searchSeq.current) setResults([])
      } finally {
        if (seq === searchSeq.current) setSearching(false)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  const save = async (patch) => {
    const previous = settings
    setSettings((s) => ({ ...s, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, { ...s[k], ...v }])) }))
    try {
      await updateNotificationSettings(patch)
    } catch (err) {
      setSettings(previous)
      toast.error(err.response?.data?.message || 'No se pudo guardar el cambio')
    }
  }

  const handleToggleDevice = async () => {
    try {
      if (subscribed) {
        await disable()
        toast.success('Notificaciones desactivadas en este dispositivo')
      } else {
        await enable()
        toast.success('Notificaciones activadas')
      }
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'No se pudo cambiar')
    }
  }

  const handleTest = async () => {
    setTesting(true)
    try {
      await sendTestNotification()
      toast.success('Listo: te debe llegar una notificación en unos segundos')
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo enviar la prueba')
    } finally {
      setTesting(false)
    }
  }

  const handleWatch = async (price) => {
    try {
      const res = await addPriceWatch(price._id)
      setSettings((s) => ({ ...s, watches: res.data.data.watches }))
      setQuery('')
      setResults([])
      toast.success(`Vigilando ${price.product}`)
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo agregar')
    }
  }

  const handleUnwatch = async (priceId) => {
    try {
      const res = await removePriceWatch(priceId)
      setSettings((s) => ({ ...s, watches: res.data.data.watches }))
    } catch (err) {
      toast.error(err.response?.data?.message || 'No se pudo quitar')
    }
  }

  const watched = new Set((settings?.watches || []).map((w) => String(w.price)))
  const needsInstall = isIOS && !installed

  return (
    <div className="rounded-3xl p-6" style={cardStyle}>
      <h3 className="text-[15px] font-bold text-white/90 mb-3 flex items-center gap-2"><Bell size={16} /> Notificaciones</h3>

      {!supported || needsInstall ? (
        <p className="text-sm text-white/60">
          {needsInstall
            ? <>En iPhone las notificaciones solo funcionan con la app instalada: abre esta página en <strong className="text-white/85">Safari</strong>, toca Compartir y elige <strong className="text-white/85">Agregar a pantalla de inicio</strong>. Luego ábrela desde el ícono y activa las notificaciones aquí.</>
            : 'Este navegador no permite notificaciones. Prueba con Chrome en Android o instala la app en tu celular.'}
        </p>
      ) : (
        <div className="space-y-5">
          <div className="space-y-3">
            <p className="text-sm text-white/60">
              Recibe avisos en este celular aunque tengas la app cerrada: resumen del día, pagos por vencer y cambios de precio.
            </p>
            {permission === 'denied' && (
              <p className="text-xs text-amber-300">Las notificaciones están bloqueadas para este sitio. Actívalas en los ajustes del navegador y vuelve a intentar.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={handleToggleDevice} loading={busy || checking} variant={subscribed ? 'secondary' : 'primary'}>
                {subscribed ? 'Desactivar en este dispositivo' : 'Activar notificaciones'}
              </Button>
              {subscribed && (
                <Button type="button" variant="ghost" onClick={handleTest} loading={testing}>Enviar una prueba</Button>
              )}
            </div>
          </div>

          {subscribed && settings && (
            <>
              <div className="pt-4 space-y-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <Toggle checked={settings.dailySummary.enabled} onChange={(v) => save({ dailySummary: { enabled: v } })}
                  label="Resumen diario" hint="Cómo van tus cultivos y tus cuentas del mes, y cuánto tienes por pagar." />
                <Toggle checked={settings.upcoming.enabled} onChange={(v) => save({ upcoming: { enabled: v } })}
                  label="Pagos y eventos próximos" hint="Compras por pagar que vencen y actividades del calendario (hoy, mañana y pasado mañana)." />
                {(settings.dailySummary.enabled || settings.upcoming.enabled) && (
                  <Select label="Hora del aviso diario" value={String(settings.dailySummary.hour)}
                    onChange={(e) => save({ dailySummary: { hour: Number(e.target.value) } })} options={HOUR_OPTIONS} className="max-w-[200px]" />
                )}
              </div>

              <div className="pt-4 space-y-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <Toggle checked={settings.priceAlerts.enabled} onChange={(v) => save({ priceAlerts: { enabled: v } })}
                  label="Alertas de precio" hint="Te avisamos cuando un producto que vigilas sube o baja. Precios de Centroabastos Bucaramanga." />

                {settings.priceAlerts.enabled && (
                  <>
                    <Select label="Avisar cuando cambie al menos" value={String(settings.priceAlerts.thresholdPct)}
                      onChange={(e) => save({ priceAlerts: { thresholdPct: Number(e.target.value) } })} options={PCT_OPTIONS} className="max-w-[200px]" />

                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-white/55 mb-2">Productos que vigilas</p>
                      {settings.watches.length === 0 ? (
                        <p className="text-xs text-white/40">Aún no vigilas ninguno. Búscalo aquí abajo (por ejemplo, aguacate).</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {settings.watches.map((w) => (
                            <span key={w.price} className="inline-flex items-center gap-1.5 rounded-full pl-3 pr-1.5 py-1 text-xs text-white/85"
                              style={{ background: 'rgba(74,222,128,0.14)', border: '1px solid rgba(74,222,128,0.30)' }}>
                              <TrendingUp size={12} className="text-emerald-300" />
                              {w.product}{w.presentation ? ` · ${w.presentation}` : ''}
                              <button type="button" onClick={() => handleUnwatch(w.price)} aria-label={`Dejar de vigilar ${w.product}`}
                                className="p-0.5 rounded-full hover:bg-white/15"><X size={12} /></button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
                        <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar un producto para vigilar…"
                          className="w-full rounded-[14px] pl-9 pr-3 py-2.5 text-sm outline-none"
                          style={{ background: 'rgba(255,255,255,0.88)', color: '#1c1917', border: '1px solid rgba(200,200,200,0.55)' }} />
                      </div>
                      {searching && <p className="text-xs text-white/40 mt-2">Buscando…</p>}
                      {results.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {results.map((p) => (
                            <li key={p._id} className="flex items-center gap-2 rounded-xl px-3 py-2"
                              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)' }}>
                              <span className="flex-1 min-w-0 text-sm text-white/85 truncate">
                                {p.product} <span className="text-white/40">· {p.presentation} · {formatCurrency(p.currentPrice)}</span>
                              </span>
                              {watched.has(String(p._id))
                                ? <span className="text-xs text-emerald-300">Vigilando</span>
                                : <Button type="button" size="sm" variant="secondary" onClick={() => handleWatch(p)}>Vigilar</Button>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}