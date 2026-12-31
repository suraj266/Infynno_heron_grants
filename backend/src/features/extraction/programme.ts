import type { Programme } from '@heron/shared';
import type { FoundValue } from './parsers/found-value.js';

/** The words that are typical for the projects of one programme. */
interface Keywords {
  programme: Programme;
  /** The name of the programme, for forms that ask for it. */
  name: RegExp;
  /** Nearly always mean this programme. */
  strong: RegExp;
  /** Fit this programme, but are used in others too. */
  weak: RegExp;
}

const KEYWORDS: readonly Keywords[] = [
  {
    programme: 'education',
    name: /\beducation(?:al)?\b/i,
    strong: words(`school* after-school pupil* student* teach* learner* learning educat* classroom*
      literacy numeracy read reading reader* phonics coding robotics homework tutor* curriculum maths
      stem universit* college* scholarship* apprentice* nursery preschool lesson* exam* gcse*`),
    weak: words(`book* library libraries skill* training workshop* mentor* science language* child*
      computer* digital employab*`),
  },
  {
    programme: 'health',
    name: /\bhealth\b/i,
    strong:
      words(`health* wellbeing well-being mental recovery recovering addict* patient* hospital*
      hospice* therap* counselling counsellor* dementia disabilit* disabled cancer medical clinic*
      suicid* bereave* autis* depress* anxiety diabet* rehabilitat* illness* disease* stroke
      palliative carer* nurse* nutrition obesity midwi* maternity`),
    weak: words(`support* peer care exercise* fitness sport* active drug* alcohol pain walking
      swimming respite`),
  },
  {
    programme: 'environment',
    name: /\benvironment(?:al)?\b/i,
    strong: words(`environment* climate carbon wildlife wildflower* pollinat* bee bees beekeep*
      hive* tree* woodland* forest* nature biodivers* recycl* habitat* conservation sustainab*
      solar renewable* compost* pollution ecolog* rewild* meadow* wetland* hedgerow* species
      emission* insulation`),
    weak: words(`park parks garden* plant* river rivers green energy litter waste corridor* coast*
      beach* flood* allotment* outdoor* water reus* repair*`),
  },
  {
    programme: 'arts_culture',
    name: /\barts?\b|\bcultur(?:e|al)\b/i,
    strong: words(`art arts artist* cultur* music* theatre* theater* drama danc* museum* galler*
      exhibition* festival* choir* orchestra* paint* heritage poet* film* photograph* sculpt* opera
      mural* singing singer* concert* playwright* ceramic* pottery storytell* archive*`),
    weak: words(`creativ* craft* perform* stage histor* writing design band sing cinema
      instrument*`),
  },
  {
    programme: 'community',
    name: /\bcommunity\b/i,
    strong: words(`communit* neighbour* neighbor* foodbank* food-bank* homeless* refugee* asylum
      isolat* lonel* befriend* poverty debt inclusion village* residents lunch* playground* hardship
      eviction* newcomer* migrant*`),
    weak: words(`food housing older elderly famil* youth hall advice volunteer* social local meal*
      warm together kitchen* centre women`),
  },
];

const STRONG = 2;
const WEAK = 1;

/** The title says more about a project than any sentence of its summary. */
const TITLE_FACTOR = 2;

/** A word that is repeated on every page says no more than one that is used twice. */
const MAX_COUNT = 2;

/** The summary comes early. Later pages are about budgets, policies and people. */
const SUMMARY_LENGTH = 5_000;

/** Two clear words in the title, or five in the summary, are enough to be as sure as we can be. */
const FULL_SCORE = 10;

/** Words only hint at what a project is about, so a suggestion is never certain. */
const HIGHEST_CERTAINTY = 0.8;
const TIED = 0.2;
const NOTHING_FOUND = 0.1;

/** Every form mentions this policy. Addresses contain words that say nothing about the project. */
const NOT_ABOUT_THE_PROJECT =
  /\bhealth (?:and|&) safety\b|(?<!\S)\S{1,64}@\S+|\b(?:https?:|www\.)\S+/gi;

/** Reads the programme that the form itself names. "Education and health" could be either. */
export function findProgrammeName(text: string): FoundValue<Programme> | undefined {
  const named = KEYWORDS.filter(({ name }) => name.test(text));
  const [first] = named;
  const isOther = /^\s*other\b/i.test(text);
  if (named.length !== (isOther ? 0 : 1)) return undefined;
  return { value: first?.programme ?? 'other', certainty: 1, warning: null, index: 0, text };
}

/** Suggests a programme by typical words. `text` is the PDF without the applicant's name. */
export function suggestProgramme(title: string, text: string): FoundValue<Programme> {
  const summary = text.slice(0, SUMMARY_LENGTH).replaceAll(NOT_ABOUT_THE_PROJECT, ' ');
  const [best, second] = KEYWORDS.map((keywords) => scoreProgramme(keywords, title, summary)).sort(
    (a, b) => b.score - a.score,
  );
  if (!best || !second || best.score === 0) {
    return uncertain(NOTHING_FOUND, 'No word in the PDF points to a programme.');
  }
  if (best.score === second.score) {
    return uncertain(TIED, 'The project fits more than one programme equally well.');
  }
  const amount = Math.min(1, best.score / FULL_SCORE);
  const lead = (best.score - second.score) / best.score;
  return {
    value: best.programme,
    certainty: HIGHEST_CERTAINTY * amount * (0.5 + 0.5 * lead),
    warning: null,
    index: 0,
    text: best.words.join(', '),
  };
}

function uncertain(certainty: number, warning: string): FoundValue<Programme> {
  return { value: 'other', certainty, warning, index: 0, text: '' };
}

function scoreProgramme({ programme, strong, weak }: Keywords, title: string, summary: string) {
  const inTitle = countWords(strong, title, STRONG).concat(countWords(weak, title, WEAK));
  const inSummary = countWords(strong, summary, STRONG).concat(countWords(weak, summary, WEAK));
  const score = TITLE_FACTOR * total(inTitle) + total(inSummary);
  const found = [...inTitle, ...inSummary].map(({ word }) => word);
  return { programme, score, words: [...new Set(found)] };
}

/** Each different word that the pattern finds, with the points for it. */
function countWords(pattern: RegExp, text: string, points: number) {
  const counts = new Map<string, number>();
  for (const [match] of text.matchAll(pattern)) {
    const word = match.toLowerCase();
    counts.set(word, Math.min(MAX_COUNT, (counts.get(word) ?? 0) + 1));
  }
  return [...counts].map(([word, count]) => ({ word, points: count * points }));
}

function total(found: { points: number }[]): number {
  return found.reduce((sum, { points }) => sum + points, 0);
}

/** Matches whole words. A star stands for any ending, so "school*" also finds "schools". */
function words(list: string): RegExp {
  const alternatives = list
    .trim()
    .split(/\s+/)
    .join('|')
    .replaceAll('*', String.raw`\p{L}*`);
  return new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${alternatives})(?![\p{L}\p{N}])`, 'giu');
}
