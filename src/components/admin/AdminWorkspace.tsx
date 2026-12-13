import { useId, useState, type ReactNode } from 'react';

const sections = ['Products', 'Asset library', 'Orders', 'Customers', 'Customer Love', 'Artisans', 'Sales', 'Materials', 'Financial snapshots', 'Marketing', 'Settings'] as const;
type Section = typeof sections[number];

const sectionColors: Record<Section, string> = {
  Products: 'bg-amber-100 text-amber-950 hover:bg-amber-200',
  'Asset library': 'bg-violet-100 text-violet-950 hover:bg-violet-200',
  Orders: 'bg-sky-100 text-sky-950 hover:bg-sky-200',
  Customers: 'bg-emerald-100 text-emerald-950 hover:bg-emerald-200',
  'Customer Love': 'bg-rose-100 text-rose-950 hover:bg-rose-200',
  Artisans: 'bg-orange-100 text-orange-950 hover:bg-orange-200',
  Sales: 'bg-teal-100 text-teal-950 hover:bg-teal-200',
  Materials: 'bg-lime-100 text-lime-950 hover:bg-lime-200',
  'Financial snapshots': 'bg-indigo-100 text-indigo-950 hover:bg-indigo-200',
  Marketing: 'bg-pink-100 text-pink-950 hover:bg-pink-200',
  Settings: 'bg-slate-100 text-slate-950 hover:bg-slate-200',
};

export default function AdminWorkspace({ children, onSectionChange, initialSection = 'Products' }: {
  children: Record<Section, ReactNode>;
  onSectionChange?: (section: Section) => void;
  initialSection?: Section;
}) {
  const [active, setActive] = useState<Section>(initialSection);
  const id = useId();
  const changeSection = (section: Section) => {
    setActive(section);
    onSectionChange?.(section);
  };
  return <>
    <div className="sticky top-0 z-10 -mx-3 mb-4 bg-cream/95 px-3 py-2 backdrop-blur sm:hidden">
      <label htmlFor={`${id}-section`} className="block text-xs font-semibold uppercase tracking-wide text-cocoa/70">
        Jump to section
      </label>
      <div className="relative mt-1">
        <select id={`${id}-section`} aria-label="Jump to admin section" value={active}
          onChange={event => changeSection(event.target.value as Section)}
          className={`min-h-12 w-full appearance-none rounded-xl border border-cocoa/25 py-2 pl-3 pr-12 text-base font-semibold ${sectionColors[active]}`}>
          {sections.map(section => <option key={section} value={section}>{section}</option>)}
        </select>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"
          className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-cocoa">
          <path strokeLinecap="round" strokeLinejoin="round" d="m5 7.5 5 5 5-5" />
        </svg>
      </div>
    </div>
    <nav aria-label="Admin workspace" className="mb-4 hidden grid-cols-4 gap-2 rounded-2xl bg-white p-2 shadow-sm sm:grid lg:grid-cols-6 xl:grid-cols-11">
      {sections.map(section => <button key={section} type="button" aria-pressed={active === section}
        aria-controls={`${id}-${section}`} onClick={() => changeSection(section)}
        className={`min-h-11 rounded-xl px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa ${sectionColors[section]} ${active === section ? 'ring-2 ring-cocoa ring-inset' : ''}`}>
        {active === section && <span aria-hidden="true">✓ </span>}
        {section}
      </button>)}
    </nav>
    {sections.map(section => <section key={section} id={`${id}-${section}`} aria-label={`${section} workspace`}
      hidden={active !== section} className="space-y-4">
      {children[section]}
    </section>)}
  </>;
}
