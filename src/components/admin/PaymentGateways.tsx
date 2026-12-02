import { useState } from 'react';
import PaymentSettings from './PaymentSettings';
import PaymentGatewayTesting from './PaymentGatewayTesting';
import { hasGatewayTestReturn } from './sandboxReturn';

export default function PaymentGateways() {
  const [expanded, setExpanded] = useState(hasGatewayTestReturn);
  return <section aria-label="Payment gateways" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} aria-controls="payment-gateways-content"
      className="flex min-h-11 w-full items-center justify-between text-left font-heading text-xl font-bold"
      onClick={() => setExpanded(value => !value)}>
      <span>Payment gateways</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    <div id="payment-gateways-content" hidden={!expanded} className="mt-4">
      <PaymentSettings />
      <PaymentGatewayTesting />
    </div>
  </section>;
}
