// The README screenshots, one function each. See docs/SCREENSHOTS.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawPoster, POSTER } from './poster.mjs';
import { DEMO, REPO } from './vault.mjs';

/** Installs `window.__shot`, the helpers every shot calls in the page. */
export function installHelpers(page) {
  return page.call(() => {
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    window.__shot = {
      sleep,
      plugin: () => app.plugins.plugins['advanced-word-count'],
      box(el) {
        const { x, y, width, height, right, bottom } = el.getBoundingClientRect();
        return { x, y, width, height, right, bottom };
      },
      async waitFor(test, timeout = 20000) {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
          const value = test();
          if (value) return value;
          await sleep(100);
        }
        throw new Error(`timed out waiting for ${test}`);
      },
      /** The state every shot starts from: one file open, a preset active, nothing over them. */
      async reset(path, presetId) {
        while (document.querySelector('.modal-container')) {
          [...document.querySelectorAll('.modal-container .modal-bg')].pop().click();
          await sleep(400);
        }
        document.querySelectorAll('.notice').forEach(el => el.click());
        app.workspace.leftSplit.collapse();
        app.workspace.rightSplit.collapse();
        const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit) ?? app.workspace.getLeaf(false);
        await leaf.openFile(app.vault.getFileByPath(path), { active: true });
        await __shot.plugin().activatePreset(presetId);
        await sleep(800);
      },
      /** Opens the counters in the right pane, `width` wide, and answers the pane's box down to its last metric. */
      async openPane(width) {
        const plugin = __shot.plugin();
        await plugin.activateRightPane(true);
        // In this order: expanding animates to the size it starts with, and would undo a later one.
        app.workspace.rightSplit.collapse();
        await sleep(400);
        app.workspace.rightSplit.setSize(width);
        app.workspace.rightSplit.expand();
        await sleep(1000);
        plugin.updateCount();
        await sleep(600);
        return __shot.paneBox();
      },
      paneBox() {
        const view = __shot.box(document.querySelector('.wcp-view'));
        const grid = __shot.box(document.querySelector('.wcp-view .wcp-block-grid'));
        return { x: view.x, y: view.y, width: view.width, height: grid.bottom + 12 - view.y };
      },
      async openSettings() {
        app.setting.open();
        app.setting.openTabById('advanced-word-count');
        await __shot.waitFor(() => document.querySelector('.wcp-preset-card'));
        document.activeElement?.blur();
        await sleep(500);
      },
    };
  });
}

/** The features, the counts of which are read off the interface and the catalogue, beside a preset. */
async function cover(page) {
  await page.resize(1300, 1500);
  const { box, metrics, settings } = await page.call(
    async (note, id) => {
      await __shot.reset(note, id);
      await __shot.openSettings();
      const card = document.querySelector(`.wcp-preset-card[data-preset-id="${id}"]`);
      card.scrollIntoView({ block: 'start' });
      await __shot.sleep(500);
      const preset = __shot.plugin().getActivePreset();
      // Connected extensions are chips of the same grid.
      const builtIn = (grid, extensions) =>
        card.querySelectorAll(`${grid} .wcp-toggle-chip`).length - Object.values(extensions).filter(Boolean).length;
      return {
        box: __shot.box(card),
        metrics: builtIn('.wcp-toggle-grid', preset.extMetrics),
        settings: builtIn('.wcp-toggle-grid-wide', preset.extSettings),
      };
    },
    DEMO.post,
    DEMO.presets.telegram
  );
  const { extensions } = JSON.parse(readFileSync(join(REPO, 'extensions', 'index.json'), 'utf8'));
  const width = 644;
  const zoom = width / box.width;
  // No more than the poster shows, which is also as much as the settings window does.
  const image = await page.capture({ x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 730 / zoom) }, zoom);
  return drawPoster(page, {
    texts: [
      { kind: 'title', x: 87, y: 171, lines: ['Advanced', 'word count'] },
      {
        kind: 'list',
        x: 86,
        y: 349,
        lines: [
          `${metrics} counting metrics`,
          `${settings} advanced settings`,
          `${Math.floor(extensions.length / 5) * 5}+ extensions`,
          'warnings and goals',
          'multiple presets',
          'right pane view',
          'status bar view',
        ],
      },
    ],
    panels: [{ x: 515, y: 80, width, image }],
  });
}

/** Two presets in the right pane, one in two columns and one in a single column. */
async function rightPane(page) {
  await page.resize(1300, 1000);
  const pane = async (note, preset, width, zoom) => {
    const box = await page.call(
      async (note, preset, width) => {
        await __shot.reset(note, preset);
        return __shot.openPane(width);
      },
      note,
      preset,
      width
    );
    return { image: await page.capture(box, zoom), width: box.width * zoom };
  };
  const post = await pane(DEMO.post, DEMO.presets.telegram, 456, 1.25);
  const thesis = await pane(DEMO.dissertation, DEMO.presets.dissertation, 380, 1.25);
  return drawPoster(page, {
    texts: [{ kind: 'title', x: 185, y: 149, lines: ['View counters', 'in the right pane'] }],
    panels: [
      { x: 131, y: 382, ...post },
      { x: 826, y: 70, ...thesis },
    ],
  });
}

/** The store, with the catalogue of the working tree. */
async function communityStore(page) {
  await page.resize(1300, 1100);
  const box = await page.call(
    async (note, preset) => {
      await __shot.reset(note, preset);
      await __shot.openSettings();
      document.querySelector('.wcp-presets-actions button').click();
      await __shot.waitFor(() => document.querySelectorAll('.wcp-ext-card').length > 10);
      document.activeElement?.blur();
      await __shot.sleep(800);
      return __shot.box(document.querySelector('.wcp-ext-modal'));
    },
    DEMO.post,
    DEMO.presets.telegram
  );
  const width = 584;
  const zoom = width / box.width;
  // Without the window's own border, the poster drawing one.
  const image = await page.capture(
    { x: box.x + 1, y: box.y + 1, width: box.width - 2, height: Math.min(box.height - 2, 760 / zoom) },
    zoom
  );
  return drawPoster(page, {
    texts: [
      { kind: 'title', x: 97, y: 189, lines: ['Community', 'extensions'] },
      { kind: 'list', x: 97, y: 359, lines: ['install new metrics,', 'advanced settings,', 'ready-made presets'] },
    ],
    panels: [{ x: 578, y: 46, width, image }],
  });
}

/** The five ways a goal and a warning are drawn, over the same counts. */
async function progressStyles(page) {
  await page.resize(1300, 1000);
  const styles = await page.call(
    async (note, id) => {
      await __shot.reset(note, id);
      const plugin = __shot.plugin();
      const { charsWithSpaces, paragraphs, wordsWithSpaces } = plugin.lastMetrics;
      // Set from the counts, so that rewording the note keeps the three stages: reached, close and half-way.
      plugin.getActivePreset().rules = [
        { metric: 'wordsWithSpaces', threshold: Math.floor(wordsWithSpaces / 10) * 10, kind: 'goal' },
        { metric: 'charsWithSpaces', threshold: Math.ceil(charsWithSpaces / 0.94), kind: 'warning' },
        { metric: 'paragraphs', threshold: paragraphs * 2, kind: 'goal' },
      ];
      await __shot.openPane(300);
      await __shot.openSettings();
      const select = [...document.querySelectorAll('.wcp-settings-rows select')].find(el => el.querySelector('[value="circle"]'));
      const options = [...select.options].map(({ value, text }) => ({ value, text }));
      app.setting.close();
      return options;
    },
    DEMO.note,
    DEMO.presets.limits
  );
  const panels = [];
  for (const { value } of styles) {
    const box = await page.call(async style => {
      const plugin = __shot.plugin();
      plugin.settings.limitWarningsStyle = style;
      plugin.updateCount();
      await __shot.sleep(1000);
      const { x, y, width, height } = __shot.box(document.querySelector('.wcp-view .wcp-block-grid'));
      return { x: x - 12, y: y - 12, width: width + 24, height: height + 24 };
    }, value);
    panels.push({ image: await page.capture(box), width: box.width });
  }
  await page.call(() => void (__shot.plugin().settings.limitWarningsStyle = 'color'));
  // Three columns and two rows, the heading in the first cell and a style in each of the others.
  const column = 354;
  const left = (POSTER.width - 2 * column - panels[0].width) / 2;
  const texts = [{ kind: 'title', x: left, y: 130, lines: ['Track', 'your goals', 'and limits'] }];
  panels.forEach((panel, i) => {
    const x = left + ((i + 1) % 3) * column;
    const y = i < 2 ? 82 : 454;
    Object.assign(panel, { x, y });
    texts.push({ kind: 'caption', x: x + panel.width / 2, y: y - 37, lines: [styles[i].text] });
  });
  return drawPoster(page, { texts, panels });
}

/** A mind map with its counters. */
async function canvas(page) {
  await page.resize(1300, 900);
  const { board, pane } = await page.call(
    async (file, preset) => {
      await __shot.reset(file, preset);
      const pane = await __shot.openPane(290);
      const [leaf] = app.workspace.getLeavesOfType('canvas');
      app.workspace.setActiveLeaf(leaf, { focus: true });
      leaf.view.canvas.zoomToFit();
      await __shot.sleep(1500);
      leaf.view.contentEl.querySelectorAll('.canvas-controls, .canvas-card-menu').forEach(el => el.setCssProps({ visibility: 'hidden' }));
      return { board: __shot.box(leaf.view.contentEl), pane };
    },
    DEMO.canvas,
    DEMO.presets.canvas
  );
  return drawPoster(page, {
    texts: [{ kind: 'title', x: 87, y: 70, lines: ['Count in canvas'] }],
    panels: [
      { x: 60, y: 170, width: board.width * 0.82, image: await page.capture(board, 0.82) },
      { x: 874, y: 170, width: pane.width, image: await page.capture(pane) },
    ],
  });
}

/** Every shot: its file in `media/`, and the function that takes it. */
export const SHOTS = [
  { name: '1-cover', run: cover },
  { name: '2-right-pane', run: rightPane },
  { name: '3-community-store', run: communityStore },
  { name: '4-progress-styles', run: progressStyles },
  { name: '5-canvas', run: canvas },
];
