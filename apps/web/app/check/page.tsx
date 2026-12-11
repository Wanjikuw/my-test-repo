'use client';

import type { AnalyzeResponse } from '@allergy-checker/shared';
import { issueNotes, SENSITIVITY_ISSUES } from '@allergy-checker/shared';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { analyze, ApiError } from '../../lib/api';
import { annotate } from '../../lib/annotate';
import { addIngredient } from '../../lib/label';
import { reportLink } from '../../lib/report';
import { useHistory } from '../../lib/history';
import { HistoryList } from '../../components/history-list';
import { useProfile } from '../../lib/profile';
import { ProfileControls } from '../../components/profile-controls';
import { Verdict } from '../../components/verdict';
import { IngredientRow } from '../../components/ingredient-row';
import { Explained } from '../../components/glossary-term';
import { LabelCapture } from '../../components/label-capture';
import { BarcodeLookup, type FoundProduct } from '../../components/barcode-lookup';
import { checkedFor } from '../../lib/checked-for';
import { IngredientSearch } from '../../components/ingredient-search';

function listed(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export default function CheckPage() {
  const { skinType, sensitivityIssues, sunExposure, declaredAllergies } = useProfile();
  const [label, setLabel] = useState('');
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The API turned the visitor away because their sign-in has lapsed. Said apart from other
  // failures, because the remedy is different, and offered as a link rather than a redirect
  // so what they pasted is still on the page when they come back to it.
  const [signedOut, setSignedOut] = useState(false);
  const [pending, setPending] = useState(false);
  // The name of a pick already on the label, so refusing it is visible rather than silent.
  const [duplicate, setDuplicate] = useState<string | null>(null);
  // Set once a check has been waiting long enough that the reason is worth giving.
  const [slow, setSlow] = useState(false);
  // The product the last check came from, while the text checked is still its list.
  const [product, setProduct] = useState<FoundProduct | null>(null);
  const [checked, setChecked] = useState<string | null>(null);
  const resultRef = useRef<HTMLElement>(null);
  const record = useHistory((s) => s.record);

  // The result lands below a long form, which on a phone is off screen.
  useEffect(() => {
    const section = resultRef.current;
    if (!result || !section) return;
    section.scrollIntoView({ block: 'start' });
    section.focus({ preventScroll: true });
  }, [result]);

  function addPicked(inciName: string) {
    const outcome = addIngredient(label, inciName);
    setLabel(outcome.label);
    setDuplicate(outcome.added ? null : inciName);
  }

  async function check(text: string) {
    setPending(true);
    setSlow(false);
    setError(null);
    setSignedOut(false);
    try {
      const analysed = await analyze(
        { label: text, skinType, sunExposure, declaredAllergies },
        { onSlow: () => setSlow(true) },
      );
      setResult(analysed);
      setChecked(text);
      record({
        at: new Date().toISOString(),
        label: text,
        tier: analysed.tier,
        identified: analysed.coverage.identified,
        total: analysed.coverage.total,
      });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Something went wrong.');
      setSignedOut(cause instanceof ApiError && cause.status === 401);
      setResult(null);
    } finally {
      setPending(false);
      setSlow(false);
    }
  }

  const names = result ? annotate(result) : [];
  const fromProduct = product && checked === product.ingredientsText ? product : null;
  const unresolved = result?.profile.unresolvedAllergies ?? [];
  const notes = result ? issueNotes(result.matched, sensitivityIssues) : [];
  const report = result
    ? reportLink(
        process.env.NEXT_PUBLIC_REPORT_EMAIL,
        result,
        names.map((n) => n.printed),
      )
    : null;

  return (
    <main className="mx-auto max-w-3xl px-5 py-10 sm:py-16">
      <h1 className="font-serif text-3xl">Check a label</h1>
      <p className="mt-2 text-muted">
        Paste the ingredient list exactly as it is printed on the packaging, or read it with the
        camera.
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void check(label);
        }}
        className="mt-8 space-y-6"
      >
        <ProfileControls />

        <div>
          <label
            htmlFor="label"
            className="text-xs font-medium tracking-widest text-muted uppercase"
          >
            Ingredient list
          </label>
          <textarea
            id="label"
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              setDuplicate(null);
            }}
            rows={6}
            placeholder="Aqua, Glycerin, Linalool, Limonene…"
            className="label-quote mt-3 w-full rounded-md border border-line bg-surface p-4 text-sm outline-none focus:border-ink"
          />
          <div className="mt-3">
            <LabelCapture onText={setLabel} />
          </div>
          <div className="mt-4">
            <BarcodeLookup
              onProduct={(found) => {
                setLabel(found.ingredientsText);
                setDuplicate(null);
                setProduct(found);
                void check(found.ingredientsText);
              }}
            />
          </div>
        </div>

        <div>
          <IngredientSearch onSelect={addPicked} />
          {duplicate && (
            <p className="mt-2 text-xs text-muted">{duplicate} is already on this label.</p>
          )}
        </div>

        <button
          type="submit"
          disabled={pending || label.trim().length === 0}
          className="rounded-md bg-ink px-6 py-3 text-sm text-shell disabled:opacity-40"
        >
          {pending ? 'Checking…' : 'Check this label'}
        </button>

        {pending && slow && (
          <p role="status" className="text-sm leading-relaxed text-muted">
            The service is waking up. It sleeps when it has not been used for a while, and the first
            check can take up to a minute.
          </p>
        )}
      </form>

      {error && (
        <div className="mt-6 rounded-md border border-avoid/30 bg-avoid-wash p-4 text-sm text-avoid">
          <p role="alert">{error}</p>
          {signedOut && (
            <p className="mt-2">
              <Link href="/login?next=%2Fcheck" className="underline underline-offset-4">
                Sign in again
              </Link>
            </p>
          )}
        </div>
      )}

      <HistoryList onPick={setLabel} />

      {result && (
        <section ref={resultRef} tabIndex={-1} aria-label="Result" className="mt-12 outline-none">
          {fromProduct && (
            <div className="mb-4">
              <p className="text-xs font-medium tracking-widest text-muted uppercase">Product</p>
              <p className="mt-1 font-serif text-2xl break-words">{fromProduct.title}</p>
              <p className="text-xs text-muted tabular-nums">Barcode {fromProduct.barcode}</p>
            </div>
          )}
          <p className="mb-4 text-sm leading-relaxed text-muted">
            {checkedFor(result.profile, declaredAllergies.length)}
          </p>
          <Verdict
            result={result}
            flagged={names.filter((n) => n.annotation === 'flagged').map((n) => n.printed)}
          />

          {notes.length > 0 && (
            <section
              aria-label="What this label means for your skin"
              className="mt-4 rounded-md border border-line bg-surface p-4 text-sm leading-relaxed"
            >
              <h2 className="font-medium">What this label means for your skin</h2>
              <ul className="mt-2 space-y-2">
                {notes.map((note) => (
                  <li key={note.issue}>
                    <span className="font-medium">{SENSITIVITY_ISSUES[note.issue].label}:</span>{' '}
                    <span className="text-muted">
                      {listed(note.ingredients)} on this label{' '}
                      {note.ingredients.length === 1 ? 'is' : 'are'} the kind of ingredient that can
                      set this off.
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">
                <Explained text="Redness and reactions have many causes, and Angalia cannot tell which ingredient is responsible. Patch-test a new product on a small area first, and see a doctor if a reaction lasts." />
              </p>
            </section>
          )}

          {unresolved.length > 0 && (
            <p className="mt-4 rounded-md border border-line bg-unread-wash p-4 text-sm leading-relaxed text-unread">
              {listed(unresolved)} {unresolved.length === 1 ? 'is' : 'are'} on your allergy list but
              not in the reference data, so {unresolved.length === 1 ? 'it' : 'they'} could not be
              matched against this label. Declare the INCI name printed on packaging instead.
            </p>
          )}

          <h2 className="mt-10 font-serif text-2xl">The label, as read</h2>
          <p className="mt-1 text-sm text-muted">
            In the order printed. Checked against {result.corpus.ingredientCount.toLocaleString()}{' '}
            reference ingredients.
          </p>
          <ul className="mt-5 divide-y divide-line">
            {names.map((name) => (
              <IngredientRow key={`${name.position}-${name.printed}`} name={name} />
            ))}
          </ul>

          {report && (
            <p className="mt-6 text-sm text-muted">
              Does this look wrong?{' '}
              <a href={report} className="underline underline-offset-4 hover:text-ink">
                Report a problem
              </a>
            </p>
          )}
        </section>
      )}
    </main>
  );
}
