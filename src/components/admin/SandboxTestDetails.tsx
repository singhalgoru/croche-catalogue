type Gateway = 'Razorpay' | 'PayU' | 'CCAvenue' | 'PhonePe' | 'Cashfree' | 'Easebuzz';

const requiredSecrets: Record<Gateway, string[]> = {
  Razorpay: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
  PayU: ['PAYU_TEST_ENABLED', 'PAYU_TEST_KEY', 'PAYU_TEST_SALT'],
  CCAvenue: ['CCAVENUE_TEST_ENABLED', 'CCAVENUE_TEST_MERCHANT_ID', 'CCAVENUE_TEST_ACCESS_CODE', 'CCAVENUE_TEST_WORKING_KEY'],
  PhonePe: ['PHONEPE_TEST_ENABLED', 'PHONEPE_TEST_CLIENT_ID', 'PHONEPE_TEST_CLIENT_SECRET', 'PHONEPE_TEST_CLIENT_VERSION'],
  Cashfree: ['CASHFREE_TEST_ENABLED', 'CASHFREE_TEST_CLIENT_ID', 'CASHFREE_TEST_CLIENT_SECRET'],
  Easebuzz: ['EASEBUZZ_TEST_ENABLED', 'EASEBUZZ_TEST_MERCHANT_KEY', 'EASEBUZZ_TEST_SALT'],
};

const cards: Record<Exclude<Gateway, 'CCAvenue'>, { card: string; details: string; source: string; note?: string }> = {
  Razorpay: {
    card: '4100 2800 0000 1007', details: 'Any future expiry, any CVV; use the mock success option or a 4–10 digit test OTP.',
    source: 'https://razorpay.com/docs/payments/payments/test-card-details/',
  },
  PayU: {
    card: '5123 4567 8901 2346', details: 'Expiry 05/30, CVV 123, OTP 123456.',
    source: 'https://docs.payu.in/docs/test-cards-upi-id-and-wallets',
  },
  PhonePe: {
    card: '4208 5851 9011 6667', details: 'Expiry 06/27, CVV 508, OTP 123456.',
    source: 'https://developer.phonepe.com/payment-gateway/payment-links/api-reference-payment-links/uat-sandbox',
    note: 'PhonePe lists this for its payment-links/custom checkout UAT; it may not work in Standard Checkout.',
  },
  Cashfree: {
    card: '4576 2389 1277 1450', details: 'Expiry 03/2028, CVV 123, name Test, OTP 111000.',
    source: 'https://www.cashfree.com/docs/api-reference/payments/data-to-test-integration',
  },
  Easebuzz: {
    card: '4111 1111 1111 1111',
    details: 'Expiry 07/28, CVV 123, name Test.',
    source: 'https://docs.easebuzz.in/docs/payment-gateway/wlt03odp7gzk5-testing-credentials',
  },
};

export default function SandboxTestDetails({ gateway }: { gateway: Gateway }) {
  const credentials = <p className="mt-3 rounded-lg border border-mustard/50 bg-cream p-3 text-xs">
    <strong>Before running this test:</strong> Add these as Supabase Edge Function secrets:
    {' '}{requiredSecrets[gateway].map((secret, index) => <span key={secret}>
      {index > 0 ? ', ' : ''}<code>{secret}</code>
    </span>)}.
    {' '}Use test-mode credentials only. Never enter secret values in this page.
  </p>;
  if (gateway === 'CCAvenue') return <>
    <p className="mt-3 rounded-lg bg-cream p-3 text-xs">
      <strong>Sandbox card:</strong> Obtain the test card details from CCAvenue; none have been verified for this account.
    </p>
    {credentials}
  </>;
  const card = cards[gateway];
  return <div className="mt-3 rounded-lg bg-cream p-3 text-xs">
    <p><strong>Sandbox card:</strong> {card.card}</p>
    <p>{card.details}</p>
    {card.note && <p>{card.note}</p>}
    <p>Use in sandbox only. <a href={card.source} target="_blank" rel="noopener noreferrer" className="underline">Provider test data</a></p>
    {credentials}
  </div>;
}
