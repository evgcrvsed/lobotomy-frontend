// В dev — прямой адрес бэкенда, в prod-сборке — тот же домен (проксирует nginx)
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? 'http://localhost:8000' : '')

export function imageUrl(filename) {
  return `${API_BASE_URL}/static/images/${filename}`
}

import { getToken } from '../auth'

async function request(path, options = {}) {
  const token = getToken()
  const headers = { ...(options.headers ?? {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  // Бэкенд разрешает браузеру кэшировать каталог на минуту — посетителям это
  // ускоряет сайт, а в админке из-за этого правки видны не сразу. Здесь всегда
  // идём на сервер; 'no-cache' (в отличие от 'no-store') ещё и обновляет запись
  // в кэше, так что витрина в этом же браузере тоже сразу увидит изменения.
  const cache = window.location.pathname.startsWith('/admin') ? 'no-cache' : undefined
  const res = await fetch(`${API_BASE_URL}${path}`, { cache, ...options, headers })
  return res
}

export const api = {
  getCollections: () => request('/api/collections/').then((r) => (r.ok ? r.json() : [])),
  getProducts: () => request('/api/products/').then((r) => (r.ok ? r.json() : [])),
  getProduct: (id) => request(`/api/products/${id}`).then((r) => (r.ok ? r.json() : null)),
  // То же плюс себестоимость — только под админским токеном. Публичная
  // карточка её не отдаёт: по ней видна наценка
  getAdminProduct: (id) => request(`/api/products/admin/${id}`).then((r) => (r.ok ? r.json() : null)),
  // Бэкенд считает каждый такой запрос просмотром карточки (см. «Просмотры товаров»
  // в админке). Звать только со страницы товара: любой другой вызов — подгрузка
  // заранее, проверка корзины — молча завысит счётчик. Для остального есть getProduct
  getProductBySlug: (slug) =>
    request(`/api/products/slug/${encodeURIComponent(slug)}`).then((r) => (r.ok ? r.json() : null)),
  createProduct: (data) =>
    request('/api/products/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateProduct: (id, data) =>
    request(`/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteProduct: (id) => request(`/api/products/${id}`, { method: 'DELETE' }),
  // Склад: все товары с количеством по размерам. null — не загрузилось
  getStock: () => request('/api/stock/').then((r) => (r.ok ? r.json() : null)),
  // Ставит количество одного размера целиком, а не прибавляет: повтор того же
  // запроса ничего не ломает. size — подпись размера, у товара без размеров пустая.
  // expected — число, от которого считали: если в базе уже другое (поменяли
  // в другом окне), сервер ответит 409 и ничего не запишет
  setStock: (productId, size, quantity, expected) =>
    request(`/api/stock/${productId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ size, quantity, expected }),
    }),
  // только флаг витрины: полная форма товара для этого не нужна
  setProductHidden: (id, isHidden) =>
    request(`/api/products/${id}/visibility`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_hidden: isHidden }),
    }),
  uploadImage: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return request('/api/uploads/image', { method: 'POST', body: fd })
  },
  createCollection: (data) =>
    request('/api/collections/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateCollection: (id, data) =>
    request(`/api/collections/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteCollection: (id) => request(`/api/collections/${id}`, { method: 'DELETE' }),
  // промокоды видны только админу — весь список отдаётся под токеном
  getPromoCodes: () => request('/api/promo-codes/').then((r) => (r.ok ? r.json() : [])),
  createPromoCode: (data) =>
    request('/api/promo-codes/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deletePromoCode: (id) => request(`/api/promo-codes/${id}`, { method: 'DELETE' }),
  vkLogin: (accessToken) =>
    request('/api/auth/vk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: accessToken }),
    }),
  requestEmailCode: (email) =>
    request('/api/auth/email/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }),
  verifyEmailCode: (email, code) =>
    request('/api/auth/email/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code }),
    }),
  getMe: () => request('/api/auth/me').then((r) => (r.ok ? r.json() : null)),
  updateMe: (data) =>
    request('/api/auth/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  getImages: () => request('/api/uploads/images').then((r) => (r.ok ? r.json() : [])),
  deleteImage: (filename) => request(`/api/uploads/images/${encodeURIComponent(filename)}`, { method: 'DELETE' }),
  createOrder: (data) =>
    request('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  trackOrder: (number) => request(`/api/orders/track/${encodeURIComponent(number)}`),
  getMyOrders: () => request('/api/orders/my').then((r) => (r.ok ? r.json() : [])),
  resumePayment: (number) => request(`/api/orders/${encodeURIComponent(number)}/pay`, { method: 'POST' }),
  // Возвращает { order, denied }: 403 надо отличать от 404 — заказ существует,
  // но привязан к аккаунту, и человеку нужно предложить вход, а не «не найдено»
  getOrder: (number) =>
    request(`/api/orders/${encodeURIComponent(number)}`).then(async (r) => ({
      order: r.ok ? await r.json() : null,
      denied: r.status === 403,
    })),
  // То же плюс контакты покупателя из профиля (Telegram, ВКонтакте) — только под
  // админским токеном, для карточки редактирования. Публичный getOrder их не отдаёт
  getAdminOrder: (number) =>
    request(`/api/orders/admin/${encodeURIComponent(number)}`).then((r) => (r.ok ? r.json() : null)),
  // при недоступном бэкенде — пустой объект, страницы подставят свои умолчания
  getSettings: () => request('/api/settings/').then((r) => (r.ok ? r.json() : {})),
  updateSetting: (key, value) =>
    request(`/api/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    }),
  getDeliveryMethods: () => request('/api/delivery/').then((r) => (r.ok ? r.json() : [])),
  updateDeliveryMethod: (code, data) =>
    request(`/api/delivery/${encodeURIComponent(code)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  // без search — только заказы в работе; с search — поиск по всем, включая архивные
  getAllOrders: (search) =>
    request(`/api/orders${search ? `?search=${encodeURIComponent(search)}` : ''}`).then((r) =>
      r.ok ? r.json() : []
    ),
  // доход за период для диаграммы; даты — YYYY-MM-DD, включительно с обеих сторон
  getOrderStats: (dateFrom, dateTo) =>
    request(`/api/orders/stats?date_from=${dateFrom}&date_to=${dateTo}`).then((r) =>
      r.ok ? r.json() : null
    ),
  // откуда пришли посетители за период
  getTrafficStats: (dateFrom, dateTo) =>
    request(`/api/visits/stats?date_from=${dateFrom}&date_to=${dateTo}`).then((r) =>
      r.ok ? r.json() : null
    ),
  // Сколько раз открывали карточку каждого товара за период. Отдельной отметки
  // «товар открыли» фронт не шлёт: просмотр считает сам запрос getProductBySlug
  getProductViews: (dateFrom, dateTo) =>
    request(`/api/visits/products?date_from=${dateFrom}&date_to=${dateTo}`).then((r) =>
      r.ok ? r.json() : null
    ),
  // Отметка о заходе. Ответ не читаем и ошибку глотаем: счётчик посетителей
  // не должен мешать человеку смотреть магазин, если бэкенд прилёг
  trackVisit: (referrer) =>
    request('/api/visits/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referrer }),
    }).catch(() => {}),
  adminUpdateOrder: (number, data) =>
    request(`/api/orders/${encodeURIComponent(number)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  // оплата пришла мимо банка (перевод на карту) — админ подтверждает её сам
  markOrderPaid: (number, note) =>
    request(`/api/orders/${encodeURIComponent(number)}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }),
  // убрать одну вещь из заказа; заказ остаётся, суммы пересчитываются на бэкенде
  deleteOrderItem: (number, itemId) =>
    request(`/api/orders/${encodeURIComponent(number)}/items/${itemId}`, { method: 'DELETE' }),
  // безвозвратно: вместе с заказом уходят позиции и журнал оплаты
  deleteOrder: (number) =>
    request(`/api/orders/${encodeURIComponent(number)}`, { method: 'DELETE' }),
  setOrderTracking: (number, trackingNumber) =>
    request(`/api/orders/${encodeURIComponent(number)}/tracking`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracking_number: trackingNumber }),
    }),
  // письмо покупателю с трек-номером — по кнопке в админке.
  // Трек уходит в теле: шлём то, что сейчас в поле, сохранять его отдельно не нужно
  sendTrackingEmail: (number, trackingNumber) =>
    request(`/api/orders/${encodeURIComponent(number)}/tracking-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracking_number: trackingNumber }),
    }),
  // журнал оплаты заказа: попытки и уведомления банка — для ручной сверки
  getOrderPayments: (number) =>
    request(`/api/orders/${encodeURIComponent(number)}/payments`).then((r) => (r.ok ? r.json() : null)),
  // не дожидаясь фонового опроса
  syncOrderCdek: (number) =>
    request(`/api/orders/${encodeURIComponent(number)}/cdek-sync`, { method: 'POST' }),
  // Выгрузка проданных позиций в Google-таблицу. Кнопка только ставит задачу в
  // очередь — в Google ходит отдельный контейнер, поэтому итог узнаём опросом.
  startSheetsExport: () => request('/api/export/sheets', { method: 'POST' }),
  // { sheet_url, job }: job — null, если выгрузку ещё ни разу не запускали
  getSheetsExport: () =>
    request('/api/export/sheets').then((r) => (r.ok ? r.json() : { sheet_url: null, job: null })),
}
