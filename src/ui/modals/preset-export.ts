import { App, Modal, Notice, Setting } from "obsidian";
import { t } from "../../locales";
import { Preset, REPOSITORY_URL } from "../../metrics";
import { I18n, PresetExportMeta } from "../../extensions";

// Collects the catalogue metadata (name, author, description + optional Russian
// translation) before exporting a preset, then hands a PresetExportMeta back so the
// caller can generate the two download files with the fields already filled in.

export class PresetExportModal extends Modal {
  private name: string;
  private author = "";
  private description = "";
  private ruName = "";
  private ruDescription = "";
  // Inputs of the required fields, kept so Export can flag the empty ones in red.
  private requiredInputs: (HTMLInputElement | HTMLTextAreaElement)[] = [];

  constructor(app: App, preset: Preset, private onExport: (meta: PresetExportMeta) => void) {
    super(app);
    this.name = preset.name;
  }

  onOpen() {
    const { contentEl } = this;
    this.requiredInputs = [];
    contentEl.createEl("h3", { text: t.exportModalTitle });
    contentEl.createEl("p", { text: t.exportInstruction, cls: "wcp-export-instruction" });

    // Clear the red flag as soon as a required field gets non-blank input.
    const clearInvalid = (el: HTMLElement, v: string) => { if (v.trim()) el.removeClass("wcp-export-invalid"); };

    new Setting(contentEl)
      .setName(t.exportFieldName)
      .addText((tc) => {
        tc.setValue(this.name).onChange((v) => { this.name = v; clearInvalid(tc.inputEl, v); });
        tc.inputEl.maxLength = 112;
        this.requiredInputs.push(tc.inputEl);
      });
    new Setting(contentEl)
      .setName(t.exportFieldAuthor)
      .addText((tc) => {
        tc.setPlaceholder(t.exportAuthorPlaceholder).onChange((v) => { this.author = v; clearInvalid(tc.inputEl, v); });
        tc.inputEl.maxLength = 64;
        this.requiredInputs.push(tc.inputEl);
      });
    new Setting(contentEl)
      .setName(t.exportFieldDescription)
      .setClass("wcp-export-fullwidth")
      .addTextArea((tc) => {
        tc.onChange((v) => { this.description = v; clearInvalid(tc.inputEl, v); });
        tc.inputEl.maxLength = 256;
        this.requiredInputs.push(tc.inputEl);
      });

    contentEl.createEl("p", { text: t.exportLocalizedNote, cls: "wcp-export-note" });

    new Setting(contentEl)
      .setName(t.exportFieldNameRu)
      .addText((tc) => {
        tc.onChange((v) => (this.ruName = v));
        tc.inputEl.maxLength = 112;
      });
    new Setting(contentEl)
      .setName(t.exportFieldDescriptionRu)
      .setClass("wcp-export-fullwidth")
      .addTextArea((tc) => {
        tc.onChange((v) => (this.ruDescription = v));
        tc.inputEl.maxLength = 256;
      });

    const btnRow = contentEl.createDiv({ cls: "wcp-modal-buttons" });
    const openRepo = btnRow.createEl("button", { text: t.exportOpenRepo });
    openRepo.addEventListener("click", () => window.open(REPOSITORY_URL, "_blank"));
    btnRow.createEl("button", { text: t.exportCancel })
      .addEventListener("click", () => this.close());
    const exportBtn = btnRow.createEl("button", { text: t.exportConfirm });
    exportBtn.addClass("mod-cta");
    exportBtn.addEventListener("click", () => {
      const name = this.name.trim();
      const author = this.author.trim();
      const description = this.description.trim();
      // Flag every empty required field in red (and clear the ones now filled).
      for (const el of this.requiredInputs) el.toggleClass("wcp-export-invalid", el.value.trim().length === 0);
      if (!name || !author || !description) {
        new Notice(t.exportMissingFields);
        return;
      }
      this.onExport({ name, author, description, i18n: this.buildI18n() });
      this.close();
    });
  }

  /** Build the i18n block from the Russian fields, or undefined when both are blank. */
  private buildI18n(): I18n | undefined {
    const ru: Record<string, string> = {};
    const ruName = this.ruName.trim();
    const ruDescription = this.ruDescription.trim();
    if (ruName) ru.storeName = ruName;
    if (ruDescription) ru.description = ruDescription;
    return Object.keys(ru).length > 0 ? { ru } : undefined;
  }

  onClose() {
    this.contentEl.empty();
  }
}
