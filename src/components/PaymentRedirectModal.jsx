import { useEffect } from 'react'
import Modal from './Modal'
import '../styles/components/modal.css'

/** Окно на время ухода на страницу оплаты банка.
 *  Открываем его без проверок: если переход удался, страница закроется
 *  вместе с окном, а если нет (например, банк не открывается через VPN) —
 *  окно останется и подскажет, что делать. */
export default function PaymentRedirectModal({ open, onClose }) {
  // «Назад» со страницы банка: браузер может достать нашу страницу из кэша
  // (bfcache) ровно в том виде, в каком с неё ушли, — с открытым окном
  useEffect(() => {
    if (!open) return

    function handlePageShow(e) {
      if (e.persisted) onClose()
    }
    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [open, onClose])

  return (
    <Modal
      open={open}
      onClose={onClose}
      titleId="payment-redirect-title"
      title="Сейчас вас перекинет на страницу оплаты"
    >
      <p className="modal__text">Если ничего не произошло, то отключите, пожалуйста, VPN.</p>
    </Modal>
  )
}
