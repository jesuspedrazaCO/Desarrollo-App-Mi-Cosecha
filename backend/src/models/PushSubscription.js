const mongoose = require('mongoose');

// Un celular (o navegador) que aceptó recibir notificaciones. Una persona puede tener varios.
const pushSubscriptionSchema = new mongoose.Schema(
  {
    // La PERSONA que inició sesión (administrador, editor o lector), no el dueño de la finca
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema);