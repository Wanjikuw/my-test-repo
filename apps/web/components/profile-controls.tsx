'use client';

import {
  SENSITIVITY_ISSUES,
  SensitivityIssue,
  type SkinType,
  type SunExposure,
} from '@allergy-checker/shared';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useProfile } from '../lib/profile';
import { AllergyPicker } from './allergy-picker';
import { Chip } from './chip';
import { ProfileSync } from './profile-sync';

// Only someone who asks for the questions downloads them.
const SkinTypeQuiz = dynamic(() => import('./skin-type-quiz').then((m) => m.SkinTypeQuiz), {
  ssr: false,
});

const SKIN_TYPES: SkinType[] = ['normal', 'dry', 'oily', 'combination', 'sensitive'];

const SUN_EXPOSURE: { value: SunExposure; label: string }[] = [
  { value: 'expected', label: 'Worn in daylight' },
  { value: 'avoided', label: 'Not worn in daylight' },
];

/**
 * Skin type, sun exposure and declared allergies.
 *
 * Every control can be left unset, and leaving sun exposure unset is not the same as
 * answering "no": rule 6 treats an unanswered question as exposure being possible, so
 * forgetting to ask cannot understate the risk. The wording says so rather than implying
 * a default.
 */
export function ProfileControls() {
  const {
    skinType,
    sensitivityIssues,
    sunExposure,
    setSkinType,
    toggleSensitivityIssue,
    setSunExposure,
  } = useProfile();
  const [quizOpen, setQuizOpen] = useState<'questions' | 'camera' | null>(null);

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="text-xs font-medium tracking-widest text-muted uppercase">
          Skin type
        </legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {SKIN_TYPES.map((type) => (
            <Chip
              key={type}
              selected={skinType === type}
              onClick={() => setSkinType(skinType === type ? null : type)}
            >
              {type}
            </Chip>
          ))}
        </div>
        {quizOpen === null && (
          <div className="mt-3">
            <div className="flex flex-col items-start gap-x-5 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={() => setQuizOpen('questions')}
                className="min-h-11 text-left text-sm text-muted underline underline-offset-4 hover:text-ink"
              >
                {skinType === null ? 'Not sure? Find my skin type' : 'Find my skin type again'}
              </button>
              <button
                type="button"
                onClick={() => setQuizOpen('camera')}
                className="min-h-11 text-left text-sm text-muted underline underline-offset-4 hover:text-ink"
              >
                Check my skin with the camera
              </button>
            </div>
            <p className="text-xs text-muted">
              Eight short questions and an optional camera check, weighed together. Nothing is sent
              or kept.
            </p>
          </div>
        )}
        {skinType === null && quizOpen === null && (
          <p className="mt-2 text-xs text-muted">
            Unanswered. Without a skin type, skin-specific warnings cannot be given.
          </p>
        )}
      </fieldset>

      {quizOpen !== null && (
        <SkinTypeQuiz startWithCamera={quizOpen === 'camera'} onClose={() => setQuizOpen(null)} />
      )}

      {(skinType === 'sensitive' || sensitivityIssues.length > 0) && (
        <fieldset>
          <legend className="text-xs font-medium tracking-widest text-muted uppercase">
            What your skin reacts to
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {SensitivityIssue.options.map((issue) => (
              <Chip
                key={issue}
                selected={sensitivityIssues.includes(issue)}
                onClick={() => toggleSensitivityIssue(issue)}
              >
                {SENSITIVITY_ISSUES[issue].label}
              </Chip>
            ))}
          </div>
          {sensitivityIssues.length === 0 && (
            <p className="mt-2 text-xs text-muted">
              Choose what applies so the result can point to the ingredients that matter to you.
            </p>
          )}
        </fieldset>
      )}

      <fieldset>
        <legend className="text-xs font-medium tracking-widest text-muted uppercase">
          Sun exposure
        </legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {SUN_EXPOSURE.map((option) => (
            <Chip
              key={option.value}
              selected={sunExposure === option.value}
              onClick={() => setSunExposure(sunExposure === option.value ? null : option.value)}
            >
              {option.label}
            </Chip>
          ))}
        </div>
        {sunExposure === null && (
          <p className="mt-2 text-xs text-muted">
            Unanswered. Ingredients that react to sunlight will be flagged rather than assumed safe.
          </p>
        )}
      </fieldset>

      <AllergyPicker />

      <ProfileSync />
    </div>
  );
}
