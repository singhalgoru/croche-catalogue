import storeContent from '../content/storeContent.json';
import internationalQuote from '../content/internationalQuote.json';
import { getProductDeliveryBullets } from '../utils/productDisclosureBullets';

export default function ProductDeliveryInfo({ productId, accordion = false }: { productId?: string; accordion?: boolean }) {
  const quoteUrl = `${internationalQuote.path}${productId ? `?product=${encodeURIComponent(productId)}` : ''}`;
  const deliveryList = <ul className="list-disc space-y-2 pl-5">
    {getProductDeliveryBullets(accordion ? quoteUrl : undefined).map(({ text, link }) => (
      <li key={text}>{text}{link && <> <a href={link.href} className="underline">{link.label}</a></>}</li>
    ))}
    {accordion && <li>Packaging varies by product. <a href="/faq/#packaging" className="underline">{storeContent.packaging.label}</a></li>}
  </ul>;
  if (accordion) return <details className="border-b border-cocoa/15 py-2 text-sm text-cocoa">
    <summary className="cursor-pointer font-semibold">Delivery and returns</summary>
    <div className="mt-3 space-y-2 text-cocoa/80">
      {deliveryList}
      <p><a href="/faq/#faq-delivery" className="underline">Delivery FAQ</a> · <a href="/return-policy/" className="underline">Full return and refund policy</a></p>
    </div>
  </details>;
  return <section aria-label="Delivery and returns" className="mt-4 rounded-xl border border-mustard/30 bg-cream/40 p-3 text-sm text-cocoa">
    <p className="flex flex-wrap items-center gap-x-2">
      <a href="/faq/#packaging" className="inline-flex min-h-11 items-center gap-2 font-semibold underline underline-offset-4">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 text-green-700">
          <path d="M20 4C11 4 5 7 5 14a5 5 0 0 0 5 5c7 0 10-6 10-15Z" />
          <path d="M4 21c3-5 6-8 12-11" />
        </svg>
        {storeContent.packaging.label}
      </a>
      <span>{storeContent.packaging.note}</span>
    </p>
    <p>{storeContent.international.invitation} <a href={quoteUrl} className="inline-flex min-h-11 items-center underline">Request an international quote</a></p>
    <details>
      <summary className="min-h-11 cursor-pointer content-center font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">Delivery and returns</summary>
      <div className="mt-2 space-y-2">
        {deliveryList}
        <div className="flex flex-wrap gap-x-4">
          <a href="/faq/#faq-delivery" className="inline-flex min-h-11 items-center underline">Delivery FAQ</a>
          <a href="/return-policy/" className="inline-flex min-h-11 items-center underline">Full return and refund policy</a>
        </div>
      </div>
    </details>
  </section>;
}
