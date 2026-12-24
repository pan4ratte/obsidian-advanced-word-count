// The two long demo notes. Only their counts are in a shot, never the text, so they are put together from a few
// sentences: the same on every run, and none of it private. See docs/SCREENSHOTS.md.

const SENTENCES = [
  'Twice a day the sea climbs the shore and lets go of it again.',
  'The Moon does most of the work, although the Sun, the coast and the rotation of the Earth all have their say.',
  'Harbour records kept over two centuries let us follow the slow drift of the high-water mark.',
  'The difference between the two pulls falls off with the cube of the distance.',
  'A narrowing bay gathers the wave and raises it far above the range of the open ocean.',
  'Early tide tables were guarded by the families who computed them and sold to captains by the season.',
  'At new and full moon both bodies pull along one line, and the range grows.',
  'What the observer on the pier calls slack water is only the moment when two currents cancel out.',
  'None of the surviving instruments agrees with the others to better than a few minutes.',
  'The method was simple enough to be taught in a week and accurate enough to be trusted for a year.',
];

/** Some sentences in a row, starting from the `n`-th. */
const prose = (n, count) => Array.from({ length: count }, (_, i) => SENTENCES[(n * 3 + i * 7) % SENTENCES.length]).join(' ');

/** A thesis: some 41,000 words, with citations and links to other notes. */
export function dissertation() {
  const parts = ['# The Tide Tables of the Northern Harbours'];
  for (let n = 0; n < 420; n++) {
    if (n % 30 === 0) parts.push(`## Chapter ${n / 30 + 1}`);
    const link = n % 2 === 0 ? ' See also [[Harbour records]].' : '';
    parts.push(`${prose(n, 6)} [@author${n % 97}]${link}`);
  }
  return parts.join('\n\n');
}

/** A long Telegram post: under the limits of its preset, with a few links, footnotes and pictures. */
export function telegramPost() {
  const parts = [];
  for (let n = 0; n < 62; n++) {
    const link = n % 12 === 5 ? ' [Read the tables](https://example.com/tides).' : '';
    const footnote = n % 8 === 3 ? `[^${(n - 3) / 8 + 1}]` : '';
    parts.push(`${prose(n, 3)}${link}${footnote}`);
    if (n % 20 === 10) parts.push(`![[Chart ${(n - 10) / 20 + 1}.png]]`);
  }
  for (let n = 1; n <= 8; n++) parts.push(`[^${n}]: ${SENTENCES[n]}`);
  return parts.join('\n\n');
}
