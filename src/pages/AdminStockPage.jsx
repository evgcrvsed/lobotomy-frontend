import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, imageUrl } from '../api/client'
import { errorTextFrom } from '../api/errors'
import '../styles/pages/admin.css'
import '../styles/pages/admin-stock.css'

// Совпадает с MAX_STOCK_QUANTITY в backend/schemas/stock.py
const MAX_QUANTITY = 100_000

// Клетка склада — один размер одного товара. id товара состоит из цифр, поэтому
// первое двоеточие однозначно отделяет его от подписи, даже если в ней есть своё
const cellKey = (productId, size) => `${productId}:${size}`

const sizeLabel = (size) => size || 'Без размера'

/** Копия множества без ключа; если ключа и не было — то же самое множество,
 *  чтобы React не перерисовывал страницу впустую. */
function withoutKey(set, key) {
  if (!set.has(key)) return set
  const next = new Set(set)
  next.delete(key)
  return next
}

// Сохранения, которые ещё летят на сервер. Живут в модуле, а не в странице: со склада
// можно уйти, не дожидаясь ответа, — запрос доработает сам, а вернувшаяся страница
// сперва дождётся его и только потом загрузит остатки (иначе показала бы число до него)
const pendingSaves = new Set()

// Закрыть вкладку, пока число летит на сервер, — потерять последнее изменение
function warnPendingSaves(event) {
  event.preventDefault()
  event.returnValue = ''
}

function trackSave(promise) {
  if (pendingSaves.size === 0) window.addEventListener('beforeunload', warnPendingSaves)
  pendingSaves.add(promise)
  const done = () => {
    pendingSaves.delete(promise)
    if (pendingSaves.size === 0) window.removeEventListener('beforeunload', warnPendingSaves)
  }
  promise.then(done, done)
}

/** «−  число  +». Число можно и вписать руками: сохраняется по Enter
 *  или когда поле теряет фокус, Esc — передумал. */
function QuantityStepper({ value, label, onStep, onSet }) {
  // Пока человек печатает, в поле его черновик; null — показываем само значение
  const [draft, setDraft] = useState(null)
  // Вписали, но ещё не сохранили: перезагрузка с клавиатуры (F5, Ctrl+W) не уводит
  // фокус из поля, и черновик пропал бы молча
  const dirty = draft !== null && draft !== String(value)

  useEffect(() => {
    if (!dirty) return
    function warn(event) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function commit() {
    if (draft === null) return
    setDraft(null)
    const next = parseInt(draft, 10)
    // пустое поле — передумали: остаётся прежнее число
    if (!Number.isNaN(next)) onSet(next)
  }

  const atMin = value <= 0
  const atMax = value >= MAX_QUANTITY

  return (
    <div className="stepper">
      {/* aria-disabled, а не disabled: у отключённой кнопки браузер отбирает фокус,
          и с клавиатуры он улетал бы в никуда, как только число дошло до нуля */}
      <button
        type="button"
        className="stepper__btn"
        aria-label={`Убавить: ${label}`}
        aria-disabled={atMin}
        onClick={() => !atMin && onStep(-1)}
      >
        −
      </button>
      {/* text, а не number: у number колесо мыши над полем молча меняет число,
          а прокручивают страницу здесь постоянно */}
      <input
        className="stepper__input"
        type="text"
        inputMode="numeric"
        aria-label={`Количество: ${label}`}
        value={draft ?? String(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      <button
        type="button"
        className="stepper__btn"
        aria-label={`Добавить: ${label}`}
        aria-disabled={atMax}
        onClick={() => !atMax && onStep(1)}
      >
        +
      </button>
    </div>
  )
}

export default function AdminStockPage() {
  const [products, setProducts] = useState([])
  const [collections, setCollections] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [activeCollectionId, setActiveCollectionId] = useState(null)
  const [open, setOpen] = useState(() => new Set()) // id товаров с раскрытой карточкой
  const [quantities, setQuantities] = useState({}) // клетка -> число на экране
  const [saving, setSaving] = useState(() => new Set()) // клетки, чьё число сейчас летит на сервер
  const [failed, setFailed] = useState(() => new Set()) // клетки, которые не сохранились
  // Последний сбой: { key, text }. Уходит, когда ту же клетку сохраняют заново
  // или окошко закрыли, — правка соседней клетки его не прячет
  const [saveError, setSaveError] = useState(null)

  // То же, что quantities, но меняется сразу, не дожидаясь перерисовки:
  // от него считается следующее число, когда по «+» щёлкают быстро и подряд
  const latest = useRef({})
  // Последнее число, которое подтвердил сервер: от него считается правка
  // (сервер сверяет его с базой) и на него откатываемся при ошибке
  const confirmed = useRef({})
  // Клетки, по которым запрос уже в пути
  const inFlight = useRef(new Set())
  // Счётчик подтверждённых сохранений и момент последнего для каждой клетки:
  // перечитанные с сервера остатки не должны затереть то, что сохранили, пока
  // они шли, — в таком ответе у клетки ещё прежнее число
  const tick = useRef(0)
  const savedAt = useRef({})
  const mounted = useRef(false)

  /** Кладёт остатки с сервера на страницу. since — tick на момент запроса. */
  function applyStock(stock, since) {
    for (const product of stock) {
      for (const s of product.sizes) {
        const key = cellKey(product.product_id, s.size)
        // клетку досчитает свой цикл в save(), иначе правка мигнула бы назад
        if (inFlight.current.has(key) || (savedAt.current[key] ?? 0) > since) continue
        latest.current[key] = s.quantity
        confirmed.current[key] = s.quantity
      }
    }
    setQuantities({ ...latest.current })
    setProducts(stock)
    setLoadError(null)
  }

  async function reloadStock() {
    const since = tick.current
    const stock = await api.getStock().catch(() => null)
    if (stock && mounted.current) applyStock(stock, since)
  }

  useEffect(() => {
    mounted.current = true
    // stale — на случай, если со страницы ушли раньше, чем пришёл ответ
    let stale = false
    Promise.allSettled([...pendingSaves])
      .then(() => Promise.all([api.getStock(), api.getCollections()]))
      .then(([stock, cols]) => {
        if (stale) return
        if (stock) applyStock(stock, 0)
        else setLoadError('Не удалось загрузить остатки')
        setCollections(cols)
      })
      .catch(() => {
        if (!stale) setLoadError('Не удалось загрузить остатки: нет связи с сервером')
      })
      .finally(() => {
        if (!stale) setLoading(false)
      })
    return () => {
      stale = true
      mounted.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при открытии страницы
  }, [])

  // Вкладку со складом держат открытой часами, а числа тем временем правят
  // с телефона. Вернулись на вкладку — подтягиваем свежие
  useEffect(() => {
    function refresh() {
      if (document.visibilityState === 'visible') reloadStock()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- функция работает только с ref и сеттерами
  }, [])

  function setQuantity(product, size, next) {
    const key = cellKey(product.product_id, size)
    const value = Math.min(Math.max(next, 0), MAX_QUANTITY)
    if (value === latest.current[key]) return
    latest.current[key] = value
    setQuantities((q) => ({ ...q, [key]: value }))
    // Запрос по этой клетке уже в пути — второй параллельно не шлём: ответы могли бы
    // прийти не по порядку, и в базе осталось бы устаревшее число. Когда текущий
    // вернётся, цикл в save() сам отправит то, что к тому времени на экране
    if (!inFlight.current.has(key)) trackSave(save(product, size, key))
  }

  function step(product, size, delta) {
    const key = cellKey(product.product_id, size)
    setQuantity(product, size, (latest.current[key] ?? 0) + delta)
  }

  async function save(product, size, key) {
    inFlight.current.add(key)
    setSaving((set) => new Set(set).add(key))
    setFailed((set) => withoutKey(set, key))
    setSaveError((error) => (error?.key === key ? null : error))

    let problem = null
    let conflict = false
    try {
      let sent
      do {
        sent = latest.current[key]
        // третьим — число, от которого считали: если его уже поменяли
        // в другом окне, сервер ответит 409 и ничего не запишет
        const res = await api
          .setStock(product.product_id, size, sent, confirmed.current[key] ?? 0)
          .catch(() => null)
        if (!res) {
          problem = 'нет связи с сервером'
          break
        }
        if (!res.ok) {
          conflict = res.status === 409
          problem = await errorTextFrom(res)
          break
        }
        confirmed.current[key] = sent
        savedAt.current[key] = ++tick.current
      } while (latest.current[key] !== sent)
    } finally {
      inFlight.current.delete(key)
      setSaving((set) => withoutKey(set, key))
    }
    if (!problem) return

    const where = `«${product.name}»${product.color ? `, ${product.color}` : ''}, ${size || 'без размера'}`
    if (!mounted.current) {
      // со склада уже ушли — окошко показать негде, а молча потерять правку нельзя
      alert(`Склад: не сохранилось — ${where}: ${problem}`)
      return
    }
    // на экране — то, что точно лежит в базе, а не то, что до неё не дошло
    const back = confirmed.current[key] ?? 0
    latest.current[key] = back
    setQuantities((q) => ({ ...q, [key]: back }))
    setFailed((set) => new Set(set).add(key))
    setSaveError({ key, text: `${where}: ${problem}` })
    // число поменяли в другом окне — значит, устарела и остальная страница
    if (conflict) reloadStock()
  }

  function toggle(productId) {
    setOpen((set) => {
      const next = new Set(set)
      if (next.has(productId)) next.delete(productId)
      else next.add(productId)
      return next
    })
  }

  function getCollectionName(id) {
    return collections.find((c) => c.id === id)?.name ?? ''
  }

  /** Адрес карточки товара на витрине — как в списке каталога. null — нет slug
   *  у товара или его коллекции: ссылка вела бы в никуда, и название остаётся текстом */
  function productHref(product) {
    const colSlug = collections.find((c) => c.id === product.collection_id)?.slug
    return colSlug && product.slug ? `/${colSlug}/${product.slug}` : null
  }

  const productTotal = (product) =>
    product.sizes.reduce((sum, s) => sum + (quantities[cellKey(product.product_id, s.size)] ?? 0), 0)

  // Порядок — тот, что выставлен в каталоге: бэкенд отдаёт товары по sort_order,
  // а при равных — по id, ровно как список на странице каталога
  const visible =
    activeCollectionId === null ? products : products.filter((p) => p.collection_id === activeCollectionId)

  function renderSizes(product) {
    return (
      <div className="stock-sizes">
        {product.sizes.map((s) => {
          const key = cellKey(product.product_id, s.size)
          const value = quantities[key] ?? 0
          const label = sizeLabel(s.size)
          // Для скринридера — с названием и цветом: футболки разного цвета идут
          // отдельными карточками с одинаковым названием, и «Mini» без цвета не различить
          const fullLabel = [product.name, product.color?.trim(), label].filter(Boolean).join(', ')
          const classes = [
            'stock-size',
            value === 0 && 'stock-size--empty',
            !s.in_catalog && 'stock-size--retired',
            saving.has(key) && 'stock-size--saving',
            failed.has(key) && 'stock-size--failed',
          ]
          return (
            <div className={classes.filter(Boolean).join(' ')} key={key}>
              <span className="stock-size__label">{label}</span>
              <QuantityStepper
                value={value}
                label={fullLabel}
                onStep={(delta) => step(product, s.size, delta)}
                onSet={(next) => setQuantity(product, s.size, next)}
              />
              {!s.in_catalog && (
                <span
                  className="stock-size__note"
                  title="Размер убрали или переименовали в карточке товара, а вещи ещё числятся. Перенесите их на нужный размер и обнулите здесь"
                >
                  нет в карточке
                </span>
              )}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="admin-page">
      <div className="admin-page__top">
        <h1 className="admin-page__title">Склад</h1>
        <div className="admin-page__actions">
          <Link to="/admin/orders" className="btn btn--outline">
            Заказы
          </Link>
          <Link to="/admin" className="btn btn--outline">
            К каталогу
          </Link>
        </div>
      </div>

      {collections.length > 1 && (
        <div className="admin-filters">
          <button
            className={`admin-filter${activeCollectionId === null ? ' admin-filter--active' : ''}`}
            onClick={() => setActiveCollectionId(null)}
          >
            Все
          </button>
          {collections.map((col) => (
            <button
              key={col.id}
              className={`admin-filter${activeCollectionId === col.id ? ' admin-filter--active' : ''}`}
              onClick={() => setActiveCollectionId(col.id)}
            >
              {col.name}
            </button>
          ))}
        </div>
      )}

      <div className="admin-list">
        {loading && <p className="admin-empty">Загрузка...</p>}
        {!loading && loadError && <p className="admin-empty">{loadError}</p>}
        {!loading && !loadError && visible.length === 0 && <p className="admin-empty">Нет изделий</p>}
        {!loading &&
          !loadError &&
          visible.map((product) => {
            const isOpen = open.has(product.product_id)
            const total = productTotal(product)
            // свёрнутая карточка тоже должна показывать, что внутри что-то не сохранилось
            const hasFailed = product.sizes.some((s) => failed.has(cellKey(product.product_id, s.size)))
            const panelId = `stock-panel-${product.product_id}`
            const href = productHref(product)
            // цвет — в подписи: одноимённые товары разного цвета только им и различаются
            const color = product.color?.trim()
            const meta = [getCollectionName(product.collection_id), color].filter(Boolean).join(' · ')
            const classes = [
              'stock-card',
              isOpen && 'stock-card--open',
              product.is_hidden && 'stock-card--hidden',
              hasFailed && 'stock-card--failed',
            ]

            return (
              <div key={product.product_id} className={classes.filter(Boolean).join(' ')}>
                <div className="stock-card__head">
                  <span className="stock-card__img">
                    {product.image && <img src={imageUrl(product.image)} alt="" />}
                  </span>
                  <span className="stock-card__text">
                    <span className="stock-card__name">
                      {href ? (
                        // в новой вкладке, как в каталоге: со склада уходят посмотреть
                        // карточку и возвращаются к недосчитанному списку
                        <Link
                          className="stock-card__link"
                          to={href}
                          target="_blank"
                          rel="noreferrer"
                          title="Открыть карточку товара в новой вкладке"
                        >
                          {product.name}
                        </Link>
                      ) : (
                        product.name
                      )}
                    </span>
                    <span className="stock-card__meta">
                      {meta}
                      {product.is_hidden && <span className="admin-row__badge">скрыт</span>}
                    </span>
                  </span>
                  <span
                    className={`stock-card__total${total === 0 ? ' stock-card__total--zero' : ''}`}
                    title={hasFailed ? 'Часть правок не сохранилась — раскройте карточку' : undefined}
                  >
                    {total} шт.
                  </span>
                  {/* Кнопка растянута на всю шапку (::after в CSS): раскрыть карточку можно
                      щелчком по любому месту, а ссылка на товар лежит поверх кнопки.
                      Положить ссылку внутрь button нельзя — вложенные ссылки и кнопки
                      в HTML запрещены, и браузеры обрабатывают такие щелчки как попало */}
                  <button
                    type="button"
                    className="stock-card__toggle"
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? panelId : undefined}
                    aria-label={`Размеры: ${[product.name, color].filter(Boolean).join(', ')}`}
                    onClick={() => toggle(product.product_id)}
                  >
                    <svg className="stock-card__chevron" viewBox="0 0 12 8" fill="none" aria-hidden="true">
                      <path d="M1 1L6 7L11 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>

                {isOpen && (
                  <div className="stock-card__panel" id={panelId}>
                    {renderSizes(product)}
                  </div>
                )}
              </div>
            )
          })}
      </div>

      {saveError && (
        <div className="stock-toast" role="alert">
          <span>Не сохранилось — {saveError.text}</span>
          <button
            type="button"
            className="stock-toast__close"
            aria-label="Закрыть"
            onClick={() => setSaveError(null)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
