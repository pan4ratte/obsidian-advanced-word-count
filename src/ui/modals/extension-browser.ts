import { Modal, Notice, Platform, setIcon, setTooltip } from "obsidian";
import { t } from "../../locales";
import type WordCountPlugin from "../../main";
import { ExtensionIndexEntry, I18n } from "../../extensions";

import { handle } from "../utils";

import { ExtUninstallConfirmModal } from "./ext-uninstall-confirm";

type ExtTypeFilter = "all" | "metric" | "setting" | "preset" | "local";

export class ExtensionBrowserModal extends Modal {
  private plugin: WordCountPlugin;
  // Called after an install/uninstall so the settings page behind the modal can refresh.
  private onChanged: () => void;
  private entries: ExtensionIndexEntry[] = [];
  private filter = "";
  private typeFilter: ExtTypeFilter = "all";
  private chipsEl: HTMLElement;
  // Desktop-only affordances: chevrons at the edges of the filter row. The right one
  // shows while the row isn't scrolled to its end, the left one while it's scrolled
  // away from its start. The observer recomputes their visibility on resize.
  private chipsMoreBtn?: HTMLElement;
  private chipsLessBtn?: HTMLElement;
  private chipsResize?: ResizeObserver;
  private listEl: HTMLElement;
  private state: "loading" | "ready" | "error" = "loading";
  // Set whenever an install/uninstall changes the registry. The settings page is
  // re-rendered again on close (see onClose): re-rendering while this modal is
  // still on top doesn't reliably refresh the dropdowns behind it.
  private dirty = false;

  constructor(plugin: WordCountPlugin, onChanged: () => void) {
    super(plugin.app);
    this.plugin = plugin;
    // Wrap the page-refresh callback so every install/uninstall also flags the modal
    // dirty; onClose then re-renders the settings page once this modal is gone.
    this.onChanged = () => { this.dirty = true; onChanged(); };
  }

  onOpen() {
    const { contentEl } = this;
    // The inset padding lives on the outer .modal element, not .modal-content, so
    // scope the override there.
    this.modalEl.addClass("wcp-ext-modal");
    contentEl.createEl("h3", { text: t.extModalTitle, cls: "wcp-ext-title" });

    const search = contentEl.createEl("input", { type: "text", cls: "wcp-ext-search" });
    search.placeholder = t.extSearchPlaceholder;
    search.addEventListener("input", () => {
      this.filter = search.value.trim().toLowerCase();
      this.renderChips();
      this.renderList();
    });

    const filtersWrap = contentEl.createDiv({ cls: "wcp-ext-filters-wrap" });
    this.chipsEl = filtersWrap.createDiv({ cls: "wcp-ext-filters" });
    // A mouse wheel emits only vertical deltas, which the browser sends to the
    // nearest vertically-scrollable ancestor — so hovering this horizontal-only
    // row and spinning the wheel did nothing. Translate a predominantly-vertical
    // wheel into horizontal movement; touchpads (horizontal deltas) keep scrolling
    // the row natively and are left untouched.
    this.chipsEl.addEventListener("wheel", (evt) => {
      if (Math.abs(evt.deltaY) <= Math.abs(evt.deltaX)) return;
      const el = this.chipsEl;
      if (el.scrollWidth <= el.clientWidth) return; // nothing to scroll
      evt.preventDefault();
      el.scrollLeft += evt.deltaY;
    }, { passive: false });

    // On desktop the filter row can be cut off (the scrollbar is hidden), so themes
    // with wider chips hide chips at the edges. A chevron at each cut-off edge signals
    // there's more and scrolls to reveal it on click. Touch devices scroll the row
    // directly, so the affordances are desktop-only.
    if (Platform.isDesktop) {
      this.chipsLessBtn = filtersWrap.createEl("button", { cls: "wcp-ext-filters-less" });
      setIcon(this.chipsLessBtn, "chevron-left");
      this.chipsLessBtn.addEventListener("click", () => {
        this.chipsEl.scrollTo({ left: 0, behavior: "smooth" });
      });
      this.chipsMoreBtn = filtersWrap.createEl("button", { cls: "wcp-ext-filters-more" });
      setIcon(this.chipsMoreBtn, "chevron-right");
      this.chipsMoreBtn.addEventListener("click", () => {
        this.chipsEl.scrollTo({ left: this.chipsEl.scrollWidth, behavior: "smooth" });
      });
      this.chipsEl.addEventListener("scroll", () => this.updateChipsOverflow());
      // clientWidth changes (modal/window resize) can create or remove the overflow.
      this.chipsResize = new ResizeObserver(() => this.updateChipsOverflow());
      this.chipsResize.observe(this.chipsEl);
    }
    this.renderChips();

    this.listEl = contentEl.createDiv({ cls: "wcp-ext-list" });
    this.renderList();
    void this.load();
  }

  /**
   * Whether an entry matches the current search text (type filter aside). Matches
   * against the localized name/description shown in the list as well as the base
   * (English) values, so typing in the active locale finds what's on screen.
   */
  private matchesSearch(e: ExtensionIndexEntry): boolean {
    const f = this.filter;
    if (!f) return true;
    const loc = this.plugin.extensions;
    const hit = (s: string | undefined) => !!s && s.toLowerCase().includes(f);
    return (
      hit(e.storeName) ||
      hit(loc.loc(e, "storeName")) ||
      hit(e.description) ||
      hit(loc.loc(e, "description")) ||
      hit(e.author) ||
      hit(e.id)
    );
  }

  /**
   * Type filter chips: All / Metrics / Advanced settings / Presets. Each chip shows
   * how many catalogue entries it would yield for the current search — e.g.
   * "Metrics (12)" — so the count is independent of the selected type and updates as
   * you type. Counts are only shown once the catalogue has loaded.
   */
  private renderChips() {
    this.chipsEl.empty();
    const ready = this.state === "ready";
    const matched = ready ? this.entries.filter((e) => this.matchesSearch(e)) : [];
    const localMatched = this.localEntries().filter((e) => this.matchesSearch(e));
    const countOf = (value: ExtTypeFilter) =>
      value === "local"
        ? localMatched.length
        : value === "all"
          ? matched.length
          : matched.filter((e) => e.type === value).length;
    const chips: { value: ExtTypeFilter; label: string }[] = [
      { value: "all", label: t.extFilterAll },
      { value: "metric", label: t.extFilterMetrics },
      { value: "setting", label: t.extFilterSettings },
      { value: "preset", label: t.extFilterPresets },
    ];
    // Local extension testing is a desktop-only developer feature.
    if (!Platform.isMobile) chips.push({ value: "local", label: t.extFilterLocal });
    for (const { value, label } of chips) {
      const chip = this.chipsEl.createEl("button", { cls: "wcp-ext-filter" });
      chip.appendText(label);
      // Local counts come from installed files (no network), so they show even while
      // the remote catalogue is still loading or failed to load.
      if (ready || value === "local") chip.createSpan({ text: `(${countOf(value)})`, cls: "wcp-ext-filter-count" });
      if (this.typeFilter === value) chip.addClass("is-active");
      chip.addEventListener("click", () => {
        this.typeFilter = value;
        this.renderChips();
        this.renderList();
      });
    }
    // The chip set just changed, so the row's overflow may have too.
    this.updateChipsOverflow();
  }

  /**
   * Toggle the edge chevrons by scroll position: the right one while there's more to
   * the right, the left one while scrolled away from the start (1px slack absorbs
   * sub-pixel rounding). A no-op when the buttons don't exist (mobile, or before
   * they're created).
   */
  private updateChipsOverflow() {
    if (!this.chipsMoreBtn) return;
    const el = this.chipsEl;
    this.chipsMoreBtn.toggleClass("is-visible", el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    this.chipsLessBtn?.toggleClass("is-visible", el.scrollLeft > 1);
  }

  /** Fetch the catalogue index, updating the list through its load states. */
  private async load() {
    this.state = "loading";
    this.renderList();
    try {
      this.entries = await this.plugin.extensionManager.fetchIndex();
      this.state = "ready";
    } catch {
      this.state = "error";
    }
    this.renderChips(); // counts become available once the catalogue is loaded
    this.renderList();
  }

  private renderList() {
    const list = this.listEl;
    list.empty();

    // The "Local" filter is independent of the remote catalogue: a pinned "add from
    // file" card on top, then the locally-installed extensions.
    if (this.typeFilter === "local") {
      this.renderLocalIntroCard(list);
      const locals = this.localEntries().filter((e) => this.matchesSearch(e));
      for (const entry of locals) this.renderCard(list, entry);
      return;
    }

    if (this.state === "loading") {
      list.createEl("p", { text: t.extLoading, cls: "wcp-ext-status" });
      return;
    }
    if (this.state === "error") {
      list.createEl("p", { text: t.extLoadError, cls: "wcp-ext-status" });
      const retry = list.createEl("button", { text: t.extRetry });
      retry.addClass("mod-cta");
      retry.addEventListener("click", () => void this.load());
      return;
    }
    if (this.entries.length === 0) {
      list.createEl("p", { text: t.extEmptyCatalogue, cls: "wcp-ext-status" });
      return;
    }

    const matchesType = (e: ExtensionIndexEntry) =>
      this.typeFilter === "all" || e.type === this.typeFilter;

    const shown = this.entries.filter((e) => this.matchesSearch(e) && matchesType(e));
    if (shown.length === 0) {
      list.createEl("p", { text: t.extNoResults, cls: "wcp-ext-status" });
      return;
    }

    for (const entry of shown) this.renderCard(list, entry);
  }

  /**
   * Locally-installed extensions as catalogue-shaped rows. A stored Extension carries
   * every field a card reads (id, names, author, type, i18n), so the existing card
   * renderer handles them unchanged.
   */
  private localEntries(): ExtensionIndexEntry[] {
    return this.plugin.extensionManager.localExtensions();
  }

  /**
   * The pinned card at the top of the "Local" filter: explains the flow and offers a
   * folder-open button that picks a JSON file and installs it as a local extension.
   * Reuses the standard card markup so it sits flush with the list below.
   */
  private renderLocalIntroCard(parent: HTMLElement) {
    const card = parent.createDiv({ cls: "wcp-ext-card wcp-ext-local-intro" });
    const main = card.createDiv({ cls: "wcp-ext-card-main" });
    const head = main.createDiv({ cls: "wcp-ext-card-head" });
    head.createSpan({ text: t.extLocalIntroTitle, cls: "wcp-ext-name" });
    main.createEl("p", { text: t.extLocalIntroDesc, cls: "wcp-ext-desc" });

    // No author to credit, so the button takes the whole width of the bar.
    const actions = this.renderCardFooter(card);
    const add = actions.createEl("button", { cls: "wcp-ext-install" });
    setIcon(add, "folder-open");
    setTooltip(add, t.extLocalAdd, { placement: "top" });
    add.addEventListener("click", () => this.pickLocalFile());
  }

  /**
   * Open a file picker, read the chosen JSON and install it as a local extension.
   * The hidden input is created on demand (so the native dialog opens from this user
   * gesture) and removed once it fires.
   */
  private pickLocalFile() {
    const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const input = this.contentEl.createEl("input", { type: "file", cls: "wcp-ext-file-input" });
    input.accept = ".json,application/json";
    input.addEventListener("change", handle(async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        const ext = await this.plugin.extensionManager.installLocal(JSON.parse(await file.text()));
        new Notice(t.extLocalInstalledNotice(this.storeName(ext)));
        this.onChanged();
        this.renderChips();
        this.renderList();
      } catch (e) {
        new Notice(t.extLocalInstallFailed(message(e)));
      }
    }));
    input.click();
  }

  /**
   * An extension's display name in the active locale — what the card shows, and so
   * what every notice about it must say too.
   */
  private storeName(entry: { storeName: string; i18n?: I18n }): string {
    return this.plugin.extensions.loc(entry, "storeName") ?? entry.storeName;
  }

  /**
   * The row along the foot of a card: whose work the extension is, then what to do
   * with it. The credit shares the bar with the buttons rather than sitting up in
   * the description — the space the buttons don't need is its own.
   */
  private renderCardFooter(card: HTMLElement, author?: string): HTMLElement {
    const actions = card.createDiv({ cls: "wcp-ext-actions" });
    // Marked on the row rather than asked of its contents, so the buttons know
    // whether they are sharing the bar or filling it.
    if (author) {
      actions.addClass("is-credited");
      actions.createSpan({ text: t.extByAuthor(author), cls: "wcp-ext-author" });
    }
    return actions;
  }

  private renderCard(parent: HTMLElement, entry: ExtensionIndexEntry) {
    const card = parent.createDiv({ cls: "wcp-ext-card" });

    // Top: name + type icon, then the description. The author goes in the footer.
    const main = card.createDiv({ cls: "wcp-ext-card-main" });
    const head = main.createDiv({ cls: "wcp-ext-card-head" });
    head.createSpan({ text: this.storeName(entry), cls: "wcp-ext-name" });
    const icon = head.createSpan({ cls: "wcp-ext-type-icon" });
    const typeIcon = entry.type === "metric" ? "whole-word" : entry.type === "preset" ? "package" : "sliders-horizontal";
    const typeLabel = entry.type === "metric" ? t.extTypeMetric : entry.type === "preset" ? t.extTypePreset : t.extTypeSetting;
    setIcon(icon, typeIcon);
    setTooltip(icon, typeLabel, { placement: "top" });
    main.createEl("p", { text: this.plugin.extensions.loc(entry, "description") ?? entry.description, cls: "wcp-ext-desc" });

    // Presets install differently (they add a preset + pull in the extensions they
    // use), so they get their own single "Add" action and skip the install-state UI.
    if (entry.type === "preset") {
      this.renderPresetActions(this.renderCardFooter(card, entry.author), entry);
      return;
    }

    const installed = this.plugin.extensionManager.isInstalled(entry.id);
    // Highlight installed extensions: the type icon and title pick up the accent color.
    if (installed) card.addClass("is-installed");
    const installedDate = this.plugin.extensionManager.installedDate(entry.id);
    // Update available when the catalogue's ISO date is newer than the installed
    // copy's (ISO dates compare correctly as strings).
    const updatable = installed && !!entry.updated && !!installedDate && entry.updated > installedDate;
    const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

    // The foot of the card: the credit, then the actions (neutral by default,
    // accent/red only on hover).
    const actions = this.renderCardFooter(card, entry.author);

    // Install (not installed) or Update (catalogue copy is newer). Icon-only; the
    // label lives in the tooltip.
    if (!installed || updatable) {
      const primary = actions.createEl("button", { cls: "wcp-ext-install" });
      setIcon(primary, updatable ? "refresh-cw" : "download");
      setTooltip(primary, updatable ? t.extUpdate : t.extInstall, { placement: "top" });
      primary.addEventListener("click", handle(async () => {
        primary.disabled = true;
        setTooltip(primary, t.extInstalling, { placement: "top" });
        try {
          // Pass the loaded catalogue so dependencies resolve without a re-fetch.
          const installed = await this.plugin.extensionManager.installFromIndex(entry, this.entries);
          const deps = installed.length - 1; // the rest of the batch are pulled-in dependencies
          const name = this.storeName(entry);
          new Notice(deps > 0 ? t.extInstalledWithDepsNotice(name, deps) : t.extInstalledNotice(name));
          this.onChanged();
          this.renderList(); // rebuild so install states refresh
        } catch (e) {
          new Notice(t.extInstallFailed(message(e)));
          this.renderList();
        }
      }));
    }

    // Uninstall (anything currently installed). Trash icon; label in the tooltip.
    if (installed) {
      const uninstall = actions.createEl("button", { cls: "wcp-ext-uninstall" });
      setIcon(uninstall, "trash-2");
      setTooltip(uninstall, t.extUninstall, { placement: "top" });

      const doUninstall = handle(async () => {
        uninstall.disabled = true;
        try {
          await this.plugin.extensionManager.uninstall(entry.id);
          new Notice(t.extUninstalledNotice(this.storeName(entry)));
          this.onChanged();
          this.renderChips(); // local count chip reflects the removal
          this.renderList();
        } catch (e) {
          new Notice(t.extUninstallFailed(message(e)));
          this.renderList();
        }
      });

      uninstall.addEventListener("click", () => {
        // Warn first if other installed extensions depend on this one.
        const dependents = this.plugin.extensionManager.dependents(entry.id);
        if (dependents.length === 0) {
          doUninstall();
          return;
        }
        const names = dependents
          .map((d) => this.storeName(d))
          .join(", ");
        new ExtUninstallConfirmModal(this.plugin.app, this.storeName(entry), names, doUninstall).open();
      });
    }
  }

  /**
   * A preset card's single "Add" action: download the extensions the preset uses,
   * then add the preset to the user's preset list (activating it if none is active).
   */
  private renderPresetActions(actions: HTMLElement, entry: ExtensionIndexEntry) {
    const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const add = actions.createEl("button", { cls: "wcp-ext-install" });
    setIcon(add, "download");
    setTooltip(add, t.extInstallPreset, { placement: "top" });
    add.addEventListener("click", handle(async () => {
      add.disabled = true;
      setTooltip(add, t.extInstalling, { placement: "top" });
      try {
        // Pass the loaded catalogue so the preset's extensions resolve without a re-fetch.
        const { preset, extCount } = await this.plugin.extensionManager.installPresetFromIndex(entry, this.entries);
        this.plugin.settings.presets.unshift(preset);
        if (!this.plugin.getActivePreset()) this.plugin.settings.activePresetId = preset.id;
        this.plugin.refreshPresetCommands();
        await this.plugin.saveSettings();
        this.plugin.updateCount();
        new Notice(t.extPresetInstalledNotice(this.storeName(entry), extCount));
        this.onChanged();
        this.renderList();
      } catch (e) {
        new Notice(t.extInstallFailed(message(e)));
        this.renderList();
      }
    }));
  }

  onClose() {
    this.chipsResize?.disconnect();
    this.contentEl.empty();
    // Re-render the settings page now the modal is closed (and the settings tab is
    // front-most again), so freshly installed extensions — local or from the
    // catalogue — reliably show up in each preset's connect dropdowns.
    if (this.dirty) this.onChanged();
  }
}
