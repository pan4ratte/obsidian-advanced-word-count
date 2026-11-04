import { App, Modal } from "obsidian";
import { t } from "../../locales";

// Shown when removing an extension that other installed extensions depend on, so
// the user can back out before breaking them. `dependents` is the already-
// localized, comma-joined list of the dependent extensions' names.

export class ExtUninstallConfirmModal extends Modal {
  constructor(
    app: App,
    private extName: string,
    private dependents: string,
    private onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: t.extUninstallConfirmTitle });
    contentEl.createEl("p", { text: t.extUninstallConfirmMessage(this.extName, this.dependents) });

    const btnRow = contentEl.createDiv({ cls: "wcp-modal-buttons" });
    btnRow.createEl("button", { text: t.extUninstallConfirmNo })
      .addEventListener("click", () => this.close());

    const confirmBtn = btnRow.createEl("button", { text: t.extUninstallConfirmYes });
    confirmBtn.addClass("mod-warning");
    confirmBtn.addEventListener("click", () => {
      this.onConfirm();
      this.close();
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}
