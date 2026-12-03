const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, param } = require('express-validator');
const {
  getPublicKey, getSettings, updateSettings, subscribe, unsubscribe, addWatch, removeWatch, sendTest, runCron,
} = require('../controllers/notificationController');
const { protectSelf } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/validate');

const router = express.Router();

// El cron externo se identifica con la cabecera x-cron-secret (no usa sesión)
router.all('/cron', runCron);

// Cada persona maneja SUS notificaciones, también los lectores (por eso protectSelf)
router.use(protectSelf);

// Evita que se usen las pruebas para llenar el celular de avisos
const testLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: { message: 'Hiciste muchas pruebas seguidas. Intenta de nuevo en unos minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const settingsRules = [
  body('dailySummary.enabled').optional().isBoolean().withMessage('Valor inválido').toBoolean(),
  body('dailySummary.hour').optional().isInt({ min: 0, max: 23 }).withMessage('La hora debe estar entre 0 y 23').toInt(),
  body('upcoming.enabled').optional().isBoolean().withMessage('Valor inválido').toBoolean(),
  body('priceAlerts.enabled').optional().isBoolean().withMessage('Valor inválido').toBoolean(),
  body('priceAlerts.thresholdPct').optional().isFloat({ min: 1, max: 100 }).withMessage('El porcentaje debe estar entre 1 y 100').toFloat(),
];

const subscriptionRules = [
  body('subscription.endpoint').isURL({ protocols: ['https'], require_protocol: true, require_tld: false }).withMessage('Suscripción inválida')
    .isLength({ max: 1000 }),
  body('subscription.keys.p256dh').isString().notEmpty().isLength({ max: 200 }).withMessage('Suscripción inválida'),
  body('subscription.keys.auth').isString().notEmpty().isLength({ max: 100 }).withMessage('Suscripción inválida'),
];

router.get('/public-key', getPublicKey);
router.get('/settings', getSettings);
router.put('/settings', settingsRules, validate, updateSettings);
router.post('/subscribe', subscriptionRules, validate, subscribe);
router.post('/unsubscribe', [body('endpoint').isString().notEmpty().isLength({ max: 1000 })], validate, unsubscribe);
router.post('/watches', [body('priceId').isMongoId().withMessage('Producto inválido')], validate, addWatch);
router.delete('/watches/:priceId', [param('priceId').isMongoId().withMessage('Producto inválido')], validate, removeWatch);
router.post('/test', testLimiter, sendTest);

module.exports = router;