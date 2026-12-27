import { useState } from 'preact/hooks';
import { GLOSSARY, type JargonTerm } from '../glossary';

/** Término técnico que se explica al tocarlo (funciona con teclado y sin pasar el cursor). */
export function Jargon({ term, children }: { term: JargonTerm; children?: preact.ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const id = `jargon-${term.replace(/\W+/g, '-')}`;
  return (
    <>
      <button
        type="button"
        class="jargon"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {children ?? term}
      </button>
      {open && (
        <span id={id} class="jargon-def" role="note">
          {GLOSSARY[term]}
        </span>
      )}
    </>
  );
}
