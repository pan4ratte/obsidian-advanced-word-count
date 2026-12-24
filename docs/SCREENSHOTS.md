# README screenshots

The posters in both READMEs (`media/*.png`) are drawn by a script, never by
hand, so they can be retaken whenever the interface changes:

```bash
npm run screenshots                          # build, then every shot
npm run screenshots -- cover canvas          # only these
npm run screenshots -- --no-build            # skip the build
npm run screenshots -- canvas --keep         # leave Obsidian open if a shot fails
```

A full run takes about a minute. Look at every image before committing it: a
shot that runs without an error can still frame something wrong.

The routine is a sibling of the one in Pandoc GUI, and can run beside it.

## What has to be there

- **Obsidian, installed.** It is found in the usual places, or through
  `OBSIDIAN_EXE`. The newest `obsidian-x.y.z.asar` in its data folder is run.
- **The Neo theme** in the vault the repository lives in (`../../themes/Neo`).

No internet connection is needed: the store is served the `extensions/` of the
working tree, so its shot shows the catalogue of the commit it is made for.

## What a run does

`scripts/screenshots/`:

- `vault/` holds the demo note and canvas, and `texts.mjs` puts together the two
  long notes that are only counted, never shown. Nothing in them is private.
- `vault.mjs` writes the demo vault: the notes, the plugin build, the theme, the
  presets and the installed extensions. It is at
  `~/Documents/Obsidian/Advanced Word Count Demo`, or wherever
  `ADVANCED_WORD_COUNT_DEMO_VAULT` says. The files it writes are overwritten on
  every run.
- `obsidian.mjs` starts a **separate Obsidian** on its own profile
  (`advanced-word-count-screenshots-profile` in the temp folder), in English, and
  drives it over the DevTools protocol on port 9335. Your own Obsidian, vaults
  and settings are never touched. Its window is on screen while it runs and
  ignores the mouse.
- `shots.mjs` holds one function per shot, plus `window.__shot`, the helpers
  installed in the page.
- `poster.mjs` sets the captured panels and the headings on the blue ground,
  1200 × 800 at a scale factor of 1.5.
- `run.mjs` runs the shots and writes `media/<name>.png`.

## The shots

| File | Section | What it shows |
| --- | --- | --- |
| `1-cover.png` | Top | The list of features beside the Telegram preset from the store |
| `2-right-pane.png` | 2 | The right pane in two columns and in one |
| `4-progress-styles.png` | 2 | The five styles of goals and warnings, over the same counts |
| `5-canvas.png` | 5 | A canvas and its counters, with the canvas metrics |
| `3-community-store.png` | 6 | The extension store, with one extension installed |

Every number in a panel is a real count of a demo note. The numbers of metrics,
settings and extensions on the cover are read off the interface and the
catalogue, the last one rounded down to a multiple of five.

## When a shot breaks

Run it alone with `--keep`: the instance stays open on port 9335, where
`Runtime.evaluate` reaches `app` and `window.__shot`. What is easy to trip over:

- **A new vault asks whether to trust its author**, and the theme and plugins
  wait for the answer. `prime` gives it.
- **Obsidian opens settings in a window of their own.** `prime` overrides
  `shouldUsePopout`, so they stay in the page being captured.
- **Expanding a sidebar animates to the size it had**, undoing one set in the
  meantime. `openPane` sets the size first.

## Adding a shot

1. Write a function in `shots.mjs` that starts from `__shot.reset()`, measures
   its crops from the DOM and answers `drawPoster(…)`. Capture a panel at the zoom
   it is drawn at, so that its text stays sharp.
2. Add it to `SHOTS`, run it alone and look at the image.
3. Link it from both READMEs, the Russian one first, and add it to the table
   above.
