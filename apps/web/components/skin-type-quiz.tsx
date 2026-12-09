'use client';

import {
  inferSkinType,
  QUIZ,
  SENSITIVITY_ISSUES,
  type QuizResult,
  type SkinType,
} from '@allergy-checker/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useProfile } from '../lib/profile';
import { combineSkinEvidence, issuesToApply, type SkinAnalysis } from '../lib/skin-analysis';
import { rednessLevel, shineLevel, type Level, type SkinHint } from '../lib/skin-hint';
import { SkinPhotoStep } from './skin-photo-step';
import { Explained } from './glossary-term';

const TYPE_BLURB: Record<SkinType, string> = {
  dry: 'Skin that runs short of oil and water, and tends to feel tight or flaky.',
  oily: 'Skin that makes plenty of oil, shiny across the face, with more visible pores.',
  combination: 'Oilier on the forehead, nose and chin, comfortable or drier elsewhere.',
  sensitive: 'Skin that reacts readily. The reactions you reported are listed below.',
  normal: 'Skin that is balanced: neither often tight nor often shiny.',
};

/** "Your skin type is oily", or "… is oily or combination" for a close call. */
export function resultSentence(choices: readonly SkinType[]): string {
  const [first, second] = choices;
  if (first === undefined) return 'Not enough to tell';
  return second === undefined
    ? `Your skin type is ${first}`
    : `Your skin type is ${first} or ${second}`;
}

const button =
  'inline-flex min-h-11 w-full items-center justify-center rounded-md px-5 py-2.5 text-sm disabled:opacity-40 sm:w-auto';
const primary = `${button} bg-ink text-shell`;
const secondary = `${button} border border-line hover:border-muted`;
const link = 'text-muted underline underline-offset-4 hover:text-ink';

function Issues({ issues }: { issues: QuizResult['issues'] }) {
  return (
    <div className="mt-4">
      <p className="text-xs font-medium tracking-widest text-muted uppercase">
        What your skin reacts to
      </p>
      <ul className="mt-2 space-y-2">
        {issues.map((issue) => (
          <li key={issue} className="text-sm leading-relaxed">
            <span className="font-medium">{SENSITIVITY_ISSUES[issue].label}.</span>{' '}
            <span className="text-muted">
              <Explained text={SENSITIVITY_ISSUES[issue].description} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const LEVEL_WORDS: Record<Level, string> = {
  none: 'None seen',
  slight: 'A little',
  clear: 'Clear',
};

/** What the camera measured, in words, with the share of skin it is based on. */
function PhotoReadout({ hint }: { hint: Extract<SkinHint, { status: 'ok' }> }) {
  const rows: [string, string, number][] = [
    ['Shine, forehead and nose', LEVEL_WORDS[shineLevel(hint.tZoneShine)], hint.tZoneShine],
    ['Shine, cheeks', LEVEL_WORDS[shineLevel(hint.cheekShine)], hint.cheekShine],
    ['Redness, cheeks', LEVEL_WORDS[rednessLevel(hint.cheekRedness)], hint.cheekRedness],
  ];
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="text-xs font-medium tracking-widest text-muted uppercase">
        What the photo measured
      </p>
      <dl className="mt-2 grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, level, share]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd>{level}</dd>
            <dd className="text-right text-muted tabular-nums">
              {Math.round(share * 100)}% of skin
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-relaxed">
        <Explained text={hint.summary} />
      </p>
    </div>
  );
}

function Outcome({
  quiz,
  analysis,
  hint,
  onUse,
  onAnswerQuestions,
}: {
  quiz: QuizResult;
  analysis: SkinAnalysis;
  hint: SkinHint | null;
  onUse: (type: SkinType | null, addRedness: boolean) => void;
  onAnswerQuestions: () => void;
}) {
  const [addRedness, setAddRedness] = useState(false);
  const heading = useRef<HTMLDivElement>(null);
  const { choices, notes, rednessSeen, offerRedness, photo } = analysis;
  const [first] = choices;
  const usedPhoto = photo !== 'none';

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div>
      <div ref={heading} tabIndex={-1} className="outline-none">
        {first === undefined ? (
          <>
            <p className="font-serif text-xl">Not enough to tell</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {usedPhoto
                ? 'Neither your answers nor the photo pointed to one skin type.'
                : 'Those answers did not point to one skin type.'}{' '}
              You can start again and answer more, or choose a type yourself.
            </p>
          </>
        ) : (
          <>
            <p className="text-xs font-medium tracking-widest text-muted uppercase">Your result</p>
            <p className="mt-2 font-serif text-2xl">{resultSentence(choices)}</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              <Explained text={TYPE_BLURB[first]} />
            </p>
            {first === 'sensitive' && quiz.baseType && (
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Underneath, your skin leans {quiz.baseType}.
              </p>
            )}
            {choices.length > 1 && (
              <p className="mt-2 text-sm leading-relaxed text-muted">
                This was a close call. Save the one that sounds more like you.
              </p>
            )}
          </>
        )}
      </div>

      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-4 text-sm">
        <dt className="text-muted">Answers</dt>
        <dd>
          {quiz.answered} of {QUIZ.length} questions
        </dd>
        <dt className="text-muted">Camera check</dt>
        <dd>{usedPhoto ? 'One photo, read on this device' : 'Not used'}</dd>
      </dl>
      {notes.map((note) => (
        <p key={note} className="mt-3 text-sm leading-relaxed">
          <Explained text={note} />
        </p>
      ))}

      {hint?.status === 'ok' && <PhotoReadout hint={hint} />}

      {quiz.issues.length > 0 && <Issues issues={quiz.issues} />}

      {rednessSeen && (
        <div className="mt-4 border-l-2 border-line pl-4">
          <p className="text-sm leading-relaxed">
            <Explained text="The cheeks looked redder than the rest of the face. A photo cannot say why, so patch-test new products first, and see a doctor if the redness lasts or is sore." />
          </p>
          {offerRedness && (
            <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                checked={addRedness}
                onChange={(e) => setAddRedness(e.target.checked)}
                className="mt-1 size-4 shrink-0"
              />
              <Explained text="My skin often reddens or flushes. Add it to what my skin reacts to." />
            </label>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {choices.map((choice, index) => (
          <button
            key={choice}
            type="button"
            onClick={() => onUse(choice, addRedness)}
            className={index === 0 ? primary : secondary}
          >
            {choices.length === 1 ? 'Save to my profile' : `Save ${choice} to my profile`}
          </button>
        ))}
        {first === undefined && (quiz.issues.length > 0 || addRedness) && (
          <button type="button" onClick={() => onUse(null, addRedness)} className={secondary}>
            Keep the reactions I reported
          </button>
        )}
      </div>
      {quiz.answered === 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-sm leading-relaxed">
            A photo shows one moment. Eight short questions about how your skin behaves through the
            day decide between these, and they also find out whether your skin is sensitive.
          </p>
          <button type="button" onClick={onAnswerQuestions} className={`mt-3 ${primary}`}>
            Answer the questions
          </button>
        </div>
      )}
      <p className="mt-4 text-xs leading-relaxed text-muted">
        This is cosmetic guidance from{' '}
        {quiz.answered === 0 ? 'one photo' : `your answers${usedPhoto ? ' and one photo' : ''}`},
        not a diagnosis. See a doctor for a skin condition.
      </p>
    </div>
  );
}

/**
 * "Find my skin type": the questions, then an optional camera check, then one result that
 * weighs the two. Everything is scored in this browser. The answers and the photo are never
 * kept or sent; only the result the person accepts is stored.
 */
export function SkinTypeQuiz({
  onClose,
  startWithCamera = false,
}: {
  onClose: () => void;
  /** Open on the camera check; the questions are one link away. */
  startWithCamera?: boolean;
}) {
  const [step, setStep] = useState(startWithCamera ? QUIZ.length : 0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [photoDone, setPhotoDone] = useState(false);
  const [hint, setHint] = useState<SkinHint | null>(null);
  /** The question to go back to from the camera check. */
  const [returnStep, setReturnStep] = useState(startWithCamera ? 0 : QUIZ.length - 1);
  const applyQuizResult = useProfile((state) => state.applyQuizResult);
  const heading = useRef<HTMLLegendElement>(null);
  const question = QUIZ[step];
  const result = useMemo(() => inferSkinType(answers), [answers]);
  const analysis = useMemo(() => combineSkinEvidence(result, hint), [result, hint]);
  const stage = question ? 'questions' : photoDone ? 'result' : 'photo';
  const quizStarted = Object.keys(answers).length > 0 || returnStep > 0;

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  function leaveQuestion(next: number) {
    if (next >= QUIZ.length) setReturnStep(step);
    setStep(next);
  }

  function choose(id: string, option: string) {
    setAnswers((current) => ({ ...current, [id]: option }));
  }

  function skip(id: string) {
    setAnswers((current) => Object.fromEntries(Object.entries(current).filter(([k]) => k !== id)));
    leaveQuestion(step + 1);
  }

  function retakePhoto() {
    setHint(null);
    setPhotoDone(false);
  }

  function startAgain() {
    retakePhoto();
    setStep(0);
  }

  function use(type: SkinType | null, addRedness: boolean) {
    applyQuizResult({
      skinType: type ?? useProfile.getState().skinType,
      issues: issuesToApply(result, addRedness),
    });
    onClose();
  }

  return (
    <section
      aria-label="Find my skin type"
      className="rounded-md border border-line bg-surface p-4 sm:p-6"
    >
      {stage === 'questions' && question && (
        <fieldset>
          <p className="text-xs text-muted">
            Step 1 of 2 · Question {step + 1} of {QUIZ.length}
          </p>
          <legend
            ref={heading}
            tabIndex={-1}
            className="mt-2 font-serif text-xl leading-snug outline-none"
          >
            <Explained text={question.prompt} />
          </legend>
          <div className="mt-4 space-y-2">
            {question.options.map((option) => (
              <label
                key={option.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-4 py-3 text-sm has-[:checked]:border-ink has-[:checked]:bg-shell"
              >
                <input
                  type="radio"
                  name={question.id}
                  value={option.id}
                  checked={answers[question.id] === option.id}
                  onChange={() => choose(question.id, option.id)}
                />
                <Explained text={option.label} />
              </label>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="min-h-11 rounded-md border border-line px-4 py-2 hover:border-muted"
              >
                Back
              </button>
            )}
            <button
              type="button"
              disabled={!answers[question.id]}
              onClick={() => leaveQuestion(step + 1)}
              className="min-h-11 rounded-md bg-ink px-5 py-2 text-shell disabled:opacity-40"
            >
              {step === QUIZ.length - 1
                ? photoDone
                  ? 'See my result'
                  : 'Next: camera check'
                : 'Next'}
            </button>
            <button type="button" onClick={() => skip(question.id)} className={link}>
              Skip
            </button>
            <button type="button" onClick={onClose} className={`ml-auto ${link}`}>
              Cancel
            </button>
          </div>
          <button
            type="button"
            onClick={() => leaveQuestion(QUIZ.length)}
            className={`mt-4 text-sm ${link}`}
          >
            {photoDone ? 'See my result now' : 'Go straight to the camera check'}
          </button>
        </fieldset>
      )}

      {stage === 'photo' && (
        <>
          <SkinPhotoStep
            onResult={(seen) => {
              setHint(seen);
              setPhotoDone(true);
            }}
            onSkip={() => {
              setHint(null);
              setPhotoDone(true);
            }}
          />
          <div className="mt-5 flex flex-wrap gap-4 text-sm">
            <button type="button" onClick={() => setStep(returnStep)} className={link}>
              {quizStarted ? 'Back to the questions' : 'Answer the questions as well'}
            </button>
            <button type="button" onClick={onClose} className={`ml-auto ${link}`}>
              Cancel
            </button>
          </div>
        </>
      )}

      {stage === 'result' && (
        <>
          <Outcome
            quiz={result}
            analysis={analysis}
            hint={hint}
            onUse={use}
            onAnswerQuestions={() => setStep(0)}
          />
          <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <button type="button" onClick={retakePhoto} className={link}>
              {hint ? 'Retake the photo' : 'Add a camera check'}
            </button>
            <button type="button" onClick={startAgain} className={link}>
              Start again
            </button>
            <button type="button" onClick={onClose} className={`ml-auto ${link}`}>
              Close
            </button>
          </div>
        </>
      )}
    </section>
  );
}
