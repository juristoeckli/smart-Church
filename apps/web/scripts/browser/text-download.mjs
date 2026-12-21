// Chrome's virtual clock can finish before a native Blob.text() read resolves.
// Keep the original Blob and capture text-only parts at the point of download.
window.Blob = class TextDownload extends Blob {
  constructor(parts = [], options) {
    super(parts, options);
    if (Array.isArray(parts) && parts.every(part => typeof part === "string") && options?.endings !== "native") {
      this.content = parts.join("");
    }
  }
  async text() {
    return this.content === undefined ? super.text() : new TextDecoder().decode(new TextEncoder().encode(this.content));
  }
};
