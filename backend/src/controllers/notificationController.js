const crypto = require('crypto');
const MarketPrice = require('../models/MarketPrice');
const PushSubscription = require('../models/PushSubscription');
const NotificationSettings = require('../models/NotificationSettings');
const { sendToUser, isConfigured } = require('../services/pushService');
const { runNotificationJob } = require('../services/notificationJobs');
const { scrapeAllAndSave } = require('../services/marketPriceScraper');

const MAX_WATCHES = 20;
const PRICES_STALE_MS = 12 * 60 * 60 * 1000;

// Las preferencias de cada persona (se crean con valores por defecto la primera vez)
const getOrCreateSettings = async (userId) =>
  (await NotificationSettings.findOne({ user: userId })) || NotificationSettings.create({ user: userId });

const toClient = (settings) => ({
  dailySummary: settings.dailySummary,
  upcoming: settings.upcoming,
  priceAlerts: settings.priceAlerts,
  watches: settings.watches.map((w) => ({ price: w.price, product: w.product, presentation: w.presentation, lastPrice: w.lastPrice })),
});

const getPublicKey = (req, res) => {
  res.json({ publicKey: isConfigured() ? process.env.VAPID_PUBLIC_KEY : null });
};

const getSettings = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.actor._id);
    const devices = await PushSubscription.countDocuments({ user: req.actor._id });
    res.json({ success: true, data: { ...toClient(settings), devices } });
  } catch (err) { next(err); }
};

const updateSettings = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.actor._id);
    const { dailySummary, upcoming, priceAlerts } = req.body;
    if (dailySummary?.enabled !== undefined) settings.dailySummary.enabled = dailySummary.enabled;
    if (dailySummary?.hour !== undefined) {
      settings.dailySummary.hour = dailySummary.hour;
      settings.lastDailyDay = ''; // si cambió la hora, el aviso de hoy puede volver a salir
    }
    if (upcoming?.enabled !== undefined) settings.upcoming.enabled = upcoming.enabled;
    if (priceAlerts?.enabled !== undefined) settings.priceAlerts.enabled = priceAlerts.enabled;
    if (priceAlerts?.thresholdPct !== undefined) settings.priceAlerts.thresholdPct = priceAlerts.thresholdPct;
    await settings.save();
    res.json({ success: true, data: toClient(settings) });
  } catch (err) { next(err); }
};

// Guarda el celular que aceptó las notificaciones. Si ese mismo celular ya estaba (aunque fuera de otra persona), se reasigna.
const subscribe = async (req, res, next) => {
  try {
    const { subscription, userAgent } = req.body;
    await PushSubscription.findOneAndUpdate(
      { endpoint: subscription.endpoint },
      {
        user: req.actor._id,
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
        userAgent: String(userAgent || '').slice(0, 300),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await getOrCreateSettings(req.actor._id);
    res.json({ success: true });
  } catch (err) { next(err); }
};

const unsubscribe = async (req, res, next) => {
  try {
    await PushSubscription.deleteOne({ endpoint: req.body.endpoint, user: req.actor._id });
    res.json({ success: true });
  } catch (err) { next(err); }
};

const addWatch = async (req, res, next) => {
  try {
    const price = await MarketPrice.findById(req.body.priceId).lean();
    if (!price) return res.status(404).json({ message: 'Ese producto ya no está en la lista de precios' });
    const settings = await getOrCreateSettings(req.actor._id);
    if (settings.watches.some((w) => String(w.price) === String(price._id))) {
      return res.json({ success: true, data: toClient(settings) });
    }
    if (settings.watches.length >= MAX_WATCHES) {
      return res.status(400).json({ message: `Puedes vigilar hasta ${MAX_WATCHES} productos` });
    }
    settings.watches.push({ price: price._id, product: price.product, presentation: price.presentation || '', lastPrice: price.currentPrice });
    await settings.save();
    res.json({ success: true, data: toClient(settings) });
  } catch (err) { next(err); }
};

const removeWatch = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.actor._id);
    settings.watches = settings.watches.filter((w) => String(w.price) !== req.params.priceId);
    await settings.save();
    res.json({ success: true, data: toClient(settings) });
  } catch (err) { next(err); }
};

const sendTest = async (req, res, next) => {
  try {
    if (!isConfigured()) {
      return res.status(503).json({ message: 'El servidor todavía no tiene configuradas las notificaciones (faltan las llaves VAPID).' });
    }
    const r = await sendToUser(req.actor._id, {
      title: '🔔 Notificaciones activas',
      body: 'Así te llegarán los avisos de AgroFinanzas.',
      url: '/settings',
      tag: 'prueba',
    });
    if (r.sent === 0) {
      return res.status(409).json({ message: 'Este dispositivo no está registrado. Desactiva y vuelve a activar las notificaciones.' });
    }
    res.json({ success: true, sent: r.sent });
  } catch (err) { next(err); }
};

// ── Cron externo (cron-job.org): se llama cada hora con la cabecera x-cron-secret ──
const secretMatches = (given, expected) => {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

let refreshing = false;
// Los precios de la base de datos solo cambian si alguien los vuelve a leer del sitio de Centroabastos.
// Si están viejos, se intenta actualizarlos en segundo plano (la siguiente ejecución del cron usa los nuevos).
const refreshPricesIfStale = async () => {
  if (refreshing) return 'running';
  const latest = await MarketPrice.findOne().sort({ lastUpdated: -1 }).select('lastUpdated').lean();
  if (latest && Date.now() - new Date(latest.lastUpdated).getTime() < PRICES_STALE_MS) return 'fresh';
  refreshing = true;
  scrapeAllAndSave()
    .catch((err) => console.error('Cron: no se pudieron actualizar los precios:', err.message))
    .finally(() => { refreshing = false; });
  return 'refreshing';
};

const runCron = async (req, res, next) => {
  try {
    const expected = process.env.CRON_SECRET;
    if (!expected) return res.status(503).json({ message: 'CRON_SECRET no está configurada en el servidor.' });
    if (!secretMatches(req.headers['x-cron-secret'], expected)) {
      return res.status(401).json({ message: 'No autorizado.' });
    }
    const stats = await runNotificationJob();
    const prices = await refreshPricesIfStale();
    res.json({ success: true, ...stats, prices });
  } catch (err) { next(err); }
};

module.exports = {
  getPublicKey, getSettings, updateSettings, subscribe, unsubscribe, addWatch, removeWatch, sendTest, runCron,
};