'use client';

import { useState } from 'react';
import { COMMON_ALLERGENS, isCustomAllergy } from '../lib/allergens';
import { useProfile } from '../lib/profile';
import { MAX_ALLERGY_CHARS } from '../lib/profile-sync';
import { Chip } from './chip';

type Answer = '' | 'yes' | 'no';

/**
 * "Do you have any allergies?", then, on yes, the common cosmetic allergens to pick from and
 * an "Other" box for anything else. Picks and typed entries are both stored as declared
 * allergies, so a label naming one is flagged whichever way it was entered.
 */
export function AllergyPicker() {
  const { declaredAllergies, addAllergy, removeAllergy } = useProfile();
  // Someone who has allergies listed has answered yes, including when the saved profile
  // finishes loading after the first render.
  const [picked, setAnswer] = useState<Answer>('');
  const answer: Answer = picked || (declaredAllergies.length > 0 ? 'yes' : '');
  const custom = declaredAllergies.filter(isCustomAllergy);
  const [otherOpen, setOtherOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const chosen = new Set(declaredAllergies.map((a) => a.toLowerCase()));

  function choose(next: Answer) {
    setAnswer(next);
    // "No" means none: anything listed before would otherwise still be flagged on labels.
    if (next === 'no') {
      for (const name of declaredAllergies) removeAllergy(name);
      setOtherOpen(false);
      setDraft('');
    }
  }

  function toggle(name: string) {
    if (chosen.has(name.toLowerCase())) removeAllergy(name);
    else addAllergy(name);
  }

  function submitOther() {
    const text = draft.trim();
    if (!text) return;
    addAllergy(text);
    setDraft('');
  }

  return (
    <fieldset>
      <legend className="text-xs font-medium tracking-widest text-muted uppercase">
        Known allergies
      </legend>

      <label className="mt-3 block text-sm">
        Do you have any allergies to skin or hair products?
        <select
          value={answer}
          onChange={(e) => choose(e.target.value as Answer)}
          className="mt-2 block min-h-11 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-ink sm:w-64"
        >
          <option value="" disabled>
            Choose an answer
          </option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>

      {answer === '' && (
        <p className="mt-2 text-xs text-muted">
          Unanswered. Allergies you add here are flagged whenever a label names them.
        </p>
      )}

      {answer === 'yes' && (
        <div className="mt-4">
          <p className="text-sm">Choose everything you react to.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {COMMON_ALLERGENS.map((allergen) => (
              <Chip
                key={allergen.name}
                selected={chosen.has(allergen.name.toLowerCase())}
                onClick={() => toggle(allergen.name)}
              >
                {allergen.label}
              </Chip>
            ))}
            <Chip selected={otherOpen || custom.length > 0} onClick={() => setOtherOpen((o) => !o)}>
              Other
            </Chip>
          </div>

          {(otherOpen || custom.length > 0) && (
            <div className="mt-4">
              <label htmlFor="allergy-other" className="block text-sm">
                Describe the allergy, or type the exact ingredient
              </label>
              <p className="mt-1 text-xs text-muted">
                An exact ingredient name, as printed on a label, is flagged whenever it appears. A
                description is kept for your own reference, but cannot be matched to a label.
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="allergy-other"
                  value={draft}
                  maxLength={MAX_ALLERGY_CHARS}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitOther();
                    }
                  }}
                  placeholder="For example: Tea tree oil, or itching from hair dye"
                  className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
                />
                <button
                  type="button"
                  onClick={submitOther}
                  disabled={!draft.trim()}
                  className="min-h-11 rounded-md border border-line px-4 py-2 text-sm hover:border-muted disabled:opacity-40"
                >
                  Add
                </button>
              </div>

              {custom.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {custom.map((name) => (
                    <li key={name}>
                      <button
                        type="button"
                        onClick={() => removeAllergy(name)}
                        className="rounded-full border border-avoid/30 bg-avoid-wash px-3 py-1.5 text-sm text-avoid"
                      >
                        {name} <span aria-hidden>&times;</span>
                        <span className="sr-only">Remove</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {declaredAllergies.length === 0 && (
            <p className="mt-3 text-xs text-muted">
              Nothing chosen yet. Pick from the list or add your own under Other.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
