export type CashfreeMode = 'sandbox' | 'production';

interface CashfreeCheckout {
  checkout: (options: { paymentSessionId: string; redirectTarget: '_self' }) => Promise<{ error?: unknown } | undefined>;
}

export type CashfreeConstructor = (options: { mode: CashfreeMode }) => CashfreeCheckout;

declare global {
  interface Window { Cashfree?: CashfreeConstructor }
}

let sdkPromise: Promise<CashfreeConstructor> | null = null;

export function loadCashfree(): Promise<CashfreeConstructor> {
  if (window.Cashfree) return Promise.resolve(window.Cashfree);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    const timer = window.setTimeout(() => fail(), 15000);
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      sdkPromise = null;
      reject(new Error('Unable to load the Cashfree checkout.'));
    };
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      if (!window.Cashfree) { fail(); return; }
      resolve(window.Cashfree);
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}
