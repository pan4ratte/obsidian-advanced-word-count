import { ItemView, Platform, WorkspaceLeaf, setIcon, setTooltip } from "obsidian";
import { t } from "../locales";
import type WordCountPlugin from "../main";
import {
  VIEW_TYPE_METRICS,
  Preset,
  WarnLevel,
  LimitWarningStyle,
  metricRows,
  surfaceWarnLevel,
  surfaceShowsLimits,
  effectiveMetricOrder,
  presetLayout,
  nextLayout,
  reorderMetrics,
} from "../metrics";

// Geometry of the progress outline drawn over a metric block. The radius matches
// .wcp-metric-block's border-radius and the width its border; both live here as
// numbers because the dash length has to be computed from them in JS.
const RING_STROKE = 2;
const RING_RADIUS = 8;

// The dial beside the value, in the units of its own viewBox — which
// .wcp-limit-circle then scales to the digits' height, dash length and all. The
// radius leaves just room for half the stroke (2.75, set in styles.css), so the
// drawn ring fills the box and is exactly as tall as the digits.
const CIRCLE_BOX = 16;
const CIRCLE_RADIUS = 6.6;

/**
 * A block's progress meter, in whichever shape the limit style asks for.
 *
 * A "ring" (the whole outline) and a "circle" (the corner dial) are both strokes
 * drawn part-way round, so they differ only in what gets measured: the ring's
 * length depends on the block's pixel size, while the dial's is fixed by its own
 * viewBox. A "fill" — the bar along the bottom edge, or the wash behind the
 * block — is a plain element whose percentage width says everything.
 */
type Meter =
  | { kind: "ring" | "circle"; svg: SVGSVGElement; shape: SVGElement; len: number; progress: number }
  | { kind: "fill"; fill: HTMLElement; progress: number };

export class MetricsView extends ItemView {
  private plugin: WordCountPlugin;
  // Signature of the currently rendered structure; while it stays the same we
  // update blocks in place so CSS color transitions can animate.
  private gridSig: string | null = null;
  // Keyed by metric id (built-in MetricKey or extension metric id).
  private blockRefs: Map<string, { block: HTMLElement; value: HTMLElement; text: string }> = new Map();
  // Progress meters, keyed by the block each belongs to. Empty in the "color"
  // limit style. Keyed by element because the resize observer below has a block
  // in hand and needs its meter back.
  private meters: Map<HTMLElement, Meter> = new Map();
  // Watches every ringed block: the dash length is measured in pixels, so it has
  // to be recomputed whenever the pane is resized or the layout changes.
  private ringResize: ResizeObserver | null = null;
  // Metric currently being dragged for reorder (desktop only), or null.
  private dragKey: string | null = null;
  // Where each block stood just before the layout button was pressed, so the
  // rebuild that follows can animate the blocks from there. See playLayoutFlip.
  private flipFrom: Map<string, DOMRect> | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: WordCountPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string { return VIEW_TYPE_METRICS; }
  getDisplayText(): string { return t.viewTitle; }
  getIcon(): string { return "whole-word"; }

  async onOpen() { this.render(); }

  private setLevel(block: HTMLElement, level: WarnLevel) {
    block.toggleClass("wcp-limit-orange", level === "orange");
    block.toggleClass("wcp-limit-red", level === "red");
    block.toggleClass("wcp-limit-green", level === "green");
  }

  // ── Progress meters ─────────────────────────────────────────────────────────

  /**
   * Attach the meter a style asks for. Both are drawn at their current fraction
   * straight away and only allowed to animate a frame later, so switching preset
   * or layout does not replay every meter filling in from nothing.
   */
  private addMeter(block: HTMLElement, style: LimitWarningStyle, progress: number) {
    if (style === "progress") this.addRing(block);
    else if (style === "circle") this.addCircle(block);
    else this.addFill(block, style === "background" ? "wcp-limit-fill-bg" : "wcp-limit-fill-bar");
    this.setProgress(block, progress);
  }

  /**
   * An SVG stroke laid over the block rather than a border: a border is all or
   * nothing, while a stroke can be dashed, and a <rect>'s outline conveniently
   * begins at its top-left corner and runs clockwise — which is the direction the
   * fill is asked to travel.
   *
   * Nothing is drawn here. The dash length is measured in pixels and the block
   * has no size until the grid around it is laid out, so the observer does the
   * first draw.
   */
  private addRing(block: HTMLElement) {
    const svg = block.createSvg("svg", { cls: "wcp-limit-ring" });
    const shape = svg.createSvg("rect");
    this.meters.set(block, { kind: "ring", svg, shape, len: 0, progress: 0 });
    this.ringResize ??= new ResizeObserver((entries) => {
      for (const entry of entries) this.sizeRing(entry.target as HTMLElement);
    });
    this.ringResize.observe(block);
  }

  /**
   * A dial beside the value: a stroked circle over a faint one.
   *
   * Unlike the outline, it is drawn complete here — its length comes from its own
   * viewBox, not from the block, so there is nothing to wait for and no observer
   * to keep. The track is drawn because the corner, unlike the block's edges, has
   * no border of its own to stand in for the unfilled part.
   */
  private addCircle(block: HTMLElement) {
    // The dial sits at the end of the value line, sized and aligned to the digits
    // (see .wcp-limit-circle in styles.css).
    const host = block.querySelector<HTMLElement>(".wcp-metric-value-line") ?? block;
    const c = CIRCLE_BOX / 2;
    const geometry = { cx: c, cy: c, r: CIRCLE_RADIUS };
    const svg = host.createSvg("svg", {
      cls: "wcp-limit-circle",
      attr: { viewBox: `0 0 ${CIRCLE_BOX} ${CIRCLE_BOX}` },
    });
    svg.createSvg("circle", { cls: "wcp-limit-circle-track", attr: geometry });
    const shape = svg.createSvg("circle", { cls: "wcp-limit-circle-arc", attr: geometry });
    const len = 2 * Math.PI * CIRCLE_RADIUS;
    shape.style.strokeDasharray = `${len} ${len}`;
    this.meters.set(block, { kind: "circle", svg, shape, len, progress: 0 });
    this.contentEl.win.requestAnimationFrame(() => svg.classList.add("is-live"));
  }

  /**
   * Something that grows left to right: the bar over the block's bottom border,
   * or the wash behind the block as a whole. `cls` is which of the two.
   *
   * A percentage width is all either takes, so unlike the strokes they need no
   * measuring and no observer — the track exists only to crop the fill to the
   * block's rounded corners.
   */
  private addFill(block: HTMLElement, cls: string) {
    const track = block.createDiv({ cls: `wcp-limit-fill ${cls}` });
    const fill = track.createDiv({ cls: "wcp-limit-fill-inner" });
    this.meters.set(block, { kind: "fill", fill, progress: 0 });
    this.contentEl.win.requestAnimationFrame(() => track.addClass("is-live"));
  }

  /**
   * Fit an outline to the block it covers and re-apply the current fraction.
   *
   * The dash pattern is one dash and one gap, each the full length of the
   * outline, so the offset alone decides how much of it is drawn — and an offset
   * is a single number, which a CSS transition can move smoothly in a way a
   * two-value dash array cannot.
   */
  private sizeRing(block: HTMLElement) {
    const ring = this.meters.get(block);
    if (ring?.kind !== "ring") return;
    // offsetWidth/Height are the border box, which is what the outline covers.
    const w = block.offsetWidth - RING_STROKE;
    const h = block.offsetHeight - RING_STROKE;
    // Not laid out yet — a collapsed pane, or a tab that has never been shown.
    // The observer fires again when it gains a size.
    if (w <= 0 || h <= 0) return;
    const first = ring.len === 0;

    // Half the stroke sits either side of the path, so inset the path by half to
    // keep the whole of it inside the block's outline.
    const inset = RING_STROKE / 2;
    const r = Math.max(0, Math.min(RING_RADIUS - inset, w / 2, h / 2));
    ring.shape.setAttribute("x", String(inset));
    ring.shape.setAttribute("y", String(inset));
    ring.shape.setAttribute("width", String(w));
    ring.shape.setAttribute("height", String(h));
    ring.shape.setAttribute("rx", String(r));
    // Perimeter of a rounded rectangle: the four straight runs plus the four
    // quarter-circles that join them.
    ring.len = 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;
    ring.shape.style.strokeDasharray = `${ring.len} ${ring.len}`;
    this.setProgress(block, ring.progress);

    // Only now may the outline animate. An unmeasured one has no dash at all, so
    // it counts as fully drawn; transitioning away from that would sweep the
    // first fill backwards from a complete outline the block never showed.
    if (first) this.contentEl.win.requestAnimationFrame(() => ring.svg.classList.add("is-live"));
  }

  /** Draw `progress` (0–1) of a block's meter. A full one colours the text too. */
  private setProgress(block: HTMLElement, progress: number) {
    const meter = this.meters.get(block);
    if (!meter) return;
    meter.progress = progress;
    if (meter.kind === "fill") meter.fill.style.width = `${progress * 100}%`;
    else meter.shape.style.strokeDashoffset = String(meter.len * (1 - progress));
    block.toggleClass("wcp-limit-full", progress >= 1);
  }

  /** Forget every meter — called before a rebuild wipes the blocks they sit on. */
  private clearMeters() {
    this.ringResize?.disconnect();
    this.meters.clear();
  }

  /** Subtle one-shot fade played when a character changes. */
  private pulse(el: HTMLElement) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate(
      [{ opacity: 0.35 }, { opacity: 1 }],
      { duration: 25, easing: "ease-out" }
    );
  }

  /**
   * Render a value as per-character spans, fading in only the characters that
   * differ from the previous value. Comparison is right-aligned so digits line
   * up by place value (e.g. 100 → 101 animates only the last digit).
   */
  private renderValue(el: HTMLElement, next: string, prev: string, animate: boolean) {
    el.empty();
    const offset = next.length - prev.length;
    for (let i = 0; i < next.length; i++) {
      const span = el.createSpan({ text: next[i] });
      const prevIdx = i - offset;
      const changed = prevIdx < 0 || prev[prevIdx] !== next[i];
      if (animate && changed) this.pulse(span);
    }
  }

  render() {
    // Taken by whichever render comes next, so a stale snapshot can't animate a
    // later, unrelated rebuild.
    const flipFrom = this.flipFrom;
    this.flipFrom = null;
    const preset = this.plugin.getActivePreset();
    const metrics = preset ? this.plugin.lastMetrics : null;
    const rows = preset && metrics
      ? metricRows(preset, metrics, this.plugin.extensions, this.plugin.lastExtMetrics, this.plugin.settings.customLabels)
      : [];
    const layout = preset ? presetLayout(preset) : "two";
    const multiPreset = this.plugin.settings.presets.length > 1;
    const limitMethod = this.plugin.settings.limitWarningsDisplayMethod;
    // Whether limits are drawn here at all, and if so in which style. Both are
    // part of the signature below: changing either adds, removes or swaps the
    // progress meters, which only a rebuild can do.
    const showLimits = surfaceShowsLimits(limitMethod, "rightPane");
    const style = this.plugin.settings.limitWarningsStyle;
    const metered = showLimits && style !== "color";

    // Structure signature — when unchanged we can update in place and animate. The
    // block labels are part of it: a custom label changes the text but not the set
    // of rows, and only a rebuild repaints it.
    const sig = preset && metrics && rows.length > 0
      ? [preset.id, preset.name, multiPreset, layout, limitMethod, style, ...rows.flatMap((r) => [r.key, r.blockLabel])].join("|")
      : null;

    if (sig && sig === this.gridSig) {
      for (const row of rows) {
        const ref = this.blockRefs.get(row.key);
        if (!ref) continue;
        if (ref.text !== row.value) {
          this.renderValue(ref.value, row.value, ref.text, true);
          ref.text = row.value;
        }
        this.setLevel(ref.block, surfaceWarnLevel(limitMethod, "rightPane", row.level));
        if (metered) this.setProgress(ref.block, row.progress ?? 0);
      }
      return;
    }

    // Structure changed (or placeholder state) — full rebuild.
    this.gridSig = sig;
    this.blockRefs.clear();
    this.clearMeters();

    const container = this.contentEl;
    container.empty();
    container.addClass("wcp-view");

    if (!preset) {
      container.createEl("p", { text: t.statusNoMetrics, cls: "wcp-view-empty" });
      return;
    }

    // Header: preset name (clickable to cycle when multiple presets exist)
    const header = container.createDiv({ cls: "wcp-view-header" });
    const nameEl = header.createSpan({ cls: "wcp-view-preset-name" });
    nameEl.createSpan({ text: preset.name });
    if (multiPreset) {
      nameEl.addClass("is-clickable");
      const icon = nameEl.createSpan({ cls: "wcp-view-cycle-icon" });
      setIcon(icon, "repeat");
      setTooltip(nameEl, t.statusTooltipCycle(preset.name), { placement: "bottom" });
      nameEl.addEventListener("click", () => this.plugin.cyclePreset());
    }

    // Layout button: switches this preset between one and two columns. The icon
    // shows the current layout; the pane rebuilds because layout is in the signature.
    const layoutBtn = header.createDiv({ cls: "clickable-icon wcp-view-layout-btn" });
    setIcon(layoutBtn, layout === "one" ? "rows-3" : "layout-grid");
    setTooltip(layoutBtn, t.viewLayoutTooltip(layout === "one" ? t.rightPaneLayoutOne : t.rightPaneLayoutTwo), { placement: "bottom" });
    layoutBtn.addEventListener("click", () => {
      this.flipFrom = new Map([...this.blockRefs].map(([key, ref]) => [key, ref.block.getBoundingClientRect()]));
      preset.rightPaneLayout = nextLayout(layout);
      void this.plugin.saveSettings().then(() => this.plugin.updateCount());
    });

    if (!metrics) {
      container.createEl("p", { text: t.viewNoFile, cls: "wcp-view-empty" });
      return;
    }
    if (rows.length === 0) {
      container.createEl("p", { text: t.statusNoMetrics, cls: "wcp-view-empty" });
      return;
    }

    const cols = layout === "one" ? "wcp-cols-1" : "wcp-cols-2";
    // The style is carried on the grid so the two ways of drawing a level can be
    // written as separate rules rather than one undoing the other.
    const grid = container.createDiv({ cls: `wcp-block-grid ${cols} wcp-limits-${style}` });
    for (const row of rows) {
      const block = grid.createDiv({ cls: "wcp-metric-block" });
      this.setLevel(block, surfaceWarnLevel(limitMethod, "rightPane", row.level));
      // Value and its optional unit (e.g. "MIN.") share a baseline-aligned line;
      // the unit is a sibling so in-place value updates don't wipe it.
      const valueLine = block.createDiv({ cls: "wcp-metric-value-line" });
      const value = valueLine.createDiv({ cls: "wcp-metric-value" });
      this.renderValue(value, row.value, "", false);
      if (row.unit) valueLine.createSpan({ text: row.unit, cls: "wcp-metric-unit" });
      block.createDiv({ text: row.blockLabel, cls: "wcp-metric-label" });
      // A meter only for metrics a rule actually bounds; the rest have nothing to
      // fill toward. Added after the value line, which the dial sits in.
      if (metered && row.progress !== undefined) this.addMeter(block, style, row.progress);
      this.blockRefs.set(row.key, { block, value, text: row.value });
      // Drag-and-drop reordering: native HTML5 DnD on desktop, touch (long-press)
      // on mobile/tablet, where drag events don't fire.
      if (Platform.isDesktop) this.enableDragReorder(block, row.key, preset);
      else this.enableTouchReorder(block, row.key, preset);
    }

    if (flipFrom) this.playLayoutFlip(flipFrom);
  }

  /**
   * Animate a layout switch (FLIP): each rebuilt block starts where, and as wide
   * as, its old self stood, then glides into its new place. Only position and
   * width are animated — scaling would stretch the text, and animating height
   * would resize grid rows mid-flight and throw off the other blocks' offsets.
   */
  private playLayoutFlip(from: Map<string, DOMRect>) {
    if (this.contentEl.win.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Measure every block's final place before animating any: starting one block's
    // animation changes the layout the next block would otherwise be measured in.
    const targets = [...this.blockRefs].map(([key, ref]) => ({
      block: ref.block, old: from.get(key), now: ref.block.getBoundingClientRect(),
    }));
    for (const { block, old, now } of targets) {
      if (!old) continue;
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (dx === 0 && dy === 0 && old.width === now.width) continue;
      block.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)`, width: `${old.width}px` },
          { transform: "none", width: `${now.width}px` },
        ],
        { duration: 250, easing: "ease-in-out" }
      );
    }
  }

  // ── Metric reordering ───────────────────────────────────────────────────────

  /** Whether to insert before or after the hovered block. Each block is a single
   *  full-height drop zone: the first block places at the very start (it is the
   *  only gap with no block above it), every other block places after itself. */
  private dropPlace(block: HTMLElement): "before" | "after" {
    const prev = block.previousElementSibling;
    // instanceOf (not instanceof) also works in popout windows, which have their
    // own HTMLElement class.
    const isFirst = !(prev?.instanceOf(HTMLElement) && prev.hasClass("wcp-metric-block"));
    return isFirst ? "before" : "after";
  }

  /** The metric block under a viewport point, scoped to this view (so points over
   *  another pane or a popout window are ignored). */
  private blockFromPoint(x: number, y: number): HTMLElement | null {
    const el = this.contentEl.ownerDocument.elementFromPoint(x, y);
    const block = el?.closest(".wcp-metric-block");
    return block?.instanceOf(HTMLElement) && this.contentEl.contains(block) ? block : null;
  }

  private keyForBlock(block: HTMLElement): string | null {
    for (const [key, ref] of this.blockRefs) if (ref.block === block) return key;
    return null;
  }

  /** Apply a reorder onto the target block and persist it. Shared by both inputs. */
  private commitReorder(preset: Preset, dragged: string, targetBlock: HTMLElement, targetKey: string) {
    if (dragged === targetKey) return;
    const place = this.dropPlace(targetBlock);
    preset.metricOrder = reorderMetrics(effectiveMetricOrder(preset, this.plugin.extensions), dragged, targetKey, place);
    void this.plugin.saveSettings().then(() => this.plugin.updateCount());
  }

  /** Mark the drop target by lighting the hovered block's own bottom border — a
   *  single consistent indicator for every block in both layouts. */
  private showDropIndicator(block: HTMLElement) {
    this.clearDropIndicators();
    block.addClass("wcp-drop-bottom");
  }

  private clearDropIndicators() {
    for (const { block } of this.blockRefs.values()) {
      block.removeClass("wcp-drop-bottom");
    }
  }

  /** Desktop: native HTML5 drag-and-drop. */
  private enableDragReorder(block: HTMLElement, key: string, preset: Preset) {
    block.draggable = true;
    block.addClass("wcp-draggable");

    block.addEventListener("dragstart", (e) => {
      this.dragKey = key;
      block.addClass("wcp-dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", key); // required for a valid drag in some browsers
      }
    });

    block.addEventListener("dragend", () => {
      this.dragKey = null;
      block.removeClass("wcp-dragging");
      this.clearDropIndicators();
    });

    block.addEventListener("dragover", (e) => {
      if (this.dragKey === null || this.dragKey === key) return;
      e.preventDefault(); // allow the drop
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      this.showDropIndicator(block);
    });

    block.addEventListener("dragleave", () => {
      this.clearDropIndicators();
    });

    block.addEventListener("drop", (e) => {
      e.preventDefault();
      const dragged = this.dragKey;
      this.dragKey = null;
      this.clearDropIndicators();
      if (dragged === null) return;
      this.commitReorder(preset, dragged, block, key);
    });
  }

  /**
   * Mobile/tablet: touch reordering. A long press picks a block up (touch events
   * stick to the original target, so the source block's handlers track the whole
   * gesture); moving the finger highlights the block underneath; releasing drops.
   * Before the long press fires, vertical movement is treated as a scroll and
   * cancels the pickup, so the list still scrolls normally.
   */
  private enableTouchReorder(block: HTMLElement, key: string, preset: Preset) {
    block.addClass("wcp-draggable");

    const HOLD_MS = 350;        // press duration that starts a drag
    const SCROLL_SLOP_PX = 10;  // pre-drag movement tolerated before it counts as a scroll
    let holdTimer: number | null = null;
    let startX = 0, startY = 0;
    let dragging = false;

    const cancelHold = () => {
      if (holdTimer !== null) { window.clearTimeout(holdTimer); holdTimer = null; }
    };

    const endDrag = () => {
      cancelHold();
      if (!dragging) return;
      dragging = false;
      this.dragKey = null;
      block.removeClass("wcp-dragging");
      this.clearDropIndicators();
    };

    block.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) { endDrag(); return; }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      cancelHold();
      holdTimer = window.setTimeout(() => {
        holdTimer = null;
        dragging = true;
        this.dragKey = key;
        block.addClass("wcp-dragging");
        this.showDropIndicator(block);
      }, HOLD_MS);
    }, { passive: true });

    block.addEventListener("touchmove", (e) => {
      const touch = e.touches[0];
      if (!dragging) {
        // Still waiting on the long press — a real move means the user is scrolling.
        if (Math.abs(touch.clientX - startX) > SCROLL_SLOP_PX || Math.abs(touch.clientY - startY) > SCROLL_SLOP_PX) {
          cancelHold();
        }
        return;
      }
      e.preventDefault(); // suppress scrolling while dragging
      const target = this.blockFromPoint(touch.clientX, touch.clientY);
      if (target) this.showDropIndicator(target);
      else this.clearDropIndicators();
    }, { passive: false });

    const onEnd = (e: TouchEvent) => {
      const dragged = this.dragKey;
      const wasDragging = dragging;
      const touch = e.changedTouches[0];
      endDrag();
      if (!wasDragging || dragged === null || !touch) return;
      const target = this.blockFromPoint(touch.clientX, touch.clientY);
      const targetKey = target ? this.keyForBlock(target) : null;
      if (target && targetKey !== null) this.commitReorder(preset, dragged, target, targetKey);
    };
    block.addEventListener("touchend", onEnd);
    block.addEventListener("touchcancel", onEnd);
  }

  async onClose() {
    // A live ResizeObserver holds on to the blocks it watches, so the view's DOM
    // would outlive the leaf that closed without this.
    this.clearMeters();
  }
}
