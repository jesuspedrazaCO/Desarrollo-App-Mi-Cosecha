import api from './api'

export const getPushPublicKey = () => api.get('/notifications/public-key')
export const getNotificationSettings = () => api.get('/notifications/settings')
export const updateNotificationSettings = (data) => api.put('/notifications/settings', data)
export const subscribePush = (subscription) =>
  api.post('/notifications/subscribe', { subscription, userAgent: navigator.userAgent })
export const unsubscribePush = (endpoint) => api.post('/notifications/unsubscribe', { endpoint })
export const addPriceWatch = (priceId) => api.post('/notifications/watches', { priceId })
export const removePriceWatch = (priceId) => api.delete(`/notifications/watches/${priceId}`)
export const sendTestNotification = () => api.post('/notifications/test')