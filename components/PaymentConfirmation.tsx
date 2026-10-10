import React from 'react';
import './paymentConfirmation.css';
import { PAYMENT_CONFIRMATION_DURATION_MS } from '../shared/paymentPresentation';

export default function PaymentConfirmation() {
  return <div className="payment-confirmation" role="status" aria-live="polite" aria-atomic="true"
    style={{ '--payment-confirmation-duration': `${PAYMENT_CONFIRMATION_DURATION_MS}ms` } as React.CSSProperties}>
    <div className="payment-confirmation-content">
      <div className="payment-confirmation-icon" aria-hidden="true">
        <svg viewBox="0 0 96 96" fill="none">
          <circle className="payment-confirmation-ring" cx="48" cy="48" r="43" stroke="currentColor" strokeWidth="3" />
          <path className="payment-confirmation-check" d="M28 49l14 14 27-30" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
        </svg>
      </div>
      <span className="payment-confirmation-label">Pagamento confirmado</span>
      <h3>Obrigada pela sua compra!</h3>
      <p>Seu currículo está pronto.<br />Vamos liberar seus arquivos agora.</p>
    </div>
  </div>;
}
