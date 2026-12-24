import { App, EventRef, Workspace } from "obsidian";
import { t } from "./locales";
import type { ExtensionRegistry } from "./extensions";
import type { CanvasScope } from "./canvas";

export const VIEW_TYPE_METRICS = "advanced-word-count-view";

export type DisplayMethod = "statusBar" | "rightPane" | "both";

export type RightPaneLayout = "one" | "two";

/**
 * How a warning or goal is drawn on a right-pane metric block.
 *
 * "color" — the block's whole outline and its text take the level's colour the
 * moment the level is reached. The rest are meters that fill as the value climbs
 * toward the rule's threshold: "progress" round the whole outline from the
 * top-left corner clockwise, "bar" along the bottom edge alone, "circle" a dial
 * in the top-right corner, and "background" a wash across the block from left to
 * right. Every meter starts neutral, and all but the wash colour the text once
 * they complete — the wash carries the colour itself, and tinting the text in
 * the hue it sits on is what would cost the contrast.
 */
export type LimitWarningStyle = "color" | "progress" | "bar" | "circle" | "background";

// ── Types ─────────────────────────────────────────────────────────────────────

// Undocumented Obsidian internals not present in the public type definitions
export interface ObsidianCommands {
  removeCommand(id: string): void;
  commands: Record<string, { name: string }>;
}
export interface InternalPlugin {
  enabled: boolean;
  enable?: (save?: boolean) => Promise<void> | void;
  disable?: (save?: boolean) => Promise<void> | void;
}
// Method names for toggling core plugins have differed across Obsidian
// versions, so every entry point is treated as optional and probed at runtime.
export interface InternalPlugins {
  getPluginById(id: string): InternalPlugin | null;
  enablePluginAndSave?(id: string): Promise<void>;
  disablePluginAndSave?(id: string): Promise<void>;
  enablePlugin?(id: string): Promise<void>;
  disablePlugin?(id: string): Promise<void>;
  on(name: "change", callback: () => void): EventRef;
}
export interface AppInternal extends App {
  commands: ObsidianCommands;
  internalPlugins: InternalPlugins;
}
export type WorkspaceInternal = Workspace & {
  on(name: string, callback: (...args: unknown[]) => void): EventRef;
};

export interface Preset {
  id: string;
  name: string;

  // Page
  wordsPerPage: number;

  // Reading time: words-per-minute used to estimate the reading-time metric
  readingWpm: number;

  // Metric visibility
  showWordsWithSpaces: boolean;    // space-separated word count
  showCharsWithSpaces: boolean;    // total characters including spaces and linebreaks
  showCharsWithoutSpaces: boolean; // total characters excluding all whitespace
  showPages: boolean;
  showReadingTime: boolean;
  showLines: boolean;
  showParagraphs: boolean;
  showMarkdownLinks: boolean;
  showWikiLinks: boolean;
  showCitekeys: boolean;
  showEmbeds: boolean;
  showFootnotes: boolean;

  // Word count inclusions / exclusions (shared by both word and char metrics)
  countMdLinksAsWords: boolean;
  countWikiLinkDisplayText: boolean;
  ignoreWikiLinks: boolean;
  countCitekeysAsWords: boolean;
  ignoreComments: boolean;
  ignoreHtmlTags: boolean;

  // Warning/goal rules. A metric may have at most one warning and one goal. A
  // warning colors its metric orange at ≥90% and red at ≥100% of the threshold;
  // a goal colors it green at ≥100% (and a warning can't be set below its paired
  // goal). A rule only has a visible effect while its metric is enabled
  // (metricRows skips disabled metrics).
  rules: LimitRule[];

  // User-defined display order of metrics (reordered by drag-and-drop in the
  // right pane). Holds built-in MetricKeys and extension metric ids. Unknown or
  // newly-added keys are reconciled by effectiveMetricOrder(), so a partial or
  // stale list is safe.
  metricOrder: string[];

  // Per-preset enable flags for installed extensions, keyed by extension id. The
  // set of extensions isn't known at compile time, so these are loose maps rather
  // than typed fields; an id that's absent here falls back to the extension's own
  // `defaultEnabled`. See extensions.ts.
  extMetrics?: Record<string, boolean>;
  extSettings?: Record<string, boolean>;

  // Metrics (built-in MetricKeys or extension metric ids) kept out of the status
  // bar while still counted and shown in the right pane. Ids of metrics that are
  // currently disabled are kept, so re-enabling one restores its choice.
  statusBarHidden?: string[];

  // This preset's own right-pane layout, set by the layout button in the pane's
  // header. Absent means the default, two columns (see presetLayout).
  rightPaneLayout?: RightPaneLayout;
}

export interface WordCountSettings {
  activePresetId: string;
  presets: Preset[];
  separator: string;
  hideDefaultWordCount: boolean;
  displayMethod: DisplayMethod;
  limitWarningsDisplayMethod: DisplayMethod;
  limitWarningsStyle: LimitWarningStyle;
  // When true, every metric sums the note with the notes embedded in it
  // (![[Note]], ![[Note#Heading]], ![[Note#^block]]), nested embeds included,
  // and the embed links themselves aren't counted as text.
  countEmbeddedNotes: boolean;
  // The release whose "what's new" notice was dismissed in the settings. Never
  // drawn as a setting.
  dismissedChangelogVersion: string;
  // Whether the suggestion to donate was dismissed in the settings, which is for
  // good. Never drawn as a setting.
  donationDismissed: boolean;

  // ── Extensions ──────────────────────────────────────────────────────────────
  // Validated definitions of every installed community extension. They live in
  // data.json and are re-registered into the live ExtensionRegistry on load. Typed
  // as unknown[] here to avoid a metrics.ts → extensions.ts runtime import cycle;
  // ExtensionManager reads/writes them as Extension[].
  installedExtensions: unknown[];
  // Base URL of the repo's extensions folder (raw GitHub), ending with "/".
  extensionRepoUrl: string;
  // When true, check the catalogue on startup and update installed extensions
  // whose catalogue copy carries a newer `updated` date.
  autoUpdateExtensions: boolean;

  // ── Custom labels ───────────────────────────────────────────────────────────
  // Per-metric label overrides, keyed by built-in MetricKey or extension metric id.
  // They apply to every preset (a metric reads the same in all of them).
  customLabels: CustomLabels;
}

/**
 * One metric's label overrides. Each field is independent: absent means "use the
 * metric's own label", while an empty string means "show no label at all" — the
 * status bar then shows the bare number and the right-pane block just its value.
 */
export interface CustomLabel {
  status?: string;  // status bar
  block?: string;   // right-pane metric block
}

export type CustomLabels = Record<string, CustomLabel>;

/** A metric's effective label: the override when one is set (`""` included). */
export function labelFor(
  labels: CustomLabels | undefined, key: string, field: keyof CustomLabel, fallback: string
): string {
  const custom = labels?.[key]?.[field];
  return typeof custom === "string" ? custom : fallback;
}

/** Status-bar text for a metric — just the value once its label is emptied. */
export function statusTextFor(label: string, value: string): string {
  return label ? `${label}: ${value}` : value;
}

export interface Metrics {
  wordsWithSpaces: number;
  charsWithSpaces: number;
  charsWithoutSpaces: number;
  pages: string;
  readingTime: string;
  lines: number;
  paragraphs: number;
  markdownLinks: number;
  wikiLinks: number;
  citekeys: number;
  embeds: number;
  footnotes: number;
}

// Metric identifiers match the field names in Metrics
export type MetricKey = keyof Metrics;
export type WarnLevel = "none" | "orange" | "red" | "green";

export type LimitKind = "warning" | "goal";

export interface LimitRule {
  // A built-in MetricKey, an extension metric id, or "" while the rule has just
  // been created and no metric is chosen yet. Typed as string (rather than
  // `MetricKey | ""`) so extension metrics can carry warnings/goals too.
  metric: string;
  threshold: number;
  kind: LimitKind;
}

export interface MetricRow {
  // Built-in MetricKey or an extension metric id.
  key: string;
  blockLabel: string;
  statusText: string;
  value: string;
  // Small unit shown after the value in the right pane (e.g. "MIN."); omitted for
  // metrics that need no unit.
  unit?: string;
  level: WarnLevel;
  // How far the value has come toward the rule that bounds it, 0–1. Absent when
  // no rule applies to the metric. Only the "progress" limit style reads it.
  progress?: number;
}

// Display order and the preset "show" flag that gates each metric
export const METRIC_ORDER: MetricKey[] = [
  "wordsWithSpaces", "charsWithSpaces", "charsWithoutSpaces", "pages", "readingTime",
  "lines", "paragraphs", "markdownLinks", "wikiLinks", "citekeys",
  "embeds", "footnotes",
];
export const METRIC_SHOW_KEY: Record<MetricKey, keyof Preset> = {
  wordsWithSpaces: "showWordsWithSpaces",
  charsWithSpaces: "showCharsWithSpaces",
  charsWithoutSpaces: "showCharsWithoutSpaces",
  pages: "showPages",
  readingTime: "showReadingTime",
  lines: "showLines",
  paragraphs: "showParagraphs",
  markdownLinks: "showMarkdownLinks",
  wikiLinks: "showWikiLinks",
  citekeys: "showCitekeys",
  embeds: "showEmbeds",
  footnotes: "showFootnotes",
};

// ── Defaults ──────────────────────────────────────────────────────────────────

export function defaultPreset(overrides: Partial<Preset> = {}): Preset {
  return {
    id: crypto.randomUUID(),
    name: t.defaultPresetName,
    wordsPerPage: 250,
    readingWpm: 250,
    showWordsWithSpaces: true,
    showCharsWithSpaces: false,
    showCharsWithoutSpaces: false,
    showPages: true,
    showReadingTime: false,
    showLines: false,
    showParagraphs: false,
    showMarkdownLinks: false,
    showWikiLinks: false,
    showCitekeys: false,
    showEmbeds: false,
    showFootnotes: false,
    countMdLinksAsWords: false,
    countWikiLinkDisplayText: false,
    ignoreWikiLinks: false,
    countCitekeysAsWords: false,
    ignoreComments: true,
    ignoreHtmlTags: false,
    rules: [],
    metricOrder: [...METRIC_ORDER],
    extMetrics: {},
    extSettings: {},
    statusBarHidden: [],
    ...overrides,
  };
}

// Default base URL for downloading community extensions (the repo's /extensions
// folder, served raw). Overridable per-vault via settings.extensionRepoUrl.
export const DEFAULT_EXTENSION_REPO_URL =
  "https://raw.githubusercontent.com/pan4ratte/obsidian-advanced-word-count/main/extensions/";

// The plugin's GitHub repository — where contributors open PRs (e.g. from the
// preset export dialog's "Open repository" button).
export const REPOSITORY_URL = "https://github.com/pan4ratte/obsidian-advanced-word-count";

export const DEFAULT_SETTINGS: WordCountSettings = {
  activePresetId: "",
  presets: [],
  separator: "  |  ",
  hideDefaultWordCount: false,
  displayMethod: "statusBar",
  limitWarningsDisplayMethod: "both",
  limitWarningsStyle: "color",
  countEmbeddedNotes: false,
  dismissedChangelogVersion: "",
  donationDismissed: false,
  installedExtensions: [],
  extensionRepoUrl: DEFAULT_EXTENSION_REPO_URL,
  autoUpdateExtensions: false,
  customLabels: {},
};

// ── Text pre-processing ───────────────────────────────────────────────────────

function preprocessBase(raw: string, preset: Preset, registry?: ExtensionRegistry): string {
  let s = raw;

  // Frontmatter
  s = s.replace(/^---[\s\S]*?---\n?/, "");

  // Extension "pre" transforms run on near-raw text (frontmatter already gone) so
  // a setting extension can act before the built-in stripping below.
  if (registry) s = registry.applySettings(s, preset, "pre");

  // Comments (stripped first so their content never leaks into counts)
  if (preset.ignoreComments) {
    s = s.replace(/%%[\s\S]*?%%/g, "").replace(/<!--[\s\S]*?-->/g, "");
  }

  // HTML tags — strip the markup but keep the words/symbols inside the tags.
  // [^<>] (rather than [^>]) prevents quadratic backtracking on inputs like "<A<A<A…".
  if (preset.ignoreHtmlTags) {
    s = s.replace(/<\/?[a-zA-Z][^<>]*>/g, "");
  }

  // Images (always excluded)
  s = s.replace(/!\[.*?\]\(.*?\)/g, "");

  // Markdown links — keep label text or strip
  if (preset.countMdLinksAsWords) {
    s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
    s = s.replace(/\([^)]*\)\[([^\]]*)\]/g, "$1");
  } else {
    s = s.replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_: string, label: string, url: string) => `${label} ${url.trim()}`.trim());
    s = s.replace(/\(([^)]*)\)\[([^\]]*)\]/g, (_: string, url: string, label: string) => `${label} ${url.trim()}`.trim());
  }

  // Wiki links
  if (preset.ignoreWikiLinks) {
    // Strip entirely
    s = s.replace(/\[\[.*?\]\]/g, "");
  } else if (preset.countWikiLinkDisplayText) {
    // [[Page|Alias]] → "Alias", [[Page]] → "Page"
    s = s.replace(/\[\[([^\]|]*)\|?([^\]]*)\]\]/g, (_: string, page: string, alias: string) =>
      (alias.trim() || page.trim()).replace(/#.*$/, "").trim()
    );
  } else {
    // Count every word inside: [[Page#Heading|Alias]] → "Page Heading Alias"
    s = s.replace(/\[\[([^\]]*)\]\]/g, (_: string, inner: string) =>
      inner.replace(/[|#]/g, " ").trim()
    );
  }

  // Citekeys — a citation bracket may wrap a prefix/locator around its @keys,
  // e.g. [see @smith2020, p. 33; also @jones2019]. Markdown links and wikilinks
  // were already resolved above, so a remaining bracket containing an @ is a
  // citation. The prefix/locator prose is always counted as words; the @key
  // tokens are dropped ("Ignore citekeys") or kept.
  const citation = /\[([^\]]*@[^\]]*)\]/g;
  if (preset.countCitekeysAsWords) {
    // Drop each @key along with an adjacent separator / "-" marker, leaving the
    // surrounding prefix and locator text to be counted.
    s = s.replace(citation, (_: string, inner: string) => inner.replace(/[-;,]?\s*@[^\s;,\]]+/g, ""));
  } else {
    s = s.replace(citation, "$1");
  }

  // Strip inline Markdown decoration (headings, bold, italic, strike, quotes, pipes)
  // List-item markers are intentionally left here for callers to handle.
  s = s
    .replace(/#{1,6}\s/g, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/>\s/g, "")
    .replace(/\|/g, "");

  // Extension "post" transforms run after the built-in stripping.
  if (registry) s = registry.applySettings(s, preset, "post");

  return s;
}

function preprocessText(raw: string, preset: Preset, registry?: ExtensionRegistry): string {
  // Build the base (no list markers yet), then strip them for word counting.
  let s = preprocessBase(raw, preset, registry);

  s = s
    // Task checkbox markers must go first and as a whole: otherwise the bullet
    // strip below leaves "[ ]"/"[x]" behind, which split into phantom words and
    // make the count change when a box is checked. (Char counts handle this via
    // substituteListMarkers.)
    .replace(/^[ \t]*- \[[ xX]\] ?/gm, "")
    .replace(/[-*+]\s/g, "")
    .replace(/\d+\.\s/g, "");

  return s;
}

// ── Counters ──────────────────────────────────────────────────────────────────

/** Traditional word count: space-separated tokens after preprocessing. */
function countWordsWithSpaces(preprocessed: string): number {
  const trimmed = preprocessed.trim();
  // split(/\s+/) on a non-empty trimmed string never produces empty tokens
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function substituteListMarkers(base: string, countSpaces: boolean): string {
  const u = countSpaces ? "\x01\x02"      : "\x01";        // unordered
  const n = countSpaces ? "\x01\x02\x03"  : "\x01\x02";   // numbered
  return base
    // A task checkbox ("- [ ] " or "- [x] ") is a structural marker, not typed
    // content, so it collapses to a single space: one character in
    // chars-with-spaces, and none in chars-without-spaces (the space is stripped).
    .replace(/^- \[[ xX]\] /gm, " ")  // checkbox → single space
    .replace(/^[*\-+] /gm,     u)   // unordered
    .replace(/^\d+\. /gm,      n)   // numbered (dot)
    .replace(/^\d+\) /gm,      n);  // numbered (paren)
}

/** Character count including spaces and linebreaks, after preprocessing. */
function countCharsWithSpaces(base: string): number {
  return substituteListMarkers(base, true).length;
}

/** Character count excluding all whitespace, after preprocessing. */
function countCharsWithoutSpaces(base: string): number {
  return substituteListMarkers(base, false).replace(/\s/g, "").length;
}

/** Estimated reading time in minutes (one decimal) for a word count at a given speed. */
function computeReadingTime(words: number, wpm: number): string {
  return (wpm > 0 ? words / wpm : 0).toFixed(1);
}

function countLines(text: string): number {
  return text ? text.split("\n").length : 0;
}

function countParagraphs(text: string): number {
  if (!text) return 0;
  return text
    .replace(/^---[\s\S]*?---\n?/, "")
    .split(/\n{2,}/)
    .filter((b) => b.trim().length > 0).length;
}

function countMarkdownLinks(text: string): number {
  // Capture any leading "!" so image embeds (![alt](url)) can be filtered out —
  // without it the match starts at "[" and the filter below never sees the "!".
  const standard = (text.match(/!?\[[^\]]{0,500}\]\([^)]{0,2000}\)/g) ?? []).filter((m) => !m.startsWith("!"));
  return standard.length + (text.match(/\([^)]{0,500}\)\[[^\]]{0,500}\]/g) ?? []).length;
}

function countWikiLinks(text: string): number {
  // Exclude embeds (![[...]]) — those are counted separately. The leading "!" is
  // captured and filtered out rather than excluded with a lookbehind, which iOS
  // before 16.4 can't parse (the whole plugin would fail to load there).
  return (text.match(/!?\[\[[^\]]{0,500}\]\]/g) ?? []).filter((m) => !m.startsWith("!")).length;
}

function countCitekeys(text: string): number {
  // Pandoc citations live in square brackets, may carry a prefix and/or locator,
  // and can bundle several keys, e.g. [see @smith2020, p. 33; also @jones2019]
  // or the suppressed-author form [-@smith2020]. Strip wikilinks and markdown
  // links first so their contents aren't mistaken for citations, then count
  // every @key inside any remaining bracket.
  const cleaned = text
    .replace(/!?\[\[[^\]]*\]\]/g, "")     // wikilinks / embeds
    .replace(/\[[^\]]*\]\([^)]*\)/g, ""); // markdown links
  const brackets = cleaned.match(/\[[^\]]{1,300}\]/g) ?? [];
  let count = 0;
  for (const b of brackets) {
    count += (b.match(/@[^\s;,\]]+/g) ?? []).length;
  }
  return count;
}

function countEmbeds(text: string): number {
  // Obsidian wiki embeds (![[...]]) plus Markdown image embeds (![alt](url),
  // including file:/// and angle-bracketed URLs). Both render inline as embedded
  // content. The wiki form can't also satisfy the markdown pattern (no "](" ),
  // so the two counts never overlap.
  const wiki = (text.match(/!\[\[[^\]]{0,500}\]\]/g) ?? []).length;
  const markdown = (text.match(/!\[[^\]]{0,500}\]\([^)]{0,2000}\)/g) ?? []).length;
  // HTML embedded content: <img> (e.g. <img src="…">) and the other elements that
  // embed media/a document — iframe, embed, object, video, audio. Only opening tags
  // are matched (closing </…> tags start with "/", which the tag-name list rejects),
  // and \b stops false positives like <image> or <iframely>. Each element counts once
  // even when it wraps inner tags (e.g. <video>…<source>…</video>).
  const html = (text.match(/<(?:img|iframe|embed|object|video|audio)\b[^>]{0,2000}>/gi) ?? []).length;
  return wiki + markdown + html;
}

/**
 * Counts only complete footnotes. Inline footnotes (^[text]) are self-contained
 * and always complete. Reference/definition footnotes ([^label] in the text plus
 * a [^label]: definition line) count once per label only when both halves exist —
 * an orphan reference or an orphan definition is not counted.
 */
function countFootnotes(text: string): number {
  // Inline footnotes are always complete.
  const inline = (text.match(/\^\[[^\]]+\]/g) ?? []).length;

  // Definitions: [^label]: at the start of a line.
  const defined = new Set<string>();
  for (const m of text.matchAll(/^[ \t]*\[\^([^\]\s]+)\]:/gm)) defined.add(m[1]);

  // References: [^label] usages, excluding the bracket of a definition ([^label]:).
  const referenced = new Set<string>();
  for (const m of text.matchAll(/\[\^([^\]\s]+)\]/g)) {
    if (text[m.index + m[0].length] === ":") continue;
    referenced.add(m[1]);
  }

  let complete = 0;
  for (const label of referenced) if (defined.has(label)) complete++;
  return inline + complete;
}

/** Built-in metric values plus the enabled extension metric values. */
export interface FullMetrics {
  values: Metrics;
  ext: Record<string, number>;
}

// The built-in metrics counted straight from a text. The rest (pages, reading
// time) derive from these, so they are worked out once the counts are final.
type CountKey = Exclude<MetricKey, "pages" | "readingTime">;
type Counts = Record<CountKey, number>;

/**
 * One text to count. `hiddenEmbeds` is how many note embeds were removed from it
 * (see embeds.ts): their links aren't counted as text, but the Embeds metric
 * still counts them as embeds.
 */
export interface CountedText {
  text: string;
  hiddenEmbeds?: number;
}

function countText(raw: string, preset: Preset, registry?: ExtensionRegistry): { counts: Counts; ext: Record<string, number> } {
  const base = preprocessBase(raw, preset, registry);
  const preprocessed = preprocessText(raw, preset, registry);
  const counts: Counts = {
    wordsWithSpaces: countWordsWithSpaces(preprocessed),
    charsWithSpaces: countCharsWithSpaces(base),
    charsWithoutSpaces: countCharsWithoutSpaces(base),
    lines: countLines(raw),
    paragraphs: countParagraphs(raw),
    markdownLinks: countMarkdownLinks(raw),
    wikiLinks: countWikiLinks(raw),
    citekeys: countCitekeys(raw),
    embeds: countEmbeds(raw),
    footnotes: countFootnotes(raw),
  };
  const ext = registry ? registry.computeMetrics(preset, raw, preprocessed) : {};
  return { counts, ext };
}

/**
 * Compute every metric in one preprocessing pass. The optional registry both
 * feeds setting-extension transforms into preprocessing and supplies the
 * extension metric values; without it the result is the built-ins alone.
 *
 * A list of texts (a note followed by the notes embedded in it) is counted one
 * text at a time and the counts summed, so each text is counted exactly as it
 * would be on its own. The derived metrics — pages, reading time and ratio
 * extensions — are then worked out from the sums rather than summed themselves.
 *
 * `canvas` is the cards and arrows the texts come from when counting a canvas;
 * canvas metric extensions count those once, and are 0 without it.
 */
export function computeFull(
  raw: string | CountedText[],
  preset: Preset,
  registry?: ExtensionRegistry,
  canvas?: CanvasScope,
): FullMetrics {
  const texts: CountedText[] = typeof raw === "string" ? [{ text: raw }] : raw;
  const [first, ...rest] = (texts.length > 0 ? texts : [{ text: "" }]).map(({ text, hiddenEmbeds = 0 }) => {
    const one = countText(text, preset, registry);
    one.counts.embeds += hiddenEmbeds;
    return one;
  });
  const c = first.counts;
  const ext = first.ext;
  for (const one of rest) {
    for (const key of Object.keys(c) as CountKey[]) c[key] += one.counts[key];
    for (const id of Object.keys(one.ext)) ext[id] = (ext[id] ?? 0) + one.ext[id];
  }

  const values: Metrics = {
    ...c,
    pages: (c.wordsWithSpaces / preset.wordsPerPage).toFixed(1),
    readingTime: computeReadingTime(c.wordsWithSpaces, preset.readingWpm),
  };

  if (registry) Object.assign(ext, registry.computeCanvas(preset, canvas));

  // Second pass: ratio metrics derive from other metrics, so they run once the
  // built-in values and the text-based extension values are known.
  if (registry && registry.hasRatios()) {
    const numeric: Record<string, number> = {};
    for (const key of METRIC_ORDER) {
      const v = values[key];
      numeric[key] = typeof v === "number" ? v : parseFloat(v);
    }
    for (const id of Object.keys(ext)) numeric[id] = ext[id];
    const ratios = registry.computeRatios(preset, numeric);
    for (const id of Object.keys(ratios)) ext[id] = ratios[id];
  }

  return { values, ext };
}

export function computeMetrics(raw: string | CountedText[], preset: Preset, registry?: ExtensionRegistry): Metrics {
  return computeFull(raw, preset, registry).values;
}

// ── Metric ordering ─────────────────────────────────────────────────────────

/**
 * The preset's metric display order, reconciled against the known metrics:
 * unknown keys are dropped, duplicates removed, and any metric missing from the
 * stored list (e.g. one added in a later version, or a newly-enabled extension)
 * is appended — built-ins first in METRIC_ORDER sequence, then enabled extension
 * metrics. With a registry, the "known" set includes the preset's enabled
 * extension metrics so they take part in ordering and drag-reorder.
 */
export function effectiveMetricOrder(preset: Preset, registry?: ExtensionRegistry): string[] {
  const extIds = registry
    ? registry.metricList().filter((d) => registry.metricEnabled(preset, d.id)).map((d) => d.id)
    : [];
  const known = new Set<string>();
  for (const k of METRIC_ORDER) known.add(k);
  for (const id of extIds) known.add(id);

  const seen = new Set<string>();
  const order: string[] = [];
  for (const k of preset.metricOrder ?? []) {
    if (known.has(k) && !seen.has(k)) { order.push(k); seen.add(k); }
  }
  for (const k of METRIC_ORDER) if (!seen.has(k)) { order.push(k); seen.add(k); }
  for (const id of extIds) if (!seen.has(id)) { order.push(id); seen.add(id); }
  return order;
}

/**
 * The metrics a preset currently shows, in display order: built-ins whose "show"
 * flag is on (pages only with a usable words-per-page, as in metricRows) and the
 * enabled extension metrics.
 */
export function enabledMetricKeys(preset: Preset, registry?: ExtensionRegistry): string[] {
  return effectiveMetricOrder(preset, registry).filter((k) => {
    if (!(k in METRIC_SHOW_KEY)) return true; // effectiveMetricOrder lists enabled extensions only
    if (k === "pages" && preset.wordsPerPage <= 0) return false;
    return preset[METRIC_SHOW_KEY[k as MetricKey]] === true;
  });
}

/** The right-pane layout a preset uses: its own, or else two columns. */
export function presetLayout(preset: Preset): RightPaneLayout {
  return preset.rightPaneLayout === "one" ? "one" : "two";
}

/** The layout the right pane's header button switches to next. */
export function nextLayout(layout: RightPaneLayout): RightPaneLayout {
  return layout === "two" ? "one" : "two";
}

/** The rows the status bar draws: `rows` minus the metrics the preset hides there. */
export function statusBarRows(preset: Preset, rows: MetricRow[]): MetricRow[] {
  const hidden = new Set(preset.statusBarHidden ?? []);
  return hidden.size === 0 ? rows : rows.filter((r) => !hidden.has(r.key));
}

/** Move `dragged` to just before/after `target`, returning a new ordering. */
export function reorderMetrics(
  order: string[], dragged: string, target: string, place: "before" | "after"
): string[] {
  if (dragged === target) return order.slice();
  const next = order.filter((k) => k !== dragged);
  const ti = next.indexOf(target);
  if (ti === -1) return order.slice();
  next.splice(place === "before" ? ti : ti + 1, 0, dragged);
  return next;
}

// ── Metric rows & warnings ──────────────────────────────────────────────────

/** Whether limits are drawn on a surface at all, per the limit-warnings display method. */
export function surfaceShowsLimits(method: DisplayMethod, surface: "statusBar" | "rightPane"): boolean {
  return surface === "statusBar" ? method !== "rightPane" : method !== "statusBar";
}

/** Adjust a metric's warning level for a given surface, honoring the limit-warnings display method. */
export function surfaceWarnLevel(method: DisplayMethod, surface: "statusBar" | "rightPane", level: WarnLevel): WarnLevel {
  if (level === "none") return "none";
  return surfaceShowsLimits(method, surface) ? level : "none";
}

/**
 * Warning level for a metric, combining its (optional) warning and goal rules.
 * Warning: 90% → orange, 100%+ → red. Goal: 100%+ → green. A metric may have one
 * of each; since a warning can't be below its goal, the warning zone (orange/red
 * as you approach/exceed the cap) takes precedence over the goal's green.
 */
/**
 * Warning level for a numeric value against a metric's (optional) warning and goal
 * rules. Keyed by metric id (built-in MetricKey or extension id) so both built-in
 * and extension metrics share one rule engine.
 */
export function ruleLevel(preset: Preset, value: number, metric: string): WarnLevel {
  const warning = preset.rules.find((r) => r.metric === metric && r.kind === "warning");
  if (warning && warning.threshold > 0) {
    const ratio = value / warning.threshold;
    if (ratio >= 1) return "red";
    if (ratio >= 0.9) return "orange";
  }

  const goal = preset.rules.find((r) => r.metric === metric && r.kind === "goal");
  if (goal && goal.threshold > 0 && value / goal.threshold >= 1) return "green";

  return "none";
}

/**
 * How far a value has come toward the rule that bounds it, 0–1, or undefined when
 * no rule does.
 *
 * The warning is the denominator whenever there is one. A warning is never below
 * its goal (the settings clamp the pair), so measuring against the warning fills
 * the outline once across the whole range — turning green as the goal goes by,
 * orange near the cap and red at it — rather than filling to the goal, resetting
 * and filling again.
 */
export function ruleProgress(preset: Preset, value: number, metric: string): number | undefined {
  const usable = (kind: LimitKind) =>
    preset.rules.find((r) => r.metric === metric && r.kind === kind && r.threshold > 0);
  const rule = usable("warning") ?? usable("goal");
  if (!rule) return undefined;
  if (!isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value / rule.threshold));
}

function warnLevel(preset: Preset, m: Metrics, key: MetricKey): WarnLevel {
  return ruleLevel(preset, metricValue(m, key), key);
}

/** A metric's numeric value — the string-formatted ones (pages, reading time) parsed back. */
function metricValue(m: Metrics, key: MetricKey): number {
  const raw = m[key];
  return typeof raw === "number" ? raw : parseFloat(raw);
}

/**
 * Enabled metrics in display order — built-in metrics plus, when a registry and
 * the computed extension values are supplied, the enabled extension metrics. Each
 * row carries status-bar text, block label/value and warning level.
 */
export function metricRows(
  preset: Preset, m: Metrics, registry?: ExtensionRegistry, ext?: Record<string, number>,
  labels?: CustomLabels
): MetricRow[] {
  // `statusValue` is what follows the status-bar label; it defaults to `value` and
  // is only spelled out where the two differ (reading time carries a unit there).
  const defs: { key: MetricKey; show: boolean; blockLabel: string; statusLabel: string; value: string; statusValue?: string; unit?: string }[] = [
    { key: "wordsWithSpaces",    show: preset.showWordsWithSpaces,    blockLabel: t.toggles.showWordsWithSpaces.label,    statusLabel: t.statusLabels.wordsWithSpaces,    value: String(m.wordsWithSpaces) },
    { key: "charsWithSpaces",    show: preset.showCharsWithSpaces,    blockLabel: t.toggles.showCharsWithSpaces.label,    statusLabel: t.statusLabels.charsWithSpaces,    value: String(m.charsWithSpaces) },
    { key: "charsWithoutSpaces", show: preset.showCharsWithoutSpaces, blockLabel: t.toggles.showCharsWithoutSpaces.label, statusLabel: t.statusLabels.charsWithoutSpaces, value: String(m.charsWithoutSpaces) },
    { key: "pages",              show: preset.showPages && preset.wordsPerPage > 0, blockLabel: t.toggles.showPages.label, statusLabel: t.statusLabels.pages,             value: m.pages },
    { key: "readingTime",        show: preset.showReadingTime,        blockLabel: t.toggles.showReadingTime.label,        statusLabel: t.statusLabels.readingTime,        value: m.readingTime, statusValue: `${m.readingTime} ${t.statusReadingTimeUnit}`, unit: t.readingTimeUnit },
    { key: "lines",              show: preset.showLines,              blockLabel: t.toggles.showLines.label,              statusLabel: t.statusLabels.lines,              value: String(m.lines) },
    { key: "paragraphs",         show: preset.showParagraphs,         blockLabel: t.toggles.showParagraphs.label,         statusLabel: t.statusLabels.paragraphs,         value: String(m.paragraphs) },
    { key: "markdownLinks",      show: preset.showMarkdownLinks,      blockLabel: t.toggles.showMarkdownLinks.label,      statusLabel: t.statusLabels.markdownLinks,      value: String(m.markdownLinks) },
    { key: "wikiLinks",          show: preset.showWikiLinks,          blockLabel: t.toggles.showWikiLinks.label,          statusLabel: t.statusLabels.wikiLinks,          value: String(m.wikiLinks) },
    { key: "citekeys",           show: preset.showCitekeys,           blockLabel: t.toggles.showCitekeys.label,           statusLabel: t.statusLabels.citekeys,           value: String(m.citekeys) },
    { key: "embeds",             show: preset.showEmbeds,             blockLabel: t.toggles.showEmbeds.label,             statusLabel: t.statusLabels.embeds,             value: String(m.embeds) },
    { key: "footnotes",          show: preset.showFootnotes,          blockLabel: t.toggles.showFootnotes.label,          statusLabel: t.statusLabels.footnotes,          value: String(m.footnotes) },
  ];
  const builtinRows: MetricRow[] = defs
    .filter((d) => d.show)
    .map((d) => ({
      key: d.key,
      blockLabel: labelFor(labels, d.key, "block", d.blockLabel),
      statusText: statusTextFor(labelFor(labels, d.key, "status", d.statusLabel), d.statusValue ?? d.value),
      value: d.value,
      unit: d.unit,
      level: warnLevel(preset, m, d.key),
      progress: ruleProgress(preset, metricValue(m, d.key), d.key),
    }));

  const extRows: MetricRow[] = registry && ext
    ? registry.metricRows(preset, ext).map((r) => ({
        key: r.id,
        blockLabel: labelFor(labels, r.id, "block", r.label),
        statusText: statusTextFor(labelFor(labels, r.id, "status", r.statusLabel), r.value),
        value: r.value,
        unit: r.unit,
        level: r.level,
        progress: r.progress,
      }))
    : [];

  const order = effectiveMetricOrder(preset, registry);
  return builtinRows.concat(extRows).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}
