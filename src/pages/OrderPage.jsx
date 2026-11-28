import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, imageUrl } from '../api/client'
import SupportLink from '../components/SupportLink'
import { ORDER_STATUS_LABELS, deliveryTexts, orderStatusKey, formatDateTime, formatPrice, plural } from '../constants'
import '../styles/pages/checkout.css'
import '../styles/pages/order-page.css'
import '../styles/pages/orders.css'

export default function OrderPage() {
  const { number } = useParams()
  const [order, setOrder] = useState(null)
  const [productsById, setProductsById] = useState({})
  const [collections, setCollections] = useState([])
  const [deliveryMethods, setDeliveryMethods] = useState([])
  const [state, setState] = useState('loading') // loading | ok | notfound | denied

  useEffect(() => {
    Promise.all([
      api.getOrder(number),
      api.getProducts(),
      api.getCollections(),
      api.getDeliveryMethods(),
    ]).then(([{ order: ord, denied }, prods, cols, methods]) => {
      if (!ord) {
        // 403 — заказ есть, но привязан к аккаунту: зовём войти, а не пугаем «не найден»
        setState(denied ? 'denied' : 'notfound')
        return
      }
      setOrder(ord)
      setProductsById(Object.fromEntries(prods.map((p) => [p.id, p])))
      setCollections(cols)
      setDeliveryMethods(methods)
      setState('ok')
    })
  }, [number])

  if (state === 'loading') return <p className="order-page__status">Загрузка...</p>
  if (state === 'notfound') return <p className="order-page__status">Заказ не найден</p>
  if (state === 'denied') {
    return (
      <div className="order-result">
        <h1 className="order-result__title">Заказ привязан к аккаунту</h1>
        <p className="order-result__number">
          Номер заказа: <strong>{number}</strong>
        </p>
        <p className="order-result__text">
          Вы уже входили на сайт с почтой, на которую оформлен этот заказ — теперь он виден
          только из аккаунта. Войдите с той же почты, и заказ откроется в профиле.
        </p>
        <div className="order-result__actions">
          <Link to="/login" className="btn btn--dark">
            Войти
          </Link>
          <Link to="/" className="btn btn--outline">
            В каталог
          </Link>
        </div>
      </div>
    )
  }

  const texts = deliveryTexts(deliveryMethods, order.delivery_method)
  const fields = [
    { label: 'ФИО', value: order.full_name },
    { label: 'Почта', value: order.email },
    { label: 'Телефон', value: order.phone },
    { label: 'Страна', value: order.country },
    { label: 'Город', value: order.city },
    { label: texts.index, value: order.postal_code },
    { label: texts.point, value: order.pickup_point },
  ]

  function productHref(item) {
    const product = productsById[item.product_id]
    const colSlug = collections.find((c) => c.id === product?.collection_id)?.slug
    return product?.slug && colSlug ? `/${colSlug}/${product.slug}` : '#'
  }

  function itemImage(item) {
    const product = productsById[item.product_id]
    const img = product?.images.find((i) => i.role === 'main') ?? product?.images?.[0]
    return img ? imageUrl(img.filename) : null
  }

  function hoverImage(item) {
    const img = productsById[item.product_id]?.images.find((i) => i.role === 'hover')
    return img ? imageUrl(img.filename) : null
  }

  const itemsCount = order.items.reduce((sum, i) => sum + i.qty, 0)

  return (
    <div className="checkout">
      <nav className="checkout__breadcrumbs">
        <Link to="/">Главная</Link>/Заказ {order.number}
        <span className={`order-page__status-badge order-page__status-badge--${orderStatusKey(order)}`}>
          {ORDER_STATUS_LABELS[orderStatusKey(order)] ?? order.status}
        </span>
      </nav>

      <div className="checkout__grid">
        <section className="checkout__form">
          <h1 className="checkout__title">Личная информация</h1>

          {fields.map((f, i) => (
            <div className="checkout__field" key={i}>
              <span className="checkout__label">{f.label}</span>
              <input className="checkout__input" value={f.value || '—'} readOnly />
            </div>
          ))}

          <div className="checkout__field">
            <span className="checkout__label">Способ доставки</span>
            {/* только выбранный способ и цена, зафиксированная в заказе:
                тарифы могли измениться после оформления */}
            <input
              className="checkout__input"
              value={`${
                deliveryMethods.find((m) => m.code === order.delivery_method)?.label ?? order.delivery_method
              } — ${formatPrice(order.delivery_price)}`}
              readOnly
            />
          </div>
        </section>

        <aside className="checkout__summary">
          <div className="checkout__items">
            {order.items.map((item, i) => (
              <div className="checkout-item" key={i}>
                <Link to={productHref(item)} className="checkout-item__img">
                  {itemImage(item) && <img src={itemImage(item)} alt={item.name} />}
                  {hoverImage(item) && (
                    <img src={hoverImage(item)} alt="" aria-hidden="true" className="checkout-item__img-hover" />
                  )}
                  <span className="checkout-item__qty">{item.qty}</span>
                </Link>
                <div className="checkout-item__info">
                  <span className="checkout-item__name">{item.name}</span>
                  {item.size && <span className="checkout-item__size">{item.size}</span>}
                </div>
                <div className="checkout-item__right">
                  <span className="checkout-item__price">
                    {formatPrice(item.price * item.qty)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="checkout__totals">
            <div className="checkout__total-row">
              <span>
                Итог: {itemsCount} {plural(itemsCount, 'изделие', 'изделия', 'изделий')}
              </span>
              <span>{formatPrice(order.items_total)}</span>
            </div>
            <div className="checkout__total-row">
              <span>Доставка:</span>
              <span>{formatPrice(order.delivery_price)}</span>
            </div>
            <div className="checkout__total-row checkout__total-row--final">
              <span>Итог:</span>
              <span>{formatPrice(order.total)}</span>
            </div>
          </div>

          <div className="order-tracking">
            <span className="order-tracking__label">Трек-номер</span>
            <span className={`order-tracking__value${order.tracking_number ? '' : ' order-tracking__value--empty'}`}>
              {order.tracking_number || 'Ещё не отправлено..'}
            </span>
            {/* подпись прямо от СДЭК — она точнее нашего общего статуса */}
            {order.cdek_status_name && (
              <span className="order-tracking__cdek">
                {order.cdek_status_name}
                {order.cdek_status_at && ` — ${formatDateTime(order.cdek_status_at)}`}
              </span>
            )}
          </div>

          {/* вопросы по заказу возникают именно здесь — когда смотрят на трек-номер */}
          <SupportLink />
        </aside>
      </div>
    </div>
  )
}
