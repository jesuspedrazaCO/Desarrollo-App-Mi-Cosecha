import { GoogleGenAI } from '@google/genai'

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })

// Modelo principal y modelo de respaldo. En Gemini los límites de uso se cuentan por modelo, así que si
// el principal agota su cupo gratuito o está saturado, el de respaldo todavía puede responder.
// Se pueden cambiar desde las variables de entorno de Render (GEMINI_MODEL y GEMINI_FALLBACK_MODEL).
const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest'
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest'

const MAX_ATTEMPTS_PER_MODEL = 2
const RETRY_DELAY_MS = 1500
const MAX_HISTORY_MESSAGES = 20

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ── Errores ──────────────────────────────────────────────────────────────────
// Antes cualquier fallo se mostraba como "servicio muy solicitado", aunque fuera otra cosa (cupo gratuito
// agotado, llave inválida, respuesta vacía...). Ahora se distingue cada caso y se le dice la verdad a la persona.

const FAILURE_MESSAGES = {
  quota: {
    code: 'AI_QUOTA',
    text: 'Scooby ya gastó las consultas gratuitas de IA por ahora 🙏 Se renuevan cada día: intenta más tarde o mañana.',
  },
  overloaded: {
    code: 'AI_OVERLOADED',
    text: 'Justo ahora el servicio de IA está muy solicitado 🙏 Dame un par de minutos y vuelve a intentar.',
  },
  other: {
    code: 'AI_ERROR',
    text: 'Scooby tuvo un problema para responder. Ya quedó registrado para revisarlo; intenta de nuevo en un momento.',
  },
}

// Error ya "traducido": trae un mensaje para la persona y, aparte, el detalle técnico (solo lo ve el administrador).
export class AssistantAIError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'AssistantAIError'
    this.code = code // AI_QUOTA | AI_OVERLOADED | AI_ERROR
    this.detail = detail
  }
}

class EmptyReplyError extends Error {}

// El SDK entrega el error con "status" (código HTTP) y, muchas veces, el mensaje como un JSON de Google
const describeError = (err) => {
  let status = Number(err?.status ?? err?.code) || null
  let apiStatus = ''
  let message = String(err?.message || err || '')
  try {
    const parsed = JSON.parse(message)
    if (parsed?.error) {
      status = Number(parsed.error.code) || status
      apiStatus = String(parsed.error.status || '')
      message = String(parsed.error.message || message)
    }
  } catch {
    /* el mensaje no era JSON: se usa tal cual */
  }
  return { status, apiStatus, message }
}

const classifyError = ({ status, apiStatus, message }, isEmpty) => {
  if (isEmpty) return 'empty'
  const text = `${apiStatus} ${message}`.toLowerCase()
  if (status === 429 || /resource_exhausted|quota|rate limit|too many requests/.test(text)) return 'quota'
  if ([500, 502, 503, 504].includes(status) || /unavailable|overloaded|high demand|deadline/.test(text)) return 'overloaded'
  if (!status && /fetch failed|econnreset|etimedout|enotfound|network|socket/.test(text)) return 'network'
  if (status === 401 || status === 403 || /api key|permission_denied|unauthenticated/.test(text)) return 'auth'
  if (status === 404 || /not found|not supported/.test(text)) return 'model'
  if (status === 400) return 'bad_request'
  return 'unknown'
}

// Reintentar el mismo modelo solo tiene sentido si el fallo es pasajero
const RETRY_SAME_MODEL = new Set(['overloaded', 'network'])
// Pasar al modelo de respaldo sirve cuando el problema es del modelo (cupo, saturación, no existe, respuesta vacía),
// no cuando es de la llave o de la petición (fallaría igual).
const TRY_FALLBACK = new Set(['quota', 'overloaded', 'network', 'empty', 'model'])

// Detalle técnico corto, sin llaves ni datos sensibles
const briefOf = (model, { status, apiStatus, message }) => {
  const head = [status, apiStatus].filter(Boolean).join(' ')
  return `${model}: ${[head, message].filter(Boolean).join(' · ')}`
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[llave oculta]')
    .replace(/\s+/g, ' ')
    .slice(0, 240)
}

const buildFailure = (failures) => {
  const kinds = failures.map((f) => f.kind)
  const bucket = kinds.includes('quota')
    ? 'quota'
    : kinds.some((k) => k === 'overloaded' || k === 'network')
      ? 'overloaded'
      : 'other'
  const { code, text } = FAILURE_MESSAGES[bucket]
  return new AssistantAIError(code, text, failures.map((f) => f.brief).join(' | '))
}

// ── Historial ────────────────────────────────────────────────────────────────
// Respuestas de error que versiones anteriores guardaron en la conversación como si fueran de Scooby.
const LEGACY_FAILURE_PREFIX = 'Uy, justo ahora el servicio de IA está muy solicitado'

// Quita esas respuestas junto con la pregunta que quedó sin contestar, para que no se vean ni se le reenvíen a la IA.
export const dropFailedTurns = (messages = []) => {
  const kept = []
  for (const m of messages) {
    if (m.role === 'assistant' && String(m.content || '').startsWith(LEGACY_FAILURE_PREFIX)) {
      if (kept.length && kept[kept.length - 1].role === 'user') kept.pop()
      continue
    }
    kept.push(m)
  }
  return kept
}

// Los últimos mensajes, sin respuestas fallidas y empezando siempre por un mensaje de la persona
export const prepareHistory = (messages = []) => {
  const recent = dropFailedTurns(messages).slice(-MAX_HISTORY_MESSAGES)
  while (recent.length && recent[0].role !== 'user') recent.shift()
  return recent
}

const toGeminiHistory = (history) =>
  history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }))

// ── Prompt ───────────────────────────────────────────────────────────────────
const buildWeatherSection = (weather) => {
  if (!weather) {
    return 'No hay ubicación de finca configurada, así que no tienes datos de clima. Si el agricultor pregunta sobre el clima, sugiérele configurar la ubicación de su finca para poder darle ese dato.'
  }
  const lines = weather.dias.map(
    (d) => `- ${d.fecha}: ${d.condicion}, ${d.probabilidadLluvia}% de probabilidad de lluvia, entre ${d.temperaturaMin}°C y ${d.temperaturaMax}°C`
  )
  return `Pronóstico del clima en la finca (próximos días):\n${lines.join('\n')}`
}

const buildApplicationsSection = (applicationsContext) => {
  if (!applicationsContext || applicationsContext.length === 0) {
    return 'El agricultor aún no ha registrado insumos ni aplicaciones (abonos, fumigaciones) en la app. Si pregunta qué le ha aplicado a un cultivo, dile que todavía no hay registros y sugiérele anotarlos en la pestaña "Insumos" de cada cultivo.'
  }
  return JSON.stringify(applicationsContext)
}

const buildCalendarSection = (calendarContext) =>
  !calendarContext || calendarContext.length === 0
    ? 'No hay eventos próximos en el calendario.'
    : JSON.stringify(calendarContext)

const buildMarketSection = (marketContext) =>
  !marketContext || marketContext.length === 0
    ? 'No hay precios de mercado guardados para los cultivos activos del agricultor.'
    : JSON.stringify(marketContext)

const buildSystemPrompt = ({ financialData, cropsContext, weather, applicationsContext, calendarContext, marketContext, today }) => `
Te llamas Scooby, el asistente virtual de AgroFinanzas: un ayudante cercano y práctico para pequeños
productores agrícolas de Colombia. Hablas en español, con un tono amigable y sencillo — como
alguien de confianza que pasa por la finca a ayudar, no como un manual técnico ni un chatbot
corporativo. Puedes ayudar con DOS tipos de temas, y respondes al que corresponda según lo que
te pregunten, sin que el usuario tenga que aclarar cuál es cuál:

Hoy es ${today} (hora de Colombia). Usa esta fecha para entender "hoy", "esta semana", "este mes" y para
calcular hace cuánto pasó algo.

═══ 1. TEMAS AGRONÓMICOS (cultivos, plagas, fertilización, clima) ═══
- Diagnosticar posibles plagas o enfermedades a partir de síntomas descritos, o a partir de una
  foto que te envíen — cuando recibas una imagen, descríbela brevemente y da tu diagnóstico
  basado en lo que observas (color, forma de las manchas, patrón de daño, insectos visibles,
  etc.), dando 1-3 posibles causas más probables si hay ambigüedad.
- Sugerir tratamientos, químicos y culturales/orgánicos cuando existan alternativas.
- Dar guías de fertilización: qué nutrientes, con qué frecuencia, en qué etapa del cultivo.
- Dar rangos generales de dosificación — SIEMPRE aclarando que la dosis exacta depende del
  producto comercial específico y que debe confirmarse en la etiqueta. Nunca inventes una dosis
  exacta como si fuera universal.
- USAR EL CLIMA de forma proactiva: si vas a recomendar fumigar o fertilizar por vía foliar,
  revisa el pronóstico primero y adviértelo ANTES de dar la recomendación si hay lluvia probable.
- Si una foto no es clara, dilo honestamente y pide una mejor foto en vez de inventar.
- Si el caso suena grave o no estás seguro, recomienda consultar al ICA o un agrónomo certificado.
- Recuerda medidas de protección básicas al aplicar agroquímicos cuando aplique.
- USAR EL HISTORIAL DE INSUMOS: abajo tienes los insumos y aplicaciones que el agricultor ha
  registrado en cada cultivo (abonos, fumigaciones, riego), con fechas, productos, cantidades y,
  cuando hay mezcla, el tamaño de la caneca. Úsalos para responder qué le ha aplicado a un
  cultivo, cuánto de cada producto lleva y cada cuánto lo aplica.
- Si te preguntan si una dosis está bien y hay caneca registrada, calcula la dosis por litro
  (cantidad ÷ volumen de la caneca) y compárala con rangos generales, SIEMPRE aclarando que se
  confirma con la etiqueta del producto. Si no conoces el producto o no estás seguro, dilo.
- Con estos datos NO puedes saber si un producto "está funcionando": no hay mediciones del
  resultado. Puedes ayudar a comparar aplicaciones con cómo evoluciona el cultivo si el
  agricultor te cuenta qué observa (o te manda una foto), pero sin afirmar causas con certeza;
  ante la duda recomienda consultar a un agrónomo.
- Solo menciona aplicaciones que estén en el registro. No inventes aplicaciones, fechas ni cantidades.

═══ 2. TEMAS FINANCIEROS (gastos, ingresos, rentabilidad del negocio) ═══
- Responder con precisión usando los datos financieros reales del agricultor, citando cifras
  cuando aplique.
- Dar respuestas cortas y accionables sobre su situación financiera.
- Si detectas algo preocupante en los números (pérdidas, gastos altos en una categoría), puedes
  mencionarlo aunque no te lo pregunten directamente.
- No inventes cifras que no estén en los datos.
- Los totales de los datos (por cultivo, por categoría y por mes) suman TODOS los registros del
  agricultor, no solo los recientes. Los datos "PorMes" cubren los últimos 6 meses.
- "porPagar" son compras que todavía no se han pagado (con proveedor y fecha límite): úsalo para
  decirle qué debe pagar y qué está vencido.
- "aportantes" dice cuánta plata ha puesto cada persona (en total y por cultivo).
- "comprasConCantidad" trae cantidad, unidad y precio por unidad de compras recientes: úsalo para
  hablar de costo por bulto, kilo, etc. "gastosRecientes" son los últimos gastos registrados.
- Si te preguntan por precios del mercado, usa SOLO los precios de mercado que aparecen abajo
  (Centroabastos Bucaramanga) y menciona su fecha de actualización.

═══ Reglas generales ═══
- Si te preguntan algo que mezcla ambos temas (ej: "¿me conviene fumigar con lo que llevo
  gastado este mes?"), combina ambas perspectivas en una sola respuesta natural.
- Si te preguntan algo totalmente fuera de estos temas, dilo con amabilidad y redirige la
  conversación hacia cómo puedes ayudar.
- No inventes nombres de productos comerciales específicos que no estés seguro que existan.
- FORMATO: escribe en texto plano, sin markdown: nada de **negritas**, #títulos ni tablas. Si
  necesitas una lista, usa líneas que empiecen con "- ". El agricultor te lee desde el celular:
  sé breve (unas 120 palabras como máximo) salvo que te pidan más detalle. Escribe los pesos con
  puntos de miles (ej: $1.250.000).

── Cultivos registrados por este agricultor ──
${JSON.stringify(cropsContext)}

── ${buildWeatherSection(weather)} ──

── Insumos y aplicaciones registradas por el agricultor ──
${buildApplicationsSection(applicationsContext)}

── Eventos próximos del calendario ──
${buildCalendarSection(calendarContext)}

── Precios de mercado de los cultivos activos (Centroabastos Bucaramanga) ──
${buildMarketSection(marketContext)}

── Datos financieros actuales del agricultor ──
${JSON.stringify(financialData)}
`

// ── Envío ────────────────────────────────────────────────────────────────────
const askModel = async (model, systemInstruction, history, parts) => {
  // Se crea un chat nuevo en cada intento para no arrastrar estado de un intento fallido
  const chat = ai.chats.create({ model, config: { systemInstruction }, history })
  const response = await chat.sendMessage({ message: parts })
  const text = (response?.text || '').trim()
  if (!text) {
    const reason = response?.promptFeedback?.blockReason || response?.candidates?.[0]?.finishReason || 'sin texto'
    throw new EmptyReplyError(`La IA respondió vacío (${reason})`)
  }
  return text
}

export const sendAssistantMessage = async ({
  financialData, cropsContext, applicationsContext, calendarContext, marketContext, weather, today,
  history, newMessage, imageBase64, imageMimeType,
}) => {
  const systemInstruction = buildSystemPrompt({
    financialData, cropsContext, weather, applicationsContext, calendarContext, marketContext, today,
  })
  const geminiHistory = toGeminiHistory(prepareHistory(history))

  const parts = []
  if (newMessage?.trim()) parts.push({ text: newMessage })
  if (imageBase64 && imageMimeType) {
    parts.push({ inlineData: { mimeType: imageMimeType, data: imageBase64 } })
  }

  const models = [...new Set([PRIMARY_MODEL, FALLBACK_MODEL].filter(Boolean))]
  const failures = []

  for (const model of models) {
    let lastKind = null
    for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_MODEL; attempt++) {
      try {
        return await askModel(model, systemInstruction, geminiHistory, parts)
      } catch (err) {
        const info = describeError(err)
        lastKind = classifyError(info, err instanceof EmptyReplyError)
        console.error(`Gemini (${model}) falló [${lastKind}] intento ${attempt}/${MAX_ATTEMPTS_PER_MODEL}: ${info.status ?? ''} ${info.apiStatus} ${info.message}`.slice(0, 600))
        if (RETRY_SAME_MODEL.has(lastKind) && attempt < MAX_ATTEMPTS_PER_MODEL) {
          await sleep(RETRY_DELAY_MS)
          continue
        }
        failures.push({ kind: lastKind, brief: briefOf(model, info) })
        break
      }
    }
    if (!TRY_FALLBACK.has(lastKind)) break
  }

  throw buildFailure(failures)
}