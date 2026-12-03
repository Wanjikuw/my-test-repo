/**
 * Weighs the questionnaire against the optional camera check and produces one result.
 *
 * The answers lead. A person knows how their skin behaves across a day and a season; one photo
 * sees a single moment under one light. So the photo can confirm the answers, break a close
 * call between two types, or be shown as a disagreement for the person to settle. It never
 * overrides a clear answer on its own, it cannot judge sensitivity, and redness it sees is
 * only offered as something the person may add, never added for them.
 */
import { SensitivityIssue, type QuizResult, type SkinType } from '@allergy-checker/shared';
import type { SkinHint } from './skin-hint';

export type PhotoBearing =
  /** No photo was taken, or it could not be read. */
  | 'none'
  /** The photo is the only evidence; the answers pointed nowhere. */
  | 'only'
  | 'agrees'
  /** The answers were a close call and the photo decided the order. */
  | 'tips'
  | 'differs'
  /** Sensitivity is a matter of reactions, which a photo cannot show. */
  | 'not-applicable';

export interface SkinAnalysis {
  /** Offered in order; the first is the suggestion. Empty when nothing points anywhere. */
  choices: SkinType[];
  photo: PhotoBearing;
  /** Plain sentences explaining how the two sources were weighed. */
  notes: string[];
  rednessSeen: boolean;
  /** The photo saw redness and the person did not report it, so they may want to add it. */
  offerRedness: boolean;
}

function quizChoices(quiz: QuizResult): SkinType[] {
  if (quiz.skinType === null) return [];
  return quiz.confidence === 'close' && quiz.runnerUp
    ? [quiz.skinType, quiz.runnerUp]
    : [quiz.skinType];
}

const SHINY: ReadonlySet<SkinType> = new Set(['oily', 'combination']);

export function combineSkinEvidence(quiz: QuizResult, photo: SkinHint | null): SkinAnalysis {
  const fromAnswers = quizChoices(quiz);
  const usable = photo?.status === 'ok' ? photo : null;
  const rednessSeen = usable?.rednessSeen ?? false;
  const base = {
    rednessSeen,
    offerRedness: rednessSeen && !quiz.issues.includes('redness'),
  };

  if (!usable) return { ...base, choices: fromAnswers, photo: 'none', notes: [] };

  const seen = usable.skinType;
  const [first, second] = fromAnswers;

  if (first === 'sensitive') {
    return {
      ...base,
      choices: fromAnswers,
      photo: 'not-applicable',
      notes: ['A photo cannot show how skin reacts, so your answers decide this.'],
    };
  }

  if (first === undefined) {
    return seen
      ? {
          ...base,
          choices: [seen],
          photo: 'only',
          notes: [
            `Only the photo pointed to a type: ${seen}. It is a rough guide, so check it against how your skin usually feels.`,
          ],
        }
      : {
          ...base,
          choices: [],
          photo: 'only',
          notes: ['The photo showed no clear shine, and a photo cannot tell dry skin from normal.'],
        };
  }

  if (seen === null) {
    return SHINY.has(first)
      ? {
          ...base,
          choices: fromAnswers,
          photo: 'differs',
          notes: [
            `Your answers point to ${first}, but the photo showed no clear shine. Shine builds through the day and washing removes it, so your answers lead.`,
          ],
        }
      : {
          ...base,
          choices: fromAnswers,
          photo: 'agrees',
          notes: ['The photo showed no clear shine, which is consistent with your answers.'],
        };
  }

  if (first === seen) {
    return {
      ...base,
      choices: fromAnswers,
      photo: 'agrees',
      notes: ['The photo agrees with your answers.'],
    };
  }

  if (second === seen) {
    return {
      ...base,
      choices: [seen, first],
      photo: 'tips',
      notes: [`Your answers were a close call, and the photo points to ${seen}.`],
    };
  }

  return {
    ...base,
    choices: [...fromAnswers, seen],
    photo: 'differs',
    notes: [
      `Your answers point to ${first}, the photo to ${seen}. Light, heat and products change how shiny skin looks, so choose the one that matches how your skin usually feels.`,
    ],
  };
}

/** The reactions to store: what the answers reported, plus redness if the person chose to add it. */
export function issuesToApply(quiz: QuizResult, addRedness: boolean): SensitivityIssue[] {
  const chosen = new Set<SensitivityIssue>(quiz.issues);
  if (addRedness) chosen.add('redness');
  return SensitivityIssue.options.filter((issue) => chosen.has(issue));
}
