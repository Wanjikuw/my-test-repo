import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProfileControls } from './profile-controls';
import { resultSentence, SkinTypeQuiz } from './skin-type-quiz';
import { ProfileSync } from './profile-sync';

describe('resultSentence', () => {
  it.each(['normal', 'dry', 'oily', 'combination', 'sensitive'] as const)(
    'states a single result as "Your skin type is %s"',
    (type) => {
      expect(resultSentence([type])).toBe(`Your skin type is ${type}`);
    },
  );

  it('names both types on a close call', () => {
    expect(resultSentence(['oily', 'combination'])).toBe('Your skin type is oily or combination');
  });
});

describe('skin type quiz', () => {
  it('opens on the first question with every option as a radio button', () => {
    const html = renderToStaticMarkup(<SkinTypeQuiz onClose={() => {}} />);
    expect(html).toContain('Question 1 of 8');
    expect(html).toContain('type="radio"');
    expect(html).toContain('Tight or rough');
    expect(html).toContain('disabled');
    expect(html).toContain('Skip');
    expect(html).not.toContain('Back');
  });

  it('offers the camera check as a second, optional step', () => {
    const html = renderToStaticMarkup(<SkinTypeQuiz onClose={() => {}} />);
    expect(html).toContain('Step 1 of 2');
    expect(html).toContain('Go straight to the camera check');
  });

  it('can open on the camera check, with the questions one link away', () => {
    const html = renderToStaticMarkup(<SkinTypeQuiz onClose={() => {}} startWithCamera />);
    expect(html).toContain('Use the camera');
    expect(html).toContain('Choose a photo');
    expect(html).toContain('Answer the questions as well');
    expect(html).not.toContain('type="radio"');
  });
});

describe('profile controls', () => {
  it('offers the quiz and says what an unset skin type costs', () => {
    const html = renderToStaticMarkup(<ProfileControls />);
    expect(html).toContain('Not sure? Find my skin type');
    expect(html).toContain('Check my skin with the camera');
    expect(html).toContain('optional camera check');
    expect(html).toContain('skin-specific warnings cannot be given');
  });

  it('does not ask what the skin reacts to before there is anything to say', () => {
    expect(renderToStaticMarkup(<ProfileControls />)).not.toContain('What your skin reacts to');
  });

  it('asks yes or no about allergies before showing the list', () => {
    const html = renderToStaticMarkup(<ProfileControls />);
    expect(html).toContain('Do you have any allergies to skin or hair products?');
    expect(html).toContain('<option value="yes">Yes</option>');
    expect(html).toContain('<option value="no">No</option>');
    expect(html).not.toContain('Balsam of Peru');
  });
});

describe('account sync panel', () => {
  it('draws nothing until a session is known, so a guest never sees it', () => {
    expect(renderToStaticMarkup(<ProfileSync />)).toBe('');
  });
});
