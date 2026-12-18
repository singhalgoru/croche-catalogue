import type { ReactNode } from 'react';

export default function OrdersPanelHeader({ title, description, expanded, controls, onToggle, actions }: {
  title: string;
  description: string;
  expanded: boolean;
  controls: string;
  onToggle: () => void;
  actions?: ReactNode;
}) {
  return <div className="flex items-center justify-between gap-3">
    <div className="min-w-0">
      <h2 className="font-heading text-2xl font-bold text-cocoa">{title}</h2>
      <p className="mt-1 text-sm text-cocoa/65">{description}</p>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      {actions}
      <button type="button" aria-label={title} aria-expanded={expanded} aria-controls={controls} onClick={onToggle}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-mustard/20 text-cocoa hover:bg-mustard/30">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          className={`h-5 w-5 transition-transform ${expanded ? 'rotate-180' : ''}`}>
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  </div>;
}
