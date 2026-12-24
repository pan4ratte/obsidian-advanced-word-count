// The demo vault the README screenshots are taken in, written afresh on every run. See docs/SCREENSHOTS.md.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dissertation, telegramPost } from './texts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(HERE, '..', '..');

/** What the shots rely on finding in the vault. Presets are named by id. */
export const DEMO = {
  note: 'Why the Tides Turn.md',
  canvas: 'Tides.canvas',
  dissertation: 'Dissertation.md',
  post: 'Telegram post.md',
  presets: { telegram: 'telegram', dissertation: 'dissertation', limits: 'limits', canvas: 'canvas' },
};

const VAULT = process.env.ADVANCED_WORD_COUNT_DEMO_VAULT ?? join(homedir(), 'Documents', 'Obsidian', 'Advanced Word Count Demo');

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2));

const extension = path => read(join(REPO, 'extensions', `${path}.json`));

/** A preset with every metric off, for the ones that are not in the store. */
const preset = overrides => ({
  wordsPerPage: 250,
  readingWpm: 250,
  ignoreComments: true,
  ignoreHtmlTags: true,
  countMdLinksAsWords: true,
  rules: [],
  extMetrics: {},
  extSettings: {},
  ...overrides,
});

const PRESETS = [
  // The store's own preset, as installing it would add it.
  { ...extension('presets/telegram-rich-text-post').preset, id: DEMO.presets.telegram },
  preset({
    id: DEMO.presets.dissertation,
    name: 'Doctoral dissertation',
    showWordsWithSpaces: true,
    showCharsWithSpaces: true,
    showPages: true,
    showWikiLinks: true,
    showCitekeys: true,
    ignoreWikiLinks: true,
    rightPaneLayout: 'one',
  }),
  // One goal reached, one warning close and one goal half-way, over the counts of the demo note.
  preset({
    id: DEMO.presets.limits,
    name: 'Essay',
    showWordsWithSpaces: true,
    showCharsWithSpaces: true,
    showParagraphs: true,
    rightPaneLayout: 'one',
  }),
  preset({
    id: DEMO.presets.canvas,
    name: 'Mind map',
    showWordsWithSpaces: true,
    showReadingTime: true,
    extMetrics: { 'canvas-cards': true, 'canvas-connections': true, 'canvas-notes': true, 'canvas-unconnected-cards': true },
  }),
];

/** What the presets above connect, and one more for the store to show as installed. */
const EXTENSIONS = [
  'settings/ignore-code',
  'metrics/sentence-count',
  'metrics/canvas-cards',
  'metrics/canvas-connections',
  'metrics/canvas-notes',
  'metrics/canvas-unconnected-cards',
];

/** Writes the vault. `catalogue` is where the store is to find the repository's own `extensions/`. */
export function prepareVault(catalogue) {
  const config = join(VAULT, '.obsidian');
  const pluginDir = join(config, 'plugins', 'advanced-word-count');
  mkdirSync(pluginDir, { recursive: true });

  cpSync(join(HERE, 'vault'), VAULT, { recursive: true });
  writeFileSync(join(VAULT, DEMO.dissertation), dissertation());
  writeFileSync(join(VAULT, DEMO.post), telegramPost());
  for (const file of ['main.js', 'manifest.json', 'styles.css']) cpSync(join(REPO, file), join(pluginDir, file));

  const neo = join(REPO, '..', '..', 'themes', 'Neo');
  if (!existsSync(neo)) throw new Error(`The Neo theme is not at ${neo}.`);
  cpSync(neo, join(config, 'themes', 'Neo'), { recursive: true });

  // The posters' own blue.
  write(join(config, 'appearance.json'), { theme: 'obsidian', cssTheme: 'Neo', accentColor: '#759df0' });
  write(join(config, 'app.json'), { nativeMenus: false, promptDelete: false });
  write(join(config, 'community-plugins.json'), ['advanced-word-count']);

  write(join(pluginDir, 'data.json'), {
    activePresetId: DEMO.presets.telegram,
    presets: PRESETS,
    displayMethod: 'both',
    limitWarningsDisplayMethod: 'both',
    limitWarningsStyle: 'color',
    dismissedChangelogVersion: read(join(REPO, 'manifest.json')).version,
    donationDismissed: true,
    installedExtensions: EXTENSIONS.map(extension),
    extensionRepoUrl: catalogue,
  });
  return VAULT;
}
