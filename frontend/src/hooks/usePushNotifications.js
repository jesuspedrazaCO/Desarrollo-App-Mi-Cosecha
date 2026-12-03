import { useState, useEffect, useCallback } from 'react'
import { getPushPublicKey, subscribePush, unsubscribePush } from '../services/notificationService'

const isSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

// La llave pública llega en base64 y el navegador la pide como bytes
const urlBase64ToUint8Array = (base64) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// Activar o desactivar las notificaciones en ESTE dispositivo
export const usePushNotifications = () => {
  const supported = isSupported()
  const [permission, setPermission] = useState(supported ? Notification.permission : 'unsupported')
  const [subscribed, setSubscribed] = useState(false)
  const [checking, setChecking] = useState(supported)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!supported) return undefined
    let cancelled = false
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (cancelled) return
        setSubscribed(!!sub)
        // Se vuelve a registrar en el servidor por si la sesión es de otra persona o la base de datos cambió
        if (sub && Notification.permission === 'granted') subscribePush(sub.toJSON()).catch(() => {})
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setChecking(false) })
    return () => { cancelled = true }
  }, [supported])

  const enable = useCallback(async () => {
    setBusy(true)
    try {
      const result = await Notification.requestPermission()
      setPermission(result)
      if (result !== 'granted') {
        throw new Error('No diste permiso. Puedes activarlo en los ajustes del navegador para este sitio.')
      }
      const { data } = await getPushPublicKey()
      if (!data.publicKey) throw new Error('El servidor aún no tiene las notificaciones configuradas.')

      const reg = await navigator.serviceWorker.ready
      const existing = await reg.pushManager.getSubscription()
      const sub = existing || await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(data.publicKey),
      })
      await subscribePush(sub.toJSON())
      setSubscribed(true)
    } finally {
      setBusy(false)
    }
  }, [])

  const disable = useCallback(async () => {
    setBusy(true)
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await unsubscribePush(sub.endpoint).catch(() => {})
        await sub.unsubscribe()
      }
      setSubscribed(false)
    } finally {
      setBusy(false)
    }
  }, [])

  return { supported, permission, subscribed, checking, busy, enable, disable }
}