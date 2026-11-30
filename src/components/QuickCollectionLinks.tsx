import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import type { CategorySettings } from '../types/product';
import { collectionPath } from '../utils/collectionLink.js';

const chipClass = 'inline-flex min-h-10 shrink-0 items-center rounded-full border px-3 text-sm font-semibold text-cocoa';
const regularChipClass = 'border-cocoa/20 bg-white hover:bg-cream-dark';
const seasonalChipClass = 'border-mustard bg-mustard/40 hover:bg-mustard/60';
const moreClass = `${chipClass} ${regularChipClass} cursor-pointer list-none`;

export default function QuickCollectionLinks({ categories, categorySettings, ref }: {
  categories: string[]; categorySettings: CategorySettings[]; ref?: Ref<HTMLElement>;
}) {
  const seasonal = useMemo(() => new Set(categorySettings.filter(item => item.isSeasonal).map(item => item.name)), [categorySettings]);
  const ordered = useMemo(() => [
    ...categories.filter(category => seasonal.has(category)),
    ...categories.filter(category => !seasonal.has(category)),
  ], [categories, seasonal]);
  const [visibleCount, setVisibleCount] = useState(ordered.length);
  const areaRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);

  useLayoutEffect(() => {
    const area = areaRef.current;
    const measure = measureRef.current;
    if (!area || !measure) return;
    const update = () => {
      const available = area.getBoundingClientRect().width;
      if (!available) return;
      const widths = Array.from(measure.children, element => element.getBoundingClientRect().width);
      const moreWidth = widths.pop() ?? 0;
      const gap = 8;
      const total = widths.reduce((sum, width) => sum + width, 0) + Math.max(0, widths.length - 1) * gap;
      if (widths.length <= 8 && total <= available) {
        setVisibleCount(widths.length);
        return;
      }
      let used = moreWidth;
      let count = 0;
      for (const width of widths.slice(0, 8)) {
        if (used + gap + width > available) break;
        used += gap + width;
        count += 1;
      }
      setVisibleCount(count);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(area);
    for (const child of measure.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ordered]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (moreRef.current?.open && event.target instanceof Node && !moreRef.current.contains(event.target)) {
        moreRef.current.open = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && moreRef.current?.open) {
        moreRef.current.open = false;
        moreRef.current.querySelector<HTMLElement>('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const styleFor = (category: string) => `${chipClass} ${seasonal.has(category) ? seasonalChipClass : regularChipClass}`;
  const extra = ordered.slice(visibleCount);
  return <nav ref={ref} aria-label="Quick collection links"
    className="sticky top-0 z-40 hidden h-14 shrink-0 border-b border-mustard/30 bg-cream/95 shadow-sm backdrop-blur-md lg:block">
    <div className="mx-auto flex h-full max-w-6xl items-center gap-2 px-4">
      <div ref={areaRef} className="flex min-w-0 flex-1 items-center gap-2">
        {ordered.slice(0, visibleCount).map(category => <a key={category} href={collectionPath(category)}
          className={`${styleFor(category)} focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cocoa`}>
          {category}
        </a>)}
        {extra.length > 0 && <details ref={moreRef} className="relative shrink-0">
          <summary aria-label="More collections" className={`${moreClass} gap-1 focus-visible:outline-2 focus-visible:outline-cocoa`}>
            More <span aria-hidden="true">▾</span>
          </summary>
          <div className="absolute right-0 top-full z-50 mt-2 max-h-[min(60vh,24rem)] min-w-56 overflow-y-auto rounded-xl border border-mustard/40 bg-white p-2 shadow-lg">
            {extra.map(category => <a key={category} href={collectionPath(category)}
              onClick={() => { if (moreRef.current) moreRef.current.open = false; }}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-cocoa hover:bg-cream-dark focus-visible:outline-2 focus-visible:outline-cocoa">
              {category}
            </a>)}
          </div>
        </details>}
      </div>
      <a href="/collections/" className="shrink-0 rounded-full px-2 py-2 text-sm font-semibold text-cocoa underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-cocoa">
        All collections
      </a>
    </div>
    <div ref={measureRef} aria-hidden="true" className="pointer-events-none invisible fixed left-0 top-0 flex w-max items-center gap-2">
      {ordered.map(category => <span key={category} className={styleFor(category)}>{category}</span>)}
      <span className={`${moreClass} gap-1`}>More <span>▾</span></span>
    </div>
  </nav>;
}
