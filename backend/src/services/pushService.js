const webpush = require('web-push');
const PushSubscription = require('../models/PushSubscription');

let configured = false;

// Las llaves VAPID identifican a este servidor ante Google/Apple. Se generan una sola vez
// (npx web-push generate-vapid-keys) y se guardan en las variables de entorno.
const isConfigured = () => {
  if (configured) return true;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:soporte@agrofinanzas.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return true;
};

// Envía una notificación a todos los dispositivos de una persona.
// Los dispositivos que ya no existen (404/410) se borran solos.
const sendToUser = async (userId, payload) => {
  if (!isConfigured()) return { sent: 0, removed: 0, failed: 0, skipped: true };

  const subs = await PushSubscription.find({ user: userId });
  const body = JSON.stringify(payload);
  const result = { sent: 0, removed: 0, failed: 0, skipped: false };

  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } },
          body,
          { TTL: 60 * 60 * 12 }
        );
        result.sent += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: s._id });
          result.removed += 1;
        } else {
          result.failed += 1;
          console.error(`Push: no se pudo enviar (${err.statusCode || err.code || 'error'}): ${String(err.body || err.message).slice(0, 160)}`);
        }
      }
    })
  );

  return result;
};

module.exports = { sendToUser, isConfigured };