import { setIcon, setTooltip } from "obsidian";

export interface NoticeOptions {
  icon: string;
  title: string;
  /** Set under the title. Without one the notice is a single line. */
  text?: string | DocumentFragment;
  actions: { label: string; onClick: () => void }[];
  dismissLabel: string;
  /** Says for how long dismissing hides the notice. */
  dismissTooltip: string;
  onDismiss(): void;
}

/**
 * A card at the head of the settings that stands until it is dismissed. Dismissing
 * closes the space up behind the card rather than blinking it out of a gap.
 */
export function renderNotice(parent: HTMLElement, options: NoticeOptions): void {
  const card = parent.createDiv({ cls: "wcp-notice" });
  const message = card.createDiv({ cls: "wcp-notice-message" });
  setIcon(message.createSpan({ cls: "wcp-notice-icon" }), options.icon);
  const body = message.createDiv({ cls: "wcp-notice-body" });
  body.createDiv({ cls: "wcp-notice-title", text: options.title });
  if (options.text) body.createDiv({ cls: "wcp-notice-text", text: options.text });

  // The buttons share a wrapper so that, on a narrow pane, they drop together onto
  // a line of their own under the text rather than squeezing it.
  const actions = card.createDiv({ cls: "wcp-notice-actions" });
  for (const { label, onClick } of options.actions) {
    actions.createEl("button", { cls: "wcp-notice-action", text: label }).addEventListener("click", onClick);
  }
  const dismiss = actions.createEl("button", { cls: "wcp-notice-dismiss", text: options.dismissLabel });
  setTooltip(dismiss, options.dismissTooltip);

  // Once the buttons have wrapped onto a line of their own, the message above them
  // is given more room. Where they wrap depends on how long the translated labels
  // are, so it is measured, not guessed from a width. Only the message's height
  // changes, never its width, so it cannot make the buttons fit back beside it and
  // set the two flipping.
  const stacking = new ResizeObserver(() => {
    card.toggleClass("is-stacked", actions.offsetTop >= message.offsetTop + message.offsetHeight);
  });
  stacking.observe(card);

  dismiss.addEventListener("click", () => {
    stacking.disconnect();
    options.onDismiss();
    if (card.win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      card.remove();
      return;
    }
    const style = card.win.getComputedStyle(card);
    // The last notice has the wider margin. When it closes under another, that one
    // becomes the last and takes the margin over, so the difference is left standing.
    const above = card.nextElementSibling ? null : card.previousElementSibling;
    const remaining = above
      ? parseFloat(style.marginBottom) - parseFloat(card.win.getComputedStyle(above).marginBottom)
      : 0;
    const animation = card.animate(
      {
        height: [`${card.getBoundingClientRect().height}px`, "0px"],
        paddingBlock: [style.paddingBlock, "0px"],
        marginBottom: [style.marginBottom, `${remaining}px`],
        opacity: [1, 0],
      },
      { duration: 180, easing: "ease-in-out" }
    );
    animation.onfinish = () => card.remove();
  });
}
