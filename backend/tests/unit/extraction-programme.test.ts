import { describe, expect, it } from 'vitest';
import { findProgrammeName, suggestProgramme } from '../../src/features/extraction/programme.js';

describe('the suggested programme', () => {
  it.each([
    [
      'education',
      'Reading buddies for primary schools',
      'Trained volunteers read with pupils twice a week.',
    ],
    ['education', 'After-school coding club', 'Free sessions for 60 children.'],
    ['health', 'Peer support café for people in recovery', 'Open every day of the week.'],
    ['environment', 'Pollinator corridors in town parks', 'New hives and wildflower strips.'],
    ['arts_culture', 'Harbour voices', 'A theatre play with songs, and an exhibition.'],
    ['community', 'A warm welcome', 'Hot meals for neighbours who live alone or in poverty.'],
  ])('is %s for "%s"', (programme, title, text) => {
    const suggestion = suggestProgramme(title, text);

    expect(suggestion).toMatchObject({ value: programme, warning: null });
    expect(suggestion.certainty).toBeGreaterThan(0.3);
    expect(suggestion.certainty).toBeLessThanOrEqual(0.8);
  });

  it('shows the words that led to it', () => {
    expect(suggestProgramme('Coding club', 'Pupils learn. Every pupil gets a book.').text).toBe(
      'coding, pupils, pupil, book',
    );
  });

  it('only counts whole words', () => {
    // "art" is in "start", "bee" in "been" and "tree" in "street".
    const suggestion = suggestProgramme('A fresh start', 'It has been on this street.');

    expect(suggestion.value).toBe('other');
  });

  it('ignores what every form mentions', () => {
    expect(suggestProgramme('', 'Attach your health and safety policy.').value).toBe('other');
    expect(suggestProgramme('', 'Write to info@art-school.example').value).toBe('other');
  });

  it('is "other" if nothing or too much fits', () => {
    expect(suggestProgramme('Phase two', '')).toMatchObject({
      value: 'other',
      certainty: 0.1,
      warning: 'No word in the PDF points to a programme.',
    });
    expect(suggestProgramme('Schools and hospitals', '')).toMatchObject({
      value: 'other',
      certainty: 0.2,
      warning: 'The project fits more than one programme equally well.',
    });
  });
});

describe('a programme that the form names', () => {
  it.each([
    ['Education', 'education'],
    ['Health & wellbeing', 'health'],
    ['Arts and culture', 'arts_culture'],
    ['ENVIRONMENT', 'environment'],
    ['Other', 'other'],
  ])('is recognised: %s', (text, programme) => {
    expect(findProgrammeName(text)).toMatchObject({ value: programme, certainty: 1 });
  });

  it.each(['Education and health', 'Small grants 2027'])('is not guessed from "%s"', (text) => {
    expect(findProgrammeName(text)).toBeUndefined();
  });
});
