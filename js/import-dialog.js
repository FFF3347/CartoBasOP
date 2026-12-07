// Fenêtre d'import générique : une instance par type de fichier.
class ImportDialog {
    constructor(config) {
        this.config = {
            maxSizeMB: 20,
            accept: [],
            ...config
        };
        this.isOpen = false;
        this.isLoading = false;
        this.lastFile = null;
        this.successTimer = null;
        this.trigger = null;
        this.dragDepth = 0;
        this.pendingMultipleNote = "";
        this.id = `importDialog_${String(config.title || "fichier").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
        this.build();
    }

    build() {
        this.backdrop = document.createElement("div");
        this.backdrop.className = "modal-backdrop import-dialog-backdrop";
        this.backdrop.setAttribute("role", "dialog");
        this.backdrop.setAttribute("aria-modal", "true");
        this.backdrop.setAttribute("aria-labelledby", `${this.id}-title`);

        this.card = document.createElement("div");
        this.card.className = "modal-card import-dialog-card";

        const header = document.createElement("div");
        header.className = "modal-header";

        this.title = document.createElement("h2");
        this.title.id = `${this.id}-title`;
        this.title.textContent = this.config.title;

        this.closeIcon = document.createElement("button");
        this.closeIcon.type = "button";
        this.closeIcon.className = "import-dialog-close";
        this.closeIcon.setAttribute("aria-label", "Fermer");
        this.closeIcon.textContent = "✕";
        header.append(this.title, this.closeIcon);

        this.description = document.createElement("p");
        this.description.className = "import-dialog-description";
        this.description.textContent = this.config.description;

        this.dropZone = document.createElement("div");
        this.dropZone.className = "import-drop-zone";
        this.dropZone.tabIndex = 0;
        this.dropZone.setAttribute("role", "button");
        this.dropZone.setAttribute("aria-label", `Sélectionner ou déposer un fichier pour ${this.config.title}`);

        const icon = document.createElement("span");
        icon.className = "import-drop-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "📥";

        const label = document.createElement("span");
        label.className = "import-drop-label";
        const lead = document.createElement("strong");
        lead.textContent = "Glissez votre fichier ici";
        label.append(lead, document.createTextNode(" ou parcourir"));
        this.dropZone.append(icon, label);

        this.fileInput = document.createElement("input");
        this.fileInput.type = "file";
        this.fileInput.hidden = true;
        this.fileInput.accept = this.config.accept.join(",");

        this.result = document.createElement("div");
        this.result.className = "import-result";
        this.result.setAttribute("role", "status");
        this.result.setAttribute("aria-live", "polite");

        this.actions = document.createElement("div");
        this.actions.className = "import-dialog-actions";

        this.retryButton = document.createElement("button");
        this.retryButton.type = "button";
        this.retryButton.textContent = "Réessayer";
        this.retryButton.hidden = true;

        this.actions.append(this.retryButton);
        this.card.append(header, this.description, this.dropZone, this.fileInput, this.result, this.actions);
        this.backdrop.appendChild(this.card);
        document.body.appendChild(this.backdrop);
        this.bindEvents();
    }

    bindEvents() {
        this.closeIcon.addEventListener("click", () => this.close());
        this.backdrop.addEventListener("click", event => {
            if (event.target === this.backdrop) this.close();
        });

        this.backdrop.addEventListener("keydown", event => {
            if (event.key === "Escape") {
                event.preventDefault();
                this.close();
                return;
            }
            if (event.key !== "Tab") return;

            const focusable = Array.from(this.card.querySelectorAll("button:not([disabled]):not([hidden]), [tabindex='0']"))
                .filter(element => element.offsetParent !== null);
            if (focusable.length === 0) return;

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });

        this.dropZone.addEventListener("click", () => this.openPicker());
        this.dropZone.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                this.openPicker();
            }
        });
        this.dropZone.addEventListener("focus", () => this.dropZone.classList.add("is-focused"));
        this.dropZone.addEventListener("blur", () => this.dropZone.classList.remove("is-focused"));

        this.fileInput.addEventListener("change", event => {
            const files = event.target.files;
            if (files && files.length > 0) this.processFiles(files);
        });

        this.dropZone.addEventListener("dragenter", event => {
            event.preventDefault();
            event.stopPropagation();
            this.dragDepth += 1;
            this.dropZone.classList.add("is-dragover");
        });
        this.dropZone.addEventListener("dragover", event => {
            event.preventDefault();
            event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        });
        this.dropZone.addEventListener("dragleave", event => {
            event.preventDefault();
            event.stopPropagation();
            this.dragDepth = Math.max(0, this.dragDepth - 1);
            if (this.dragDepth === 0) this.dropZone.classList.remove("is-dragover");
        });
        this.dropZone.addEventListener("drop", event => {
            event.preventDefault();
            event.stopPropagation();
            this.dragDepth = 0;
            this.dropZone.classList.remove("is-dragover");
            if (event.dataTransfer && event.dataTransfer.files) this.processFiles(event.dataTransfer.files);
        });

        this.retryButton.addEventListener("click", () => {
            if (!this.lastFile) return;
            if (this.validateFile(this.lastFile)) this.importFile(this.lastFile);
        });
    }

    open(trigger) {
        ImportDialog.closeAll(this);
        if (this.isOpen) return;
        this.trigger = trigger || document.activeElement;
        this.isOpen = true;
        this.isLoading = false;
        this.lastFile = null;
        this.pendingMultipleNote = "";
        this.retryButton.hidden = true;
        this.result.className = "import-result";
        this.result.textContent = "";
        this.fileInput.value = "";
        this.backdrop.classList.add("is-open");
        setTimeout(() => this.dropZone.focus(), 0);
    }

    close(force = false) {
        if (this.isLoading && !force) {
            this.result.className = "import-result is-loading";
            this.result.textContent = "Import en cours. Attendez la fin du traitement avant de fermer.";
            this.retryButton.hidden = true;
            return;
        }
        if (this.successTimer) {
            clearTimeout(this.successTimer);
            this.successTimer = null;
        }
        this.backdrop.classList.remove("is-open");
        this.isOpen = false;
        this.dragDepth = 0;
        this.dropZone.classList.remove("is-dragover", "is-focused");
        if (this.trigger && typeof this.trigger.focus === "function") this.trigger.focus();
    }

    openPicker() {
        if (!this.isLoading) this.fileInput.click();
    }

    processFiles(fileList) {
        if (this.isLoading) return;
        const files = Array.from(fileList || []);
        if (files.length === 0) return;

        const file = files[0];
        this.pendingMultipleNote = "";
        if (files.length > 1) {
            this.pendingMultipleNote = `${files.length} fichiers ont été déposés : seul le premier est importé.`;
        }

        if (!this.validateFile(file)) return;
        this.importFile(file);
    }

    validateFile(file) {
        const lowerName = String(file.name || "").toLowerCase();
        const allowed = this.config.accept.map(ext => ext.toLowerCase());
        const extension = lowerName.includes(".") ? lowerName.slice(lowerName.lastIndexOf(".")) : "";

        if (!allowed.includes(extension)) {
            const formats = allowed.join(" ou ");
            this.showError(`Cette fenêtre attend un fichier ${formats}.`, file.name);
            this.lastFile = file;
            return false;
        }

        const maxBytes = Number(this.config.maxSizeMB || 20) * 1024 * 1024;
        if (file.size > maxBytes) {
            this.showError(`Le fichier dépasse la taille maximale de ${this.config.maxSizeMB || 20} Mo.`, file.name);
            this.lastFile = file;
            return false;
        }
        return true;
    }

    async importFile(file) {
        if (this.isLoading) return;
        this.lastFile = file;
        this.retryButton.hidden = true;
        this.isLoading = true;
        this.result.className = "import-result is-loading";

        const loadingRow = document.createElement("div");
        loadingRow.className = "import-loading-row";
        const spinner = document.createElement("span");
        spinner.className = "import-spinner";
        spinner.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.textContent = `Lecture et import de ${file.name}…`;
        loadingRow.append(spinner, text);
        this.result.replaceChildren(loadingRow);

        try {
            const summary = await this.config.onImport(file);
            const summaryText = typeof summary === "string"
                ? summary
                : (summary && summary.message) ? summary.message : "Import terminé avec succès.";
            this.isLoading = false;
            this.result.className = "import-result is-success";
            const multiplePrefix = this.pendingMultipleNote ? `${this.pendingMultipleNote} ` : "";
            this.result.textContent = `${multiplePrefix}${file.name} — ${summaryText}`;
            if (typeof showSidebarToast === "function") showSidebarToast(summaryText);
            this.successTimer = setTimeout(() => this.close(), 1500);
        } catch (error) {
            this.isLoading = false;
            this.showError(error && error.message ? error.message : "Erreur lors de l'import du fichier.", file.name);
        } finally {
            this.fileInput.value = "";
        }
    }

    showError(message, fileName) {
        this.result.className = "import-result is-error";
        const prefix = fileName ? `${fileName} — ` : "";
        this.result.textContent = `${prefix}${message}`;
        this.retryButton.hidden = false;
    }

    static closeAll(exceptInstance) {
        if (!window._importDialogs) return;
        window._importDialogs.forEach(dialog => {
            if (dialog !== exceptInstance && dialog.isOpen) dialog.close(true);
        });
    }
}

window.ImportDialog = ImportDialog;
window._importDialogs = [];

(function preventBrowserFileDropOutsideDialog() {
    ["dragenter", "dragover", "drop"].forEach(type => {
        document.addEventListener(type, event => {
            if (event.target instanceof Element && event.target.closest(".import-drop-zone")) return;
            event.preventDefault();
            event.stopPropagation();
        }, false);
    });
})();
