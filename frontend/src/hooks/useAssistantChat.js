import { useState, useEffect, useCallback, useRef } from 'react'
import { getAssistantConversation, startNewAssistantConversation, sendAssistantMessage } from '../services/assistant'
import { resizeImageToBase64 } from '../utils/imageResize'
import toast from 'react-hot-toast'

const OFFLINE_MESSAGE = 'No se pudo enviar el mensaje. Revisa tu conexión e inténtalo de nuevo.'

export const useAssistantChat = () => {
  const [conversation, setConversation] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  // Si Scooby no pudo responder: { message, detail } (detail es el motivo técnico, solo llega al administrador)
  const [error, setError] = useState(null)
  const initialized = useRef(false)
  // Último mensaje enviado (con su foto), para poder reintentarlo sin volver a escribirlo
  const lastAttempt = useRef(null)

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true
    ;(async () => {
      try {
        const res = await getAssistantConversation()
        setConversation(res.data.data)
      } catch (err) {
        toast.error('No se pudo cargar la conversación')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const send = useCallback(
    async (message, imageFile = null) => {
      if (!conversation) return
      lastAttempt.current = { message, imageFile }
      setError(null)
      setSending(true)

      const optimisticText = imageFile ? `📷 ${message || '[Foto enviada]'}` : message
      setConversation((prev) => ({
        ...prev,
        messages: [...prev.messages, { role: 'user', content: optimisticText }],
      }))

      try {
        let imageBase64 = null
        let imageMimeType = null
        if (imageFile) {
          const resized = await resizeImageToBase64(imageFile)
          imageBase64 = resized.base64
          imageMimeType = resized.mimeType
        }

        const res = await sendAssistantMessage(conversation._id, message, imageBase64, imageMimeType)
        setConversation(res.data.data)
        lastAttempt.current = null
      } catch (err) {
        // El servidor no guardó nada: se quita el mensaje que se mostró al enviar y se ofrece reintentar
        setConversation((prev) => ({ ...prev, messages: prev.messages.slice(0, -1) }))
        const data = err.response?.data
        setError({ message: data?.message || OFFLINE_MESSAGE, detail: data?.detail || null })
      } finally {
        setSending(false)
      }
    },
    [conversation]
  )

  const retry = useCallback(() => {
    const last = lastAttempt.current
    if (last) send(last.message, last.imageFile)
  }, [send])

  const dismissError = useCallback(() => {
    setError(null)
    lastAttempt.current = null
  }, [])

  const newChat = useCallback(async () => {
    setLoading(true)
    setError(null)
    lastAttempt.current = null
    try {
      const res = await startNewAssistantConversation()
      setConversation(res.data.data)
    } catch (err) {
      toast.error('No se pudo iniciar una nueva conversación')
    } finally {
      setLoading(false)
    }
  }, [])

  return { conversation, loading, sending, error, send, retry, dismissError, newChat }
}