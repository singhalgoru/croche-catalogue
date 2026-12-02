import { useState } from 'react';
import PayUAdminTest from './PayUAdminTest';
import CCAvenueAdminTest from './CCAvenueAdminTest';
import PhonePeAdminTest from './PhonePeAdminTest';
import CashfreeAdminTest from './CashfreeAdminTest';
import CartSandboxTest from './CartSandboxTest';

const returnKeys = ['payu_test_return', 'ccavenue_test_return', 'phonepe_test_return', 'cashfree_test_return'];

export default function PaymentGatewayTesting() {
  const [expanded, setExpanded] = useState(() => returnKeys.some(key => new URLSearchParams(window.location.search).has(key)));
  const payu = import.meta.env.VITE_ENABLE_PAYU_TEST_CHECKOUT === 'true';
  const ccavenue = import.meta.env.VITE_ENABLE_CCAVENUE_TEST_CHECKOUT === 'true';
  const phonepe = import.meta.env.VITE_ENABLE_PHONEPE_TEST_CHECKOUT === 'true';
  const cashfree = import.meta.env.VITE_ENABLE_CASHFREE_TEST_CHECKOUT === 'true';
  return <section aria-label="Payment gateway testing" className="mb-8 rounded-2xl border border-mustard/40 bg-cream p-5 text-cocoa">
    <button type="button" aria-expanded={expanded} aria-controls="payment-gateway-testing-content"
      className="flex w-full items-center justify-between text-left font-heading text-xl font-bold"
      onClick={() => setExpanded(value => !value)}>
      <span>Payment gateway testing</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    <div id="payment-gateway-testing-content" hidden={!expanded} className="mt-4">
      <CartSandboxTest gateway="Razorpay" />
      {payu && <PayUAdminTest />}
      {ccavenue && <CCAvenueAdminTest />}
      {phonepe && <PhonePeAdminTest />}
      {cashfree && <CashfreeAdminTest />}
    </div>
  </section>;
}
