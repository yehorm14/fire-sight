/** The three questions the site is arranged by (ADR-017): the groups of the menu, and the ways into them from the first screen. `short` is the name of its tab on a phone. */
export const QUESTIONS = [
  { id: 'likely', name: 'Where are fires likely?', short: 'Fire risk' },
  { id: 'there', name: 'What is there?', short: 'What’s there' },
  { id: 'comes', name: 'Who comes, and how fast?', short: 'Engines' },
];

/** Those that have something under them: without a map only what is recorded for Glasgow can be shown. */
export const questionsFor = ({ usable, inGlasgow }) => QUESTIONS.filter(({ id }) => ({ likely: true, there: usable || inGlasgow, comes: usable })[id]);

/** The id of a question's group in the menu. */
export const groupId = (id) => `city-question-${id}`;
