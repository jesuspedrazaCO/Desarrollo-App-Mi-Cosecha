// Avisos de seguridad al arrancar. Solo avisan en el log (no apagan el servidor para no dejar la app caída).
const checkEnv = () => {
  const warnings = [];
  const secret = process.env.JWT_SECRET || '';
  if (!secret) warnings.push('JWT_SECRET no está definida.');
  else if (secret.length < 32 || /cambia|secret|changeme|1234|password/i.test(secret)) {
    warnings.push('JWT_SECRET es corta o parece de ejemplo: cualquiera podría fabricar sesiones. Usa 48+ caracteres aleatorios.');
  }
  if (!process.env.GEMINI_API_KEY) warnings.push('GEMINI_API_KEY no está definida: Scooby no podrá responder.');
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.FRONTEND_URL) warnings.push('FRONTEND_URL no está definida: CORS quedará limitado a localhost.');
    if (!process.env.MONGO_URI) warnings.push('MONGO_URI no está definida.');
  }
  warnings.forEach((w) => console.error(`⚠️  SEGURIDAD: ${w}`));

  // Notificaciones al celular (no son de seguridad, solo avisan qué falta para que funcionen)
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    console.warn('ℹ️  Notificaciones desactivadas: faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY.');
  }
  if (!process.env.CRON_SECRET) console.warn('ℹ️  CRON_SECRET no está definida: los avisos automáticos no se enviarán.');
};

module.exports = checkEnv;