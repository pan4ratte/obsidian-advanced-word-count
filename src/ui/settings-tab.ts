import { App, Notice, Platform, PluginSettingTab, Setting, setIcon, setTooltip } from "obsidian";
// Declarative settings types (Obsidian 1.13.0+); type-only, so nothing is imported
// at runtime.
import type { SettingDefinitionItem } from "obsidian";
import { t } from "../locales";
import type WordCountPlugin from "../main";
import {
  DisplayMethod,
  Preset,
  LimitWarningStyle,
  LimitKind,
  LimitRule,
  METRIC_ORDER,
  METRIC_SHOW_KEY,
  defaultPreset,
} from "../metrics";
import { renderChangelogNotice } from "../changelog";
import { renderDonationNotice } from "./donation-notice";
import { MetricExtension, PresetExportMeta, SettingExtension, presetDependencyIds, presetExtensionFrom, presetIndexEntryFrom } from "../extensions";

import { handle } from "./utils";

import { StatusBarVisibilityModal } from "./modals/status-bar-visibility";
import { DeleteConfirmModal } from "./modals/delete-confirm";
import { PresetExportModal } from "./modals/preset-export";
import { ExtensionBrowserModal } from "./modals/extension-browser";
import { CustomLabelsModal } from "./modals/custom-labels";

// Extensions that live in the registry and can be connected to a preset — i.e.
// everything except shareable presets (which install as user presets, not toggles).
type RegistryExtension = MetricExtension | SettingExtension;

export class WordCountSettingTab extends PluginSettingTab {
  plugin: WordCountPlugin;
  // Container the preset UI draws into, created once by the presets definition's
  // render callback and reused afterwards. Kept so preset edits can redraw just
  // this subtree instead of rebuilding Obsidian's whole definition list.
  private presetsRoot: HTMLElement | null = null;

  constructor(app: App, plugin: WordCountPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  async save() {
    this.plugin.refreshPresetCommands();
    await this.plugin.saveSettings();
    this.plugin.updateCount();
  }

  /**
   * Re-read the declared controls from the settings object. Needed when something
   * outside this tab writes a setting the tab is displaying — see
   * syncDefaultWordCountState(), which turns "hide default word counter" back off.
   * Safe to call: every definition below has a static name/key, so the reconciler
   * reuses the existing rows rather than rebuilding them.
   */
  refreshControls() {
    this.update();
  }

  // ── Declarative settings (Obsidian 1.13.0+) ─────────────────────────────────
  //
  // The whole tab is declared here; there is no display() fallback, which is safe
  // only because this array is never empty (Obsidian falls back to display() only
  // when it is). Plain bound values use `control`, so Obsidian renders, persists
  // and search-indexes them individually — the keys are field names in
  // WordCountSettings, routed through get/setControlValue below.
  //
  // The preset UI is far too dynamic to declare, so it gets a single `render`
  // definition that hands its row's element to the imperative renderer. See
  // renderPresets() for the rules that come with that.

  getSettingDefinitions(): SettingDefinitionItem[] {
    const displayMethods: Record<string, string> = {
      statusBar: t.displayMethodStatusBar,
      rightPane: t.displayMethodRightPane,
      both: t.displayMethodBoth,
    };
    return [
      // The notices, first in the tab. Their own group with the card blanked (see
      // .wcp-settings-group), since each notice draws its own.
      {
        type: "group",
        cls: "wcp-settings-group",
        items: [
          // What the running release brought and a suggestion to donate, each until
          // dismissed. Not searchable: once dismissed the row is empty, and a search
          // would land on nothing.
          {
            name: t.commandShowChangelog,
            searchable: false,
            render: (setting) => {
              setting.settingEl.addClass("wcp-settings-anchor", "wcp-settings-anchor-bare");
              const root = this.anchorRoot(setting, "wcp-notices");
              root.empty();
              const version = this.plugin.manifest.version;
              renderChangelogNotice(root, {
                app: this.app,
                version,
                dismissedVersion: this.plugin.settings.dismissedChangelogVersion,
                onDismiss: () => {
                  this.plugin.settings.dismissedChangelogVersion = version;
                  void this.plugin.saveSettings();
                },
              });
              if (!this.plugin.settings.donationDismissed) {
                renderDonationNotice(root, this.app, () => {
                  this.plugin.settings.donationDismissed = true;
                  void this.plugin.saveSettings();
                });
              }
            },
          },
        ],
      },
      {
        type: "group",
        cls: "wcp-settings-rows",
        heading: t.settingsSectionGeneral,
        items: [
          {
            name: t.settingsHideDefaultName,
            desc: t.settingsHideDefaultDesc,
            control: { type: "toggle", key: "hideDefaultWordCount" },
          },
          {
            name: t.settingsCountEmbedsName,
            desc: t.settingsCountEmbedsDesc,
            control: { type: "toggle", key: "countEmbeddedNotes" },
          },
          {
            name: t.settingsDisplayMethodName,
            desc: t.settingsDisplayMethodDesc,
            control: { type: "dropdown", key: "displayMethod", options: displayMethods },
          },
          {
            name: t.settingsLimitWarningsDisplayName,
            desc: t.settingsLimitWarningsDisplayDesc,
            control: { type: "dropdown", key: "limitWarningsDisplayMethod", options: displayMethods },
          },
          {
            name: t.settingsLimitWarningsStyleName,
            desc: t.settingsLimitWarningsStyleDesc,
            control: {
              type: "dropdown",
              key: "limitWarningsStyle",
              options: {
                color: t.limitStyleColor,
                progress: t.limitStyleProgress,
                bar: t.limitStyleBar,
                circle: t.limitStyleCircle,
                background: t.limitStyleBackground,
              },
            },
          },
          {
            name: t.settingsSeparatorName,
            desc: t.settingsSeparatorDesc,
            control: { type: "text", key: "separator", placeholder: "  |  " },
          },
        ],
      },
      {
        type: "group",
        cls: "wcp-settings-rows",
        heading: t.settingsSectionPresets,
        items: [
          {
            name: t.settingsAutoUpdateExtensionsName,
            desc: t.settingsAutoUpdateExtensionsDesc,
            control: { type: "toggle", key: "autoUpdateExtensions" },
          },
          {
            name: t.settingsCustomLabelsName,
            desc: t.settingsCustomLabelsDesc,
            action: () => new CustomLabelsModal(this.plugin).open(),
          },
          // Description plus the two full-width actions (open the community store,
          // create a preset) stacked below it. Deliberately left in this group so it
          // keeps the group's card — only the buttons are hand-drawn.
          {
            name: t.settingsPresetsStoreName,
            desc: t.settingsPresetsStoreDesc,
            aliases: [t.settingsBrowseExtensions, t.settingsAddPreset],
            render: (setting) => {
              setting.settingEl.addClass("wcp-presets-intro");
              const root = this.anchorRoot(setting, "wcp-presets-actions");
              root.empty();
              this.renderPresetActions(root);
            },
          },
        ],
      },
      // One card per preset. Its own group, with the group card blanked (see
      // .wcp-settings-group in styles.css), because each preset already draws its
      // own card — nesting them inside another one would double the chrome.
      {
        type: "group",
        cls: "wcp-settings-group",
        items: [
          {
            name: t.settingsYourPresets,
            // The cards are one DOM blob as far as Obsidian is concerned, so spell
            // out what lives in them for the settings search.
            aliases: [
              t.sectionStatusBar,
              t.sectionWordCountOptions,
              t.limitsTitle,
              t.wppLabel,
              t.readingTimeLabel,
            ],
            render: (setting) => {
              setting.settingEl.addClass("wcp-settings-anchor", "wcp-settings-anchor-bare");
              this.renderPresets(this.anchorRoot(setting, "wcp-settings-root"));
              // Forget the root on tab hide and before each re-render, so a late
              // callback (an extensions modal closing, say) can't redraw into a
              // node that is no longer on screen.
              return () => { this.presetsRoot = null; };
            },
          },
        ],
      },
    ];
  }

  /**
   * A render callback's own container inside its row, created on first render and
   * reused on every later one. Obsidian re-runs the callback against the same row
   * on update(), and Setting.clear() only empties controlEl — it leaves settingEl's
   * own children alone — so appending unconditionally would stack a second copy of
   * the whole UI. Building into settingEl (never into the group's list element) is
   * what keeps the content alive: the group prunes its list down to the rows it
   * created after every render pass.
   */
  private anchorRoot(setting: Setting, cls: string): HTMLElement {
    return setting.settingEl.querySelector<HTMLElement>(`:scope > .${cls}`)
      ?? setting.settingEl.createDiv({ cls });
  }

  /** Read a declared control's value from the plugin's settings. */
  getControlValue(key: string): unknown {
    return (this.plugin.settings as unknown as Record<string, unknown>)[key];
  }

  /**
   * Persist a declared control's value, applying its side effects — an unknown key
   * is ignored rather than blindly written into the settings object.
   */
  async setControlValue(key: string, value: unknown): Promise<void> {
    const settings = this.plugin.settings;
    switch (key) {
      case "hideDefaultWordCount":
        settings.hideDefaultWordCount = value === true;
        await this.plugin.setDefaultWordCountHidden(settings.hideDefaultWordCount);
        await this.save();
        return;
      case "countEmbeddedNotes":
        settings.countEmbeddedNotes = value === true;
        // Only canvas note cards are read while this is off; they reload on demand.
        if (!settings.countEmbeddedNotes) this.plugin.embeddedNotes.clear();
        await this.plugin.saveSettings();
        this.plugin.updateCount();
        return;
      case "displayMethod":
        settings.displayMethod = value as DisplayMethod;
        await this.plugin.saveSettings();
        await this.plugin.applyDisplayMethod(true);
        return;
      case "limitWarningsDisplayMethod":
        settings.limitWarningsDisplayMethod = value as DisplayMethod;
        await this.plugin.saveSettings();
        this.plugin.updateCount();
        return;
      case "limitWarningsStyle":
        settings.limitWarningsStyle = value as LimitWarningStyle;
        await this.plugin.saveSettings();
        this.plugin.updateCount();
        return;
      case "separator":
        settings.separator = String(value);
        await this.save();
        return;
      case "autoUpdateExtensions":
        settings.autoUpdateExtensions = value === true;
        await this.save();
        // Check straight away when the user opts in, as the rendered toggle does.
        if (settings.autoUpdateExtensions) void this.plugin.autoUpdateInstalledExtensions();
        return;
    }
  }

  /**
   * The two full-width accent buttons: open the community store, or create a preset.
   *
   * Nothing drawn by a `render` definition is auto-saved — that persistence only
   * comes with `control` — so this and renderPresets() below write through save()
   * in every handler themselves.
   */
  private renderPresetActions(root: HTMLElement): void {
    const storeBtn = root.createEl("button", { cls: "mod-cta" });
    setIcon(storeBtn.createSpan({ cls: "wcp-btn-icon" }), "store");
    storeBtn.createSpan({ text: t.settingsBrowseExtensions });
    storeBtn.addEventListener("click", () => {
      // Re-render the preset cards after an install so newly downloaded
      // extensions appear in each preset's "Connect extensions" dropdown.
      new ExtensionBrowserModal(this.plugin, () => this.rerenderPresets()).open();
    });

    const createBtn = root.createEl("button", { cls: "mod-cta" });
    setIcon(createBtn.createSpan({ cls: "wcp-btn-icon" }), "plus");
    createBtn.createSpan({ text: t.settingsAddPreset });
    createBtn.addEventListener("click", handle(async () => {
      const preset = defaultPreset({
        name: t.newPresetName(this.plugin.settings.presets.length + 1),
      });
      this.plugin.settings.presets.unshift(preset);
      // If nothing is active (e.g. the very first preset on a fresh install),
      // make this one active so counts show up immediately.
      if (!this.plugin.getActivePreset()) this.plugin.settings.activePresetId = preset.id;
      await this.save();
      this.rerenderPresets();
    }));
  }

  /** One card per preset. `root` is the container handed over by the render callback. */
  private renderPresets(root: HTMLElement): void {
    this.presetsRoot = root;
    root.empty();
    for (const preset of this.plugin.settings.presets) {
      this.renderPreset(root, preset);
    }
  }

  /**
   * The pane the preset cards scroll inside — Obsidian's settings content, or
   * whatever scrolls in a popped-out window or on mobile. Walked up to rather
   * than named by class, so a change to the settings layout can't quietly turn
   * scroll keeping below into a no-op.
   */
  private scrollParent(el: HTMLElement): HTMLElement | null {
    for (let node = el.parentElement; node; node = node.parentElement) {
      const overflowY = node.win.getComputedStyle(node).overflowY;
      // Overflowing as well as scrollable: an ancestor that merely permits
      // scrolling has no offset to keep, and stopping at one would leave the
      // real scroller further up unread. Measured before the container is
      // emptied, while the heights still mean something.
      if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
    }
    return null;
  }

  /**
   * Redraw the preset cards after a change to the preset list. Deliberately not
   * update(): that re-runs getSettingDefinitions() and reconciles Obsidian's rows,
   * which is far more work than repainting our own subtree.
   *
   * Emptying the container collapses the pane's content to a fraction of its
   * height, and the browser clamps the scroll offset to what is left — so the
   * view jumps (in practice, to the top) and does not come back when the cards
   * are drawn again a moment later. Everything here is synchronous, so reading
   * the offset before and writing it after is enough to hold the page still:
   * adding a goal leaves the eye where the button was.
   */
  private rerenderPresets(): void {
    if (!this.presetsRoot) return;
    const scroller = this.scrollParent(this.presetsRoot);
    const top = scroller?.scrollTop ?? 0;
    this.renderPresets(this.presetsRoot);
    if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
  }

  /**
   * Copy a preset — every setting, rule and extension flag — into a new preset
   * placed right after it, then bring the copy's card into view. The copy is not
   * made active: duplicating is usually the first step to editing a variant.
   */
  private async duplicatePreset(preset: Preset): Promise<void> {
    const copy: Preset = { ...structuredClone(preset), id: crypto.randomUUID(), name: t.duplicatePresetName(preset.name) };
    const presets = this.plugin.settings.presets;
    presets.splice(presets.indexOf(preset) + 1, 0, copy);
    await this.save();
    this.rerenderPresets();
    this.scrollToPreset(copy.id);
  }

  /**
   * Smoothly scroll a preset's card to the top of the view (instantly if motion is
   * reduced) — the top, not the centre, since a long card would open mid-way down.
   */
  private scrollToPreset(id: string): void {
    const card = this.presetsRoot?.querySelector<HTMLElement>(`.wcp-preset-card[data-preset-id="${id}"]`);
    if (!card) return;
    const reduced = card.win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }

  /** Open the export dialog, which collects catalogue metadata then downloads the files. */
  private exportPreset(preset: Preset) {
    new PresetExportModal(this.plugin.app, preset, (meta) => this.downloadPresetFiles(preset, meta)).open();
  }

  /**
   * Export a preset for the community store as two downloads: the catalogue-ready
   * `type: "preset"` file (drop into `presets/`) and its `index.json` entry (paste
   * into the catalogue's `extensions` array). `meta` carries the contributor's
   * name/author/description and optional Russian translation, collected by the
   * export dialog; dependencies are the installed extensions the preset uses.
   */
  private downloadPresetFiles(preset: Preset, meta: PresetExportMeta) {
    const deps = presetDependencyIds(preset, (id) => this.plugin.extensions.has(id));
    const updated = new Date().toISOString().slice(0, 10);
    const ext = presetExtensionFrom(preset, deps, updated, meta);
    const entry = presetIndexEntryFrom(ext);
    this.downloadJson(`${ext.id}.json`, ext);
    // Stagger the second download so the two saves don't race in the same tick.
    window.setTimeout(() => this.downloadJson(`${ext.id}-index-entry.json`, entry), 150);
    new Notice(t.presetExportedNotice(ext.storeName));
  }

  /** Download an object as a pretty-printed JSON file. */
  private downloadJson(filename: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    // Create the anchor attached to the active document's body (createEl appends to
    // the node it's called on), and defer the revoke. Clicking a detached anchor or
    // revoking the object URL synchronously can drop the download on some Electron
    // builds (notably macOS/Linux), even though it happens to work on Windows.
    const a = activeDocument.body.createEl("a");
    a.href = url;
    a.download = filename;
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  renderPreset(parent: HTMLElement, preset: Preset) {
    const isActive = preset.id === this.plugin.settings.activePresetId;
    const card = parent.createDiv({ cls: `wcp-preset-card${isActive ? " is-active" : ""}` });
    card.dataset.presetId = preset.id;

    // ── Header ──────────────────────────────────────────────────────────────
    const header = card.createDiv({ cls: "wcp-preset-header" });

    // Status badge — always shown as an icon. Active is highlighted; inactive is
    // faded and clickable to make this preset active. The status text lives in
    // the tooltip.
    const badge = header.createSpan({
      cls: `wcp-active-badge${isActive ? "" : " is-inactive"}`,
    });
    setIcon(badge, "whole-word");
    setTooltip(badge, isActive ? t.badgeActive : t.badgeInactive, { placement: "top" });
    if (!isActive) {
      badge.addEventListener("click", handle(async () => {
        await this.plugin.activatePreset(preset.id);
        this.rerenderPresets();
      }));
    }

    const nameInput = header.createEl("input", { type: "text" });
    nameInput.value = preset.name;
    nameInput.placeholder = t.inputNamePlaceholder;
    nameInput.addClass("wcp-name-input");
    nameInput.addEventListener("change", handle(async () => {
      preset.name = nameInput.value.trim() || t.unnamedPreset;
      await this.save();
    }));

    const visBtn = header.createEl("button");
    setIcon(visBtn, "eye");
    setTooltip(visBtn, t.btnStatusBarVisibilityTooltip, { placement: "top" });
    visBtn.addClass("wcp-btn", "wcp-btn-visibility");
    visBtn.addEventListener("click", () => new StatusBarVisibilityModal(this.plugin, preset).open());

    const dupBtn = header.createEl("button");
    setIcon(dupBtn, "copy");
    setTooltip(dupBtn, t.btnDuplicateTooltip, { placement: "top" });
    dupBtn.addClass("wcp-btn", "wcp-btn-duplicate");
    dupBtn.addEventListener("click", handle(() => this.duplicatePreset(preset)));

    // Export relies on a Blob/<a download> file save, which only works on the
    // Electron desktop app — Obsidian mobile (Capacitor/WebView) can't honour it,
    // so the Share button is hidden there rather than offering a dead action.
    if (!Platform.isMobile) {
      const shareBtn = header.createEl("button");
      setIcon(shareBtn, "share-2");
      setTooltip(shareBtn, t.btnShareTooltip, { placement: "top" });
      shareBtn.addClass("wcp-btn", "wcp-btn-share");
      shareBtn.addEventListener("click", () => this.exportPreset(preset));
    }

    const delBtn = header.createEl("button");
    setIcon(delBtn, "trash-2");
    setTooltip(delBtn, t.btnDeleteTooltip, { placement: "top" });
    delBtn.addClass("wcp-btn", "wcp-btn-delete");
    delBtn.addEventListener("click", () => {
      new DeleteConfirmModal(this.plugin.app, preset.name, handle(async () => {
        this.plugin.removePresetCommand(preset);
        this.plugin.settings.presets = this.plugin.settings.presets.filter((p) => p.id !== preset.id);
        if (this.plugin.settings.activePresetId === preset.id) {
          this.plugin.settings.activePresetId = this.plugin.settings.presets[0]?.id ?? "";
        }
        await this.save();
        this.rerenderPresets();
      })).open();
    });

    // ── Words per page ──────────────────────────────────────────────────────
    const wppRow = card.createDiv({ cls: "wcp-wpp-row" });
    wppRow.createSpan({ text: t.wppLabel, cls: "wcp-wpp-label" });

    const wppInput = wppRow.createEl("input", { type: "number" });
    wppInput.value = String(preset.wordsPerPage);
    wppInput.min = "0";
    wppInput.addClass("wcp-wpp-input");
    wppRow.createSpan({ text: t.wppSuffix, cls: "wcp-wpp-suffix" });

    // ── Reading time speed (its own row) ─────────────────────────────────────
    const readingRow = card.createDiv({ cls: "wcp-wpp-row" });
    readingRow.createSpan({ text: t.readingTimeLabel, cls: "wcp-wpp-label" });
    const readingSelect = readingRow.createEl("select", { cls: "dropdown" });
    const readingSpeeds: { wpm: number; label: string }[] = [
      { wpm: 250, label: t.readingSpeedAverage },
      { wpm: 400, label: t.readingSpeedFast },
      { wpm: 150, label: t.readingSpeedComplex },
    ];
    for (const { wpm, label } of readingSpeeds) {
      readingSelect.createEl("option", { text: label, value: String(wpm) });
    }
    readingSelect.value = String(preset.readingWpm);
    readingSelect.addEventListener("change", handle(async () => {
      const wpm = parseInt(readingSelect.value, 10);
      if (!isNaN(wpm) && wpm > 0) preset.readingWpm = wpm;
      await this.save();
    }));

    // The "Pages" toggle chip and the words-per-page input turn red when pages
    // are enabled but the per-page count is 0 (which would make the metric
    // meaningless, so it is also hidden from the counter).
    let pagesChip: HTMLElement | null = null;
    const refreshPagesValidity = () => {
      const invalid = preset.showPages && preset.wordsPerPage <= 0;
      wppInput.toggleClass("wcp-invalid", invalid);
      pagesChip?.toggleClass("wcp-invalid", invalid);
    };

    wppInput.addEventListener("change", handle(async () => {
      const n = parseInt(wppInput.value);
      if (!isNaN(n) && n >= 0) { preset.wordsPerPage = n; }
      refreshPagesValidity();
      await this.save();
    }));

    // ── Status bar metrics ──────────────────────────────────────────────────
    // Header, description and the metric-extensions dropdown form one block.
    this.renderSectionHeaderWithConnect(card, t.sectionStatusBar, t.sectionStatusBarNote, preset, "metric");

    const visGrid = card.createDiv({ cls: "wcp-toggle-grid" });
    for (const key of Object.keys(t.toggles) as (keyof typeof t.toggles)[]) {
      const chip = this.renderToggleChip(visGrid, preset, key, t.toggles[key].label, t.toggles[key].hint, () => {
        if (key === "showPages") refreshPagesValidity();
      });
      if (key === "showPages") pagesChip = chip;
    }
    // Connected metric extensions appear as toggles in the same grid.
    for (const def of this.plugin.extensions.metricList()) {
      if (this.extConnected(preset, def)) this.renderExtToggle(visGrid, preset, def);
    }

    refreshPagesValidity();

    // ── Word count options ──────────────────────────────────────────────────
    // Header, description and the setting-extensions dropdown form one block.
    this.renderSectionHeaderWithConnect(card, t.sectionWordCountOptions, t.sectionWordCountOptionsNote, preset, "setting");

    const wcGrid = card.createDiv({ cls: "wcp-toggle-grid-wide" });
    for (const key of Object.keys(t.wordCountOptions) as (keyof typeof t.wordCountOptions)[]) {
      this.renderToggleChip(wcGrid, preset, key, t.wordCountOptions[key].label, t.wordCountOptions[key].hint);
    }
    // Connected setting extensions appear as toggles in the same grid.
    for (const def of this.plugin.extensions.settingList()) {
      if (this.extConnected(preset, def)) this.renderExtToggle(wcGrid, preset, def);
    }

    // ── Warnings & goals ──────────────────────────────────────────────────────
    this.renderLimits(card.createDiv(), preset);
  }

  // ── Extension connections ───────────────────────────────────────────────────

  /** Whether an extension is enabled (connected) for this preset. */
  private extConnected(preset: Preset, def: RegistryExtension): boolean {
    return def.type === "metric"
      ? this.plugin.extensions.metricEnabled(preset, def.id)
      : this.plugin.extensions.settingEnabled(preset, def.id);
  }

  /** Set an extension's connected/enabled flag for this preset. */
  private setExtConnected(preset: Preset, def: RegistryExtension, on: boolean): void {
    if (def.type === "metric") {
      if (!preset.extMetrics) preset.extMetrics = {};
      preset.extMetrics[def.id] = on;
    } else {
      if (!preset.extSettings) preset.extSettings = {};
      preset.extSettings[def.id] = on;
    }
  }

  /**
   * One container holding three stacked elements: a section header (Counter
   * metrics / Advanced settings), its description, and a dropdown that connects an
   * installed extension of the matching type. The dropdown is always shown —
   * disabled when there's nothing to add. Its placeholder prompts to install
   * extensions first when none of this type are installed.
   */
  private renderSectionHeaderWithConnect(
    parent: HTMLElement, title: string, note: string, preset: Preset, type: "metric" | "setting"
  ) {
    const head = parent.createDiv({ cls: "wcp-section-head" });
    head.createEl("p", { text: title, cls: "wcp-section-header" });
    // Description and the connect dropdown share one row (stacking on narrow screens).
    const body = head.createDiv({ cls: "wcp-section-head-body" });
    body.createEl("p", { text: note, cls: "wcp-section-note" });

    const installed = type === "metric" ? this.plugin.extensions.metricList() : this.plugin.extensions.settingList();
    const available = installed.filter((def) => !this.extConnected(preset, def));

    const placeholder = installed.length === 0
      ? t.connectInstallFirst
      : type === "metric" ? t.connectAddMetric : t.connectAddSetting;

    const select = body.createEl("select", { cls: "dropdown wcp-ext-connect-select" });
    select.createEl("option", { text: placeholder, value: "" });
    for (const def of available) {
      select.createEl("option", { text: this.plugin.extensions.loc(def, "toggleLabel") ?? def.toggleLabel, value: def.id });
    }
    select.value = "";
    select.disabled = available.length === 0;
    select.addEventListener("change", handle(async () => {
      const def = available.find((d) => d.id === select.value);
      if (!def) return;
      this.setExtConnected(preset, def, true);
      await this.save();
      this.rerenderPresets();
    }));
  }

  /** A connected extension shown as a toggle in a grid; turning it off disconnects. */
  private renderExtToggle(grid: HTMLElement, preset: Preset, def: RegistryExtension) {
    const row = grid.createDiv({ cls: "wcp-toggle-chip" });
    const hint = this.plugin.extensions.loc(def, "hint") ?? def.hint;
    if (hint) setTooltip(row, hint, { placement: "top" });
    row.createSpan({ text: this.plugin.extensions.loc(def, "toggleLabel") ?? def.toggleLabel, cls: "wcp-toggle-label" });
    row.createDiv({ cls: "checkbox-container is-enabled" });
    row.addEventListener("click", handle(async () => {
      this.setExtConnected(preset, def, false);
      await this.save();
      this.rerenderPresets();
    }));
  }

  renderLimits(container: HTMLElement, preset: Preset) {
    container.empty();
    this.sectionHeader(container, t.limitsTitle);

    // Description and the add buttons share one container.
    const head = container.createDiv({ cls: "wcp-limit-head" });
    head.createEl("p", { text: t.limitsDesc, cls: "wcp-section-note" });

    // Buttons to add a new (metric-less) rule of each kind.
    const addRule = (kind: LimitKind) => handle(async () => {
      preset.rules.push({ metric: "", threshold: 0, kind });
      await this.save();
      this.rerenderPresets();
    });

    const btnRow = head.createDiv({ cls: "wcp-limit-buttons" });
    btnRow.createEl("button", { text: t.addWarning }).addEventListener("click", addRule("warning"));
    btnRow.createEl("button", { text: t.addGoal }).addEventListener("click", addRule("goal"));

    // A subsection (with its title) only appears once it has at least one rule.
    this.renderRuleGroup(container, preset, "warning", t.warningsSubtitle);
    this.renderRuleGroup(container, preset, "goal", t.goalsSubtitle);
  }

  private renderRuleGroup(container: HTMLElement, preset: Preset, kind: LimitKind, title: string) {
    const rules = preset.rules.filter((r) => r.kind === kind);
    if (rules.length === 0) return;
    container.createEl("p", { text: title, cls: "wcp-limit-subhead" });
    for (const rule of rules) this.renderRuleRow(container, preset, rule);
  }

  /** The other-kind rule sharing this rule's metric, if any (warning ↔ goal). */
  private pairedRule(preset: Preset, rule: LimitRule): LimitRule | undefined {
    if (rule.metric === "") return undefined;
    return preset.rules.find((r) => r !== rule && r.metric === rule.metric && r.kind !== rule.kind);
  }

  /** Keep the invariant warning.threshold ≥ goal.threshold for a metric's pair. */
  private clampToPair(rule: LimitRule, paired: LimitRule | undefined) {
    if (!paired || paired.threshold <= 0) return;
    if (rule.kind === "warning" && rule.threshold < paired.threshold) rule.threshold = paired.threshold;
    if (rule.kind === "goal" && rule.threshold > paired.threshold) rule.threshold = paired.threshold;
  }

  /** Whether a metric's threshold may use a decimal place: pages, or a ratio
   *  extension metric (which produces fractional values). */
  private allowsDecimalThreshold(metric: string): boolean {
    return metric === "pages" || this.plugin.extensions.getMetric(metric)?.count.mode === "ratio";
  }

  private renderRuleRow(container: HTMLElement, preset: Preset, rule: LimitRule) {
    const row = container.createDiv({ cls: "wcp-limit-item" });

    // Metric dropdown — offers metrics not already claimed by another rule of the
    // same kind (a metric may still carry one warning and one goal at once).
    const taken = new Set(
      preset.rules.filter((r) => r !== rule && r.kind === rule.kind).map((r) => r.metric)
    );
    const select = row.createEl("select", { cls: "dropdown" });
    if (rule.metric === "") select.createEl("option", { text: t.limitSelectMetric, value: "" });
    for (const k of METRIC_ORDER) {
      if (taken.has(k)) continue;
      select.createEl("option", { text: t.toggles[METRIC_SHOW_KEY[k] as keyof typeof t.toggles].label, value: k });
    }
    // Installed extension metrics can carry warnings/goals too.
    for (const def of this.plugin.extensions.metricList()) {
      if (taken.has(def.id)) continue;
      select.createEl("option", { text: this.plugin.extensions.loc(def, "toggleLabel") ?? def.toggleLabel, value: def.id });
    }
    select.value = rule.metric;
    select.addEventListener("change", handle(async () => {
      rule.metric = select.value;
      // Whole-number thresholds, except for decimal metrics (pages, ratio extensions).
      if (!this.allowsDecimalThreshold(rule.metric)) rule.threshold = Math.round(rule.threshold);
      this.clampToPair(rule, this.pairedRule(preset, rule));
      await this.save();
      this.rerenderPresets(); // re-render so the chosen metric drops out of other dropdowns
    }));

    // Threshold — bounded so a warning can't drop below its goal (and vice versa).
    // Decimal metrics (pages, ratio extensions) allow one decimal place; the rest
    // are integer.
    const allowsDecimal = this.allowsDecimalThreshold(rule.metric);
    const paired = this.pairedRule(preset, rule);
    const input = row.createEl("input", { type: "number" });
    input.step = allowsDecimal ? "0.1" : "1";
    input.min = rule.kind === "warning" && paired && paired.threshold > 0 ? String(paired.threshold) : "0";
    if (rule.kind === "goal" && paired && paired.threshold > 0) input.max = String(paired.threshold);
    input.value = String(rule.threshold);
    input.addEventListener("change", handle(async () => {
      let n = Number(input.value);
      if (!isFinite(n) || n < 0) n = 0;
      // Round to one decimal for pages, to a whole number otherwise.
      rule.threshold = allowsDecimal ? Math.round(n * 10) / 10 : Math.round(n);
      this.clampToPair(rule, paired);
      input.value = String(rule.threshold);
      await this.save();
      if (paired) this.rerenderPresets(); // refresh the paired input's min/max hint
    }));

    // Delete
    const del = row.createEl("button");
    setIcon(del, "trash-2");
    setTooltip(del, t.btnRemoveLimit, { placement: "top" });
    del.addClass("wcp-btn", "wcp-btn-delete");
    del.addEventListener("click", handle(async () => {
      preset.rules = preset.rules.filter((r) => r !== rule);
      await this.save();
      this.rerenderPresets();
    }));
  }

  // ── UI helpers ────────────────────────────────────────────────────────────

  sectionHeader(parent: HTMLElement, text: string) {
    parent.createEl("p", { text, cls: "wcp-section-header" });
  }

  renderToggleChip(parent: HTMLElement, preset: Preset, key: keyof Preset, label: string, hint?: string, onChange?: () => void): HTMLElement {
    const row = parent.createDiv({ cls: "wcp-toggle-chip" });
    if (hint) setTooltip(row, hint, { placement: "top" });

    row.createSpan({ text: label, cls: "wcp-toggle-label" });

    const toggle = row.createDiv({ cls: "checkbox-container" });
    if (preset[key]) toggle.addClass("is-enabled");

    row.addEventListener("click", handle(async () => {
      (preset[key] as boolean) = !(preset[key] as boolean);
      toggle.toggleClass("is-enabled", preset[key] as boolean);
      onChange?.();
      await this.save();
    }));

    return row;
  }
}
