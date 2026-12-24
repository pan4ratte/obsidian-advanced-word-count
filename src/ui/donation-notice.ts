import type { App } from "obsidian";
import { t } from "../locales";
import { renderNotice } from "./notice";

const KO_FI_URL = "https://ko-fi.com/pan4ratte";
const CLOUDTIPS_URL = "https://pay.cloudtips.ru/p/c0e8eac4";

/**
 * Opens the community plugin store with the author's name in its search. Obsidian
 * has no link for a search, but looks up an id it doesn't know as if it were typed.
 * The vault is named so that the store opens here, whichever vault was used last.
 */
const authorPluginsUrl = (app: App) =>
  `obsidian://show-plugin?vault=${encodeURIComponent(app.vault.getName())}&id=pan4ratte`;

/** A suggestion to support the plugin. Dismissing it is for good, updates included. */
export function renderDonationNotice(parent: HTMLElement, app: App, onDismiss: () => void): void {
  const open = (url: string) => () => { window.open(url, "_blank"); };
  const text = createFragment((el) => {
    el.appendText(t.donationText.before);
    el.createEl("a", { text: t.donationText.link, href: authorPluginsUrl(app) });
    el.appendText(t.donationText.after);
  });
  renderNotice(parent, {
    icon: "heart",
    title: t.donationTitle,
    text,
    actions: [
      { label: t.donationKoFi, onClick: open(KO_FI_URL) },
      { label: t.donationRuCards, onClick: open(CLOUDTIPS_URL) },
    ],
    dismissLabel: t.changelogDismiss,
    dismissTooltip: t.donationDismissTooltip,
    onDismiss,
  });
}
