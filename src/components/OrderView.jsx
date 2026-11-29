import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { errorTextFrom } from '../api/errors'
import { ORDER_STATUS_LABELS, formatDateTime, formatPrice, orderStatusKey } from '../constants'
import PaymentRedirectModal from './PaymentRedirectModal'
import '../styles/pages/orders.css'

export default function OrderView({ order, linkTo, deliveryLabels = {} }) {
  const [paying, setPaying] = useState(false)
  const [redirecting, setRedirecting] = useState(false)

  async function pay() {
    setPaying(true)
    try {
      const res = await api.resumePayment(order.number)
      if (!res.ok) {
        alert('Не удалось перейти к оплате: ' + (await errorTextFrom(res)))
        return
      }
      const { payment_url } = await res.json()
      setRedirecting(true) // подсказка про VPN, если страница банка не откроется
      window.location.href = payment_url
    } finally {
      setPaying(false)
    }
  }

  return (
    <div className="order-view">
      <div className="order-view__head">
        {linkTo ? (
          <Link to={linkTo} target="_blank" rel="noopener" className="order-view__number order-view__number--link">
            Заказ {order.number}
          </Link>
        ) : (
          <span className="order-view__number">Заказ {order.number}</span>
        )}
        <span className={`order-view__status order-view__status--${orderStatusKey(order)}`}>
          {ORDER_STATUS_LABELS[orderStatusKey(order)] ?? order.status}
        </span>
      </div>

      <ul className="order-view__items">
        {order.items.map((it, i) => (
          <li className="order-view__item" key={i}>
            <span>
              {it.name}
              {it.size ? `, ${it.size}` : ''} × {it.qty}
            </span>
            <span>{formatPrice(it.price * it.qty)}</span>
          </li>
        ))}
      </ul>

      <div className="order-view__totals">
        <div>
          <span>Доставка ({deliveryLabels[order.delivery_method] ?? order.delivery_method})</span>
          <span>{formatPrice(order.delivery_price)}</span>
        </div>
        <div className="order-view__total">
          <span>Итого</span>
          <span>{formatPrice(order.total)}</span>
        </div>
      </div>

      {order.tracking_number && (
        <p className="order-view__tracking">Трек-номер: <strong>{order.tracking_number}</strong></p>
      )}
      {order.cdek_status_name && (
        <p className="order-view__cdek">
          СДЭК: {order.cdek_status_name}
          {order.cdek_status_at && ` — ${formatDateTime(order.cdek_status_at)}`}
        </p>
      )}

      {/* Деньги уже заблокированы — повторная оплата заблокировала бы их второй раз,
          поэтому кнопки нет (бэкенд такой платёж тоже не заведёт) */}
      {order.status === 'pending' && order.awaiting_confirmation && (
        <p className="order-view__note">
          Оплата получена и ждёт подтверждения магазином — платить ещё раз не нужно.
        </p>
      )}
      {order.status === 'pending' && !order.awaiting_confirmation && (
        <button className="order-view__pay" type="button" onClick={pay} disabled={paying}>
          {paying ? 'Переходим к оплате...' : 'Оплатить'}
        </button>
      )}

      <PaymentRedirectModal open={redirecting} onClose={() => setRedirecting(false)} />
    </div>
  )
}
