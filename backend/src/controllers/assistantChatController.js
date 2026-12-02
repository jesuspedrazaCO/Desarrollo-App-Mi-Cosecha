import Crop from '../models/Crop.js'
import Expense from '../models/Expense.js'
import Income from '../models/Income.js'
import Application from '../models/Application.js'
import HouseholdExpense from '../models/HouseholdExpense.js'
import Contributor from '../models/Contributor.js'
import CalendarEvent from '../models/CalendarEvent.js'
import MarketPrice from '../models/MarketPrice.js'
import AssistantConversation from '../models/AssistantConversation.js'
import { sendAssistantMessage, AssistantAIError, dropFailedTurns } from '../services/assistantChatService.js'
import { getWeatherForecast } from '../services/weatherService.js'
import { escapeRegex } from '../utils/escapeRegex.js'

const MAX_MESSAGE_CHARS = 2000
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

// ── Fechas (Colombia: siempre UTC-5, no tiene horario de verano) ─────────────
const TZ = 'America/Bogota'
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000

// Texto de "hoy" para el prompt, inicio del día de hoy y desde cuándo se cuentan los últimos 6 meses
const getDateContext = (now = new Date()) => {
  const local = new Date(now.getTime() - BOGOTA_OFFSET_MS)
  const y = local.getUTCFullYear()
  const m = local.getUTCMonth()
  const d = local.getUTCDate()
  return {
    todayText: new Intl.DateTimeFormat('es-CO', { timeZone: TZ, dateStyle: 'full' }).format(now),
    startOfToday: new Date(Date.UTC(y, m, d, 5)),
    sixMonthsAgo: new Date(Date.UTC(y, m - 5, 1, 5)),
  }
}

const toDay = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null)

// ── Totales exactos (los suma la base de datos, sobre TODOS los registros) ───
// Antes se leían solo los últimos 150 registros y los totales quedaban mal al pasar de ese número.
const monthKey = { $dateToString: { format: '%Y-%m', date: '$date', timezone: TZ } }

const groupSum = (Model, owner, groupBy, field, extraMatch = {}) =>
  Model.aggregate([
    { $match: { owner, ...extraMatch } },
    { $group: { _id: groupBy, total: { $sum: `$${field}` }, registros: { $sum: 1 } } },
  ])

const toTotals = (rows) => Object.fromEntries(rows.map((r) => [String(r._id), r.total ?? 0]))

const toMonthly = (rows) =>
  Object.fromEntries(
    rows
      .filter((r) => r._id)
      .sort((a, b) => String(a._id).localeCompare(String(b._id)))
      .map((r) => [r._id, r.total ?? 0])
  )

const sumRows = (rows) => rows.reduce((sum, r) => sum + (r.total ?? 0), 0)

const buildCropsContext = (crops) =>
  crops.map((c) => ({
    nombre: c.name,
    tipo: c.type,
    estado: c.status,
    fechaSiembra: c.startDate,
    cosechaEstimada: c.estimatedHarvestDate,
    ubicacion: c.location,
  }))

const buildExpenseLine = (e) => ({
  fecha: toDay(e.date),
  descripcion: e.description,
  categoria: e.category,
  cultivo: e.crop?.name || null,
  valor: e.amount,
  ...(e.quantity > 0 ? { cantidad: e.quantity, unidad: e.unit, precioUnitario: e.unitPrice } : {}),
  ...(e.paymentStatus === 'pendiente' ? { porPagar: true } : {}),
})

// Compras por pagar: total, cuántas están vencidas y el detalle de las más urgentes
const buildPendingContext = (pendingRow, overdueCount, pendingList) => {
  if (!pendingRow) return { total: 0, cantidad: 0 }
  return {
    total: pendingRow.total ?? 0,
    cantidad: pendingRow.registros ?? 0,
    vencidas: overdueCount,
    detalle: pendingList.map((e) => ({
      descripcion: e.description,
      proveedor: e.supplier || null,
      cultivo: e.crop?.name || null,
      valor: e.amount,
      vence: toDay(e.dueDate),
    })),
  }
}

// Cuánta plata ha puesto cada persona, en total y por cultivo
const buildContributorsContext = (rows, contributors, crops) => {
  const nameOf = Object.fromEntries(contributors.map((c) => [String(c._id), c.name]))
  const cropName = Object.fromEntries(crops.map((c) => [String(c._id), c.name]))
  const byPerson = {}

  rows.forEach((r) => {
    const person = String(r._id.contributor)
    if (!nameOf[person]) return // aportante eliminado: ya no se muestra (igual que en la pantalla de Aportantes)
    if (!byPerson[person]) byPerson[person] = { nombre: nameOf[person], totalAportado: 0, porCultivo: {} }
    const entry = byPerson[person]
    const crop = r._id.crop ? cropName[String(r._id.crop)] || 'Cultivo eliminado' : 'Gastos generales'
    entry.totalAportado += r.total ?? 0
    entry.porCultivo[crop] = (entry.porCultivo[crop] ?? 0) + (r.total ?? 0)
  })

  return Object.values(byPerson).sort((a, b) => b.totalAportado - a.totalAportado)
}

const buildFinancialSummary = ({
  crops, expensesByCrop, expensesByCategory, expensesByMonth, incomesByCrop, incomesByMonth,
  householdByCategory, householdByMonth,
}) => {
  const expenseOf = toTotals(expensesByCrop)
  const incomeOf = toTotals(incomesByCrop)

  const cultivos = crops.map((c) => {
    const inversionTotal = expenseOf[String(c._id)] ?? 0
    const ventasTotal = incomeOf[String(c._id)] ?? 0
    return {
      nombre: c.name,
      tipo: c.type,
      estado: c.status,
      inversionTotal,
      ventasTotal,
      rentabilidad: ventasTotal - inversionTotal,
    }
  })

  const totalGastosAgricolas = sumRows(expensesByCrop)
  const totalIngresos = sumRows(incomesByCrop)
  const totalGastosHogar = sumRows(householdByCategory)

  return {
    cultivos,
    totales: {
      gastosAgricolas: totalGastosAgricolas,
      ingresos: totalIngresos,
      gastosHogar: totalGastosHogar,
      balanceNeto: totalIngresos - totalGastosAgricolas - totalGastosHogar,
      ...(expenseOf.null > 0 ? { gastosAgricolasSinCultivo: expenseOf.null } : {}),
    },
    gastosPorCategoria: toTotals(expensesByCategory),
    gastosHogarPorCategoria: toTotals(householdByCategory),
    gastosAgricolasPorMes: toMonthly(expensesByMonth),
    ingresosPorMes: toMonthly(incomesByMonth),
    gastosHogarPorMes: toMonthly(householdByMonth),
  }
}

// Insumos y aplicaciones (abonos, fumigaciones, riego) agrupados por cultivo.
// Incluye el detalle de las más recientes y el total usado de cada producto.
// Los registros antiguos (un producto por registro) se leen igual que los nuevos.
const MAX_APPLICATIONS_PER_CROP = 20
const MAX_APPLICATIONS_READ = 2000

const getApplicationLines = (a) => {
  if (Array.isArray(a.items) && a.items.length > 0) {
    return a.items.map((it) => ({ producto: it.product, cantidad: it.quantity, unidad: it.unit }))
  }
  if (a.product) return [{ producto: a.product, cantidad: a.quantity, unidad: a.unit }]
  return []
}

const buildApplicationsContext = (crops, applications) =>
  crops
    .map((c) => {
      const cropApps = applications.filter((a) => String(a.crop) === String(c._id))
      if (cropApps.length === 0) return null

      const totales = {}
      cropApps.forEach((a) => {
        getApplicationLines(a).forEach((l) => {
          const key = `${String(l.producto).trim().toLowerCase()}|${String(l.unidad || '').trim().toLowerCase()}`
          if (!totales[key]) totales[key] = { producto: l.producto, unidad: l.unidad, cantidadTotal: 0, aplicaciones: 0 }
          totales[key].cantidadTotal += Number(l.cantidad) || 0
          totales[key].aplicaciones += 1
        })
      })

      return {
        cultivo: c.name,
        tipo: c.type,
        totalPorProducto: Object.values(totales),
        aplicacionesRecientes: cropApps.slice(0, MAX_APPLICATIONS_PER_CROP).map((a) => ({
          fecha: a.date ? new Date(a.date).toISOString().slice(0, 10) : null,
          labor: a.type,
          caneca: a.tankVolume ? `${a.tankVolume} ${a.tankUnit || 'L'}` : null,
          canecasGastadas: a.tankCount > 1 ? a.tankCount : undefined,
          totalMezcla: a.tankVolume && a.tankCount > 1 ? `${a.tankVolume * a.tankCount} ${a.tankUnit || 'L'}` : undefined,
          productos: getApplicationLines(a),
          notas: a.observations || null,
        })),
      }
    })
    .filter(Boolean)

const buildCalendarContext = (events) =>
  events.map((ev) => ({
    fecha: toDay(ev.date),
    titulo: ev.title,
    tipo: ev.type,
    cultivo: ev.crop?.name || null,
    valor: ev.amount > 0 ? ev.amount : undefined,
  }))

// Precios de mercado solo de lo que el agricultor cultiva (tipo del cultivo activo, o su primera palabra)
const buildMarketFilter = (crops) => {
  const words = new Set()
  crops
    .filter((c) => c.status === 'activo')
    .forEach((c) => {
      const type = String(c.type || '').trim()
      ;[type, type.split(/\s+/)[0]].forEach((w) => { if (w && w.length >= 3) words.add(w) })
    })
  if (words.size === 0) return null
  return { $or: [...words].map((w) => ({ product: { $regex: escapeRegex(w), $options: 'i' } })) }
}

const buildMarketContext = (prices) =>
  prices.map((p) => ({
    producto: p.product,
    presentacion: p.presentation || null,
    precio: p.currentPrice,
    precioPorKg: p.pricePerKg > 0 ? p.pricePerKg : undefined,
    tendencia: p.trend,
    variacionPct: p.variationPct,
    actualizado: toDay(p.lastUpdated),
  }))

// La conversación que se envía a la pantalla no incluye las respuestas de error que versiones anteriores guardaron
const toClient = (conversation) => {
  const plain = typeof conversation.toObject === 'function' ? conversation.toObject() : conversation
  return { ...plain, messages: dropFailedTurns(plain.messages || []) }
}

// La conversación es de la PERSONA que inició sesión (req.actor), no de la finca: así cada editor o lector
// tiene la suya y no ve lo que le preguntó el administrador.
export const getAssistantConversation = async (req, res, next) => {
  try {
    let conversation = await AssistantConversation.findOne({ user: req.actor.id }).sort({ updatedAt: -1 })
    if (!conversation) {
      conversation = await AssistantConversation.create({ user: req.actor.id, messages: [] })
    }
    res.json({ success: true, data: toClient(conversation) })
  } catch (err) {
    next(err)
  }
}

export const postAssistantMessage = async (req, res, next) => {
  try {
    const { message, imageBase64, imageMimeType } = req.body
    const text = typeof message === 'string' ? message : ''

    if (!text.trim() && !imageBase64) {
      return res.status(400).json({ success: false, message: 'Escribe un mensaje o adjunta una foto' })
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      return res.status(400).json({ success: false, message: `El mensaje es demasiado largo (máximo ${MAX_MESSAGE_CHARS} caracteres)` })
    }
    if (imageBase64 && !ALLOWED_IMAGE_TYPES.includes(imageMimeType)) {
      return res.status(400).json({ success: false, message: 'Esa foto no tiene un formato permitido (JPG, PNG o WEBP)' })
    }

    const conversation = await AssistantConversation.findOne({ _id: req.params.id, user: req.actor.id })
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversación no encontrada' })
    }

    // Los datos son de la finca (req.user = el administrador dueño), aunque quien pregunte sea un editor o lector
    const owner = req.user._id
    const { todayText, startOfToday, sixMonthsAgo } = getDateContext()
    const sinceSixMonths = { date: { $gte: sixMonthsAgo } }

    const [
      crops, expensesByCrop, expensesByCategory, expensesByMonth, incomesByCrop, incomesByMonth,
      householdByCategory, householdByMonth, applications, pendingRows, overdueCount, pendingList,
      payerRows, contributors, recentExpenses, quantityExpenses, calendarEvents, weather,
    ] = await Promise.all([
      Crop.find({ owner }),
      groupSum(Expense, owner, '$crop', 'amount'),
      groupSum(Expense, owner, '$category', 'amount'),
      groupSum(Expense, owner, monthKey, 'amount', sinceSixMonths),
      groupSum(Income, owner, '$crop', 'totalAmount'),
      groupSum(Income, owner, monthKey, 'totalAmount', sinceSixMonths),
      groupSum(HouseholdExpense, owner, '$category', 'amount'),
      groupSum(HouseholdExpense, owner, monthKey, 'amount', sinceSixMonths),
      Application.find({ owner }).sort({ date: -1 }).limit(MAX_APPLICATIONS_READ).lean(),
      groupSum(Expense, owner, null, 'amount', { paymentStatus: 'pendiente' }),
      Expense.countDocuments({ owner, paymentStatus: 'pendiente', dueDate: { $lt: startOfToday } }),
      Expense.find({ owner, paymentStatus: 'pendiente' }).sort({ dueDate: 1, date: -1 }).limit(20).populate('crop', 'name').lean(),
      Expense.aggregate([
        { $match: { owner, 'payers.0': { $exists: true } } },
        { $unwind: '$payers' },
        { $group: { _id: { contributor: '$payers.contributor', crop: '$crop' }, total: { $sum: '$payers.amount' } } },
      ]),
      Contributor.find({ owner }).lean(),
      Expense.find({ owner }).sort({ date: -1 }).limit(25).populate('crop', 'name').lean(),
      Expense.find({ owner, quantity: { $gt: 0 } }).sort({ date: -1 }).limit(25).populate('crop', 'name').lean(),
      CalendarEvent.find({ owner, completed: false, date: { $gte: startOfToday } }).sort({ date: 1 }).limit(10).populate('crop', 'name').lean(),
      getWeatherForecast(req.user.lat, req.user.lng),
    ])

    const marketFilter = buildMarketFilter(crops)
    const marketPrices = marketFilter ? await MarketPrice.find(marketFilter).sort({ product: 1 }).limit(12).lean() : []

    const cropsContext = buildCropsContext(crops)
    const financialData = {
      ...buildFinancialSummary({
        crops, expensesByCrop, expensesByCategory, expensesByMonth, incomesByCrop, incomesByMonth,
        householdByCategory, householdByMonth,
      }),
      porPagar: buildPendingContext(pendingRows[0], overdueCount, pendingList),
      aportantes: buildContributorsContext(payerRows, contributors, crops),
      gastosRecientes: recentExpenses.map(buildExpenseLine),
      comprasConCantidad: quantityExpenses.map(buildExpenseLine),
    }
    const applicationsContext = buildApplicationsContext(crops, applications)

    let reply
    try {
      reply = await sendAssistantMessage({
        financialData,
        cropsContext,
        applicationsContext,
        calendarContext: buildCalendarContext(calendarEvents),
        marketContext: buildMarketContext(marketPrices),
        weather,
        today: todayText,
        history: conversation.messages,
        newMessage: text,
        imageBase64,
        imageMimeType,
      })
    } catch (err) {
      // La IA falló: no se guarda nada en la conversación (ni la pregunta ni un mensaje de error). La pantalla
      // avisa y permite reintentar. El detalle técnico solo se le muestra al administrador.
      if (err instanceof AssistantAIError) {
        return res.status(503).json({
          success: false,
          code: err.code,
          message: err.message,
          detail: req.role === 'admin' ? err.detail : undefined,
        })
      }
      throw err
    }

    const userContent = imageBase64
      ? `📷 ${text.trim() ? text : '[Foto enviada para diagnóstico]'}`
      : text

    conversation.messages.push({ role: 'user', content: userContent })
    conversation.messages.push({ role: 'assistant', content: reply })
    await conversation.save()

    res.json({ success: true, data: toClient(conversation) })
  } catch (err) {
    next(err)
  }
}

export const startNewAssistantConversation = async (req, res, next) => {
  try {
    const conversation = await AssistantConversation.create({ user: req.actor.id, messages: [] })
    res.json({ success: true, data: toClient(conversation) })
  } catch (err) {
    next(err)
  }
}