const Crop = require('../models/Crop');
const Expense = require('../models/Expense');
const Income = require('../models/Income');
const CalendarEvent = require('../models/CalendarEvent');
const MarketPrice = require('../models/MarketPrice');
const User = require('../models/User');
const PushSubscription = require('../models/PushSubscription');
const NotificationSettings = require('../models/NotificationSettings');
const { sendToUser } = require('./pushService');

// ── Fechas (Colombia: siempre UTC-5, sin horario de verano) ─────────────────────
const TZ = 'America/Bogota';
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const UPCOMING_DAYS = 2; // hoy, mañana y pasado mañana

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const toDay = (date) => dayFormat.format(new Date(date)); // AAAA-MM-DD en hora de Colombia
const daysBetween = (fromDay, toDayStr) => Math.round((Date.parse(toDayStr) - Date.parse(fromDay)) / DAY_MS);

const getDateInfo = (now = new Date()) => {
  const local = new Date(now.getTime() - BOGOTA_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  const startOfToday = new Date(Date.UTC(y, m, d, 5));
  return {
    today: toDay(now),
    hour: local.getUTCHours(),
    startOfToday,
    windowEnd: new Date(startOfToday.getTime() + (UPCOMING_DAYS + 1) * DAY_MS), // exclusivo
    monthStart: new Date(Date.UTC(y, m, 1, 5)),
  };
};

const money = (n) => `$${String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const whenText = (days) => {
  if (days < 0) return `vencida hace ${plural(-days, 'día', 'días')}`;
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  return `en ${days} días`;
};

const sumOf = async (Model, owner, field, match = {}) => {
  const rows = await Model.aggregate([
    { $match: { owner, ...match } },
    { $group: { _id: null, total: { $sum: `$${field}` }, registros: { $sum: 1 } } },
  ]);
  return rows[0] || { total: 0, registros: 0 };
};

// ── Resumen diario: cultivos y cuentas de la finca ──────────────────────────────
const buildSummary = async (owner, info) => {
  const [crops, monthExpenses, monthIncome, pending] = await Promise.all([
    Crop.find({ owner, status: 'activo' }).select('name estimatedHarvestDate').lean(),
    sumOf(Expense, owner, 'amount', { date: { $gte: info.monthStart } }),
    sumOf(Income, owner, 'totalAmount', { date: { $gte: info.monthStart } }),
    sumOf(Expense, owner, 'amount', { paymentStatus: 'pendiente' }),
  ]);

  const lines = [];
  let cropLine = crops.length === 0 ? 'Sin cultivos activos' : plural(crops.length, 'cultivo activo', 'cultivos activos');
  const harvests = crops
    .filter((c) => c.estimatedHarvestDate && toDay(c.estimatedHarvestDate) >= info.today)
    .sort((a, b) => new Date(a.estimatedHarvestDate) - new Date(b.estimatedHarvestDate));
  if (harvests[0]) cropLine += ` · Próxima cosecha: ${harvests[0].name} (${whenText(daysBetween(info.today, toDay(harvests[0].estimatedHarvestDate)))})`;
  lines.push(cropLine);
  lines.push(`Este mes: ingresos ${money(monthIncome.total)} · gastos ${money(monthExpenses.total)}`);
  if (pending.registros > 0) lines.push(`Por pagar: ${money(pending.total)} (${plural(pending.registros, 'compra', 'compras')})`);

  return { title: '☀️ Resumen de tu finca', body: lines.join('\n'), url: '/', tag: 'resumen-diario' };
};

// ── Próximos días: pagos que vencen y eventos del calendario ────────────────────
const buildUpcoming = async (owner, info) => {
  const [payments, events] = await Promise.all([
    Expense.find({ owner, paymentStatus: 'pendiente', dueDate: { $ne: null, $lt: info.windowEnd } })
      .sort({ dueDate: 1 }).limit(10).lean(),
    CalendarEvent.find({ owner, completed: false, date: { $gte: info.startOfToday, $lt: info.windowEnd } })
      .sort({ date: 1 }).limit(10).lean(),
  ]);

  const items = [
    ...payments.map((p) => {
      const days = daysBetween(info.today, toDay(p.dueDate));
      return { days, text: `${days < 0 ? '⚠️' : '💸'} ${p.description} — ${money(p.amount)} · ${whenText(days)}` };
    }),
    ...events.map((e) => {
      const days = daysBetween(info.today, toDay(e.date));
      return { days, text: `🗓️ ${e.title} — ${whenText(days)}` };
    }),
  ].sort((a, b) => a.days - b.days);

  if (items.length === 0) return null;
  const shown = items.slice(0, 4).map((i) => i.text);
  if (items.length > 4) shown.push(`y ${items.length - 4} más…`);
  const overdue = items.some((i) => i.days < 0);
  return {
    title: overdue ? '⚠️ Tienes pagos vencidos' : '📅 Pendientes de estos días',
    body: shown.join('\n'),
    url: payments.length > 0 ? '/pendientes' : '/calendar',
    tag: 'proximos-dias',
  };
};

// ── Alertas de precio ───────────────────────────────────────────────────────────
// Compara el precio actual con el último que se le avisó (o con el de cuando se empezó a vigilar).
const checkPriceChanges = async (settings) => {
  const ids = settings.watches.map((w) => w.price);
  const prices = await MarketPrice.find({ _id: { $in: ids } }).lean();
  const byId = Object.fromEntries(prices.map((p) => [String(p._id), p]));
  const threshold = settings.priceAlerts.thresholdPct || 5;

  const lines = [];
  const watches = settings.watches.map((w) => {
    const p = byId[String(w.price)];
    if (!p || !(p.currentPrice > 0)) return w;
    if (!(w.lastPrice > 0)) return { ...w, lastPrice: p.currentPrice };
    const change = ((p.currentPrice - w.lastPrice) / w.lastPrice) * 100;
    if (Math.abs(change) < threshold) return w;
    const unit = p.presentation ? ` (${p.presentation})` : '';
    lines.push(`${change > 0 ? '📈' : '📉'} ${p.product} ${change > 0 ? 'subió' : 'bajó'} ${Math.abs(change).toFixed(1).replace(/\.0$/, '').replace('.', ',')}%: ${money(w.lastPrice)} → ${money(p.currentPrice)}${unit}`);
    return { ...w, lastPrice: p.currentPrice };
  });

  return { watches, lines };
};

// ── Ejecuta los avisos que toquen en este momento ───────────────────────────────
// Se llama cada hora (desde un cron externo). Es seguro llamarla seguido: cada aviso diario sale una sola vez al día
// y cada cambio de precio se avisa una sola vez.
const runNotificationJob = async ({ now = new Date() } = {}) => {
  const info = getDateInfo(now);
  const stats = { checked: 0, daily: 0, upcoming: 0, prices: 0, failed: 0 };

  const subscribedUsers = new Set((await PushSubscription.distinct('user')).map(String));
  if (subscribedUsers.size === 0) return stats;

  const allSettings = await NotificationSettings.find({}).lean();
  const cache = {}; // dueño de la finca -> { summary, upcoming } (varios miembros comparten los mismos datos)

  // La finca de una persona: su propia cuenta (administrador) o la del administrador al que pertenece
  const resolveOwner = async (userId) => {
    const u = await User.findById(userId).select('farmOwner active').lean();
    return u && u.active !== false ? u.farmOwner || u._id : null;
  };

  for (const settings of allSettings) {
    const userId = String(settings.user);
    if (!subscribedUsers.has(userId)) continue;
    stats.checked += 1;

    try {
      const owner = await resolveOwner(userId);
      if (!owner) continue;
      const data = (cache[String(owner)] = cache[String(owner)] || {});
      const updates = {};

      // 1) Aviso diario a la hora elegida (si el cron se atrasa, sale en la siguiente ejecución del mismo día)
      const wantsDaily = settings.dailySummary.enabled || settings.upcoming.enabled;
      if (wantsDaily && info.hour >= settings.dailySummary.hour && settings.lastDailyDay !== info.today) {
        let ok = true;
        if (settings.dailySummary.enabled) {
          if (!data.summary) data.summary = await buildSummary(owner, info);
          const r = await sendToUser(settings.user, data.summary);
          if (r.sent > 0) stats.daily += 1;
          else if (r.failed > 0 || r.skipped) ok = false;
        }
        if (settings.upcoming.enabled) {
          if (data.upcoming === undefined) data.upcoming = await buildUpcoming(owner, info);
          if (data.upcoming) {
            const r = await sendToUser(settings.user, data.upcoming);
            if (r.sent > 0) stats.upcoming += 1;
            else if (r.failed > 0 || r.skipped) ok = false;
          }
        }
        if (ok) updates.lastDailyDay = info.today;
      }

      // 2) Cambios de precio de los productos vigilados
      if (settings.priceAlerts.enabled && settings.watches.length > 0) {
        const { watches, lines } = await checkPriceChanges(settings);
        let save = true;
        if (lines.length > 0) {
          const r = await sendToUser(settings.user, {
            title: lines.length === 1 ? '💰 Cambió un precio que vigilas' : `💰 Cambiaron ${lines.length} precios que vigilas`,
            body: lines.slice(0, 4).join('\n'),
            url: '/market-prices',
            tag: 'precios',
          });
          if (r.sent > 0) stats.prices += 1;
          else if (r.failed > 0 || r.skipped) save = false; // no se pudo avisar: se vuelve a intentar luego
        }
        if (save) updates.watches = watches;
      }

      if (Object.keys(updates).length > 0) await NotificationSettings.updateOne({ _id: settings._id }, { $set: updates });
    } catch (err) {
      stats.failed += 1;
      console.error(`Notificaciones: error con el usuario ${userId}: ${err.message}`);
    }
  }

  return stats;
};

module.exports = { runNotificationJob, buildSummary, buildUpcoming, checkPriceChanges, getDateInfo, money };