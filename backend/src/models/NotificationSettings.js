const mongoose = require('mongoose');

// Qué avisos quiere recibir cada persona y de qué precios quiere enterarse
const notificationSettingsSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    // Resumen diario de cultivos y cuentas (hora de Colombia, 0-23)
    dailySummary: {
      enabled: { type: Boolean, default: true },
      hour: { type: Number, min: 0, max: 23, default: 6 },
    },
    // Pagos por vencer y eventos del calendario de los próximos días (se envía a la misma hora)
    upcoming: {
      enabled: { type: Boolean, default: true },
    },
    // Aviso cuando el precio de un producto vigilado sube o baja este porcentaje o más
    priceAlerts: {
      enabled: { type: Boolean, default: true },
      thresholdPct: { type: Number, min: 1, max: 100, default: 5 },
    },
    watches: [
      {
        _id: false,
        price: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketPrice', required: true },
        product: { type: String, default: '' },
        presentation: { type: String, default: '' },
        // Precio con el que se comparó la última vez (al vigilarlo o al avisar el último cambio)
        lastPrice: { type: Number, default: 0 },
      },
    ],
    // Día (AAAA-MM-DD, hora de Colombia) en que ya se envió el aviso diario
    lastDailyDay: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('NotificationSettings', notificationSettingsSchema);