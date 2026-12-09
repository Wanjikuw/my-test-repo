'use client';

import { useId, useState } from 'react';
import { splitGlossaryTerms, type GlossaryEntry } from '../lib/glossary';

/**
 * A word with its plain-language definition, shown on hover, on keyboard focus, and on tap
 * for touch screens, which have no hover. It is a focusable span rather than a button so it
 * can sit inside a label or a legend: a tap is kept from also ticking the label's control.
 */
export function Term({ entry, children }: { entry: GlossaryEntry; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <span className="group relative inline">
      <span
        tabIndex={0}
        aria-describedby={id}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
        }}
        onBlur={() => setOpen(false)}
        className="cursor-help underline decoration-muted decoration-dotted underline-offset-4 outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ink/30"
      >
        {children}
      </span>
      <span
        role="tooltip"
        id={id}
        className={`pointer-events-none absolute top-full left-1/2 z-30 mt-1.5 w-64 max-w-[80vw] -translate-x-1/2 rounded-md bg-ink px-3 py-2 text-left font-sans text-xs leading-relaxed font-normal tracking-normal text-shell normal-case shadow-sm group-hover:visible group-focus-within:visible ${
          open ? 'visible' : 'invisible'
        }`}
      >
        {entry.definition}
      </span>
    </span>
  );
}

/** Renders text with every glossary word in it explained on hover or tap. */
export function Explained({ text }: { text: string }) {
  return (
    <>
      {splitGlossaryTerms(text).map((segment, i) =>
        typeof segment === 'string' ? (
          segment
        ) : (
          <Term key={i} entry={segment.entry}>
            {segment.text}
          </Term>
        ),
      )}
    </>
  );
}
