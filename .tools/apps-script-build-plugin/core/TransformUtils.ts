export class TransformUtils {
  static mergeCssRootToTop(cssContent: string): string {
    let combinedRootInner = "";
    let cleanCssBody = "";

    let i = 0;
    const len = cssContent.length;

    while (i < len) {
      // 1. LEWATI KOMENTAR CSS (/* ... */) agar karakter di dalamnya tidak mengecoh scanner
      if (cssContent[i] === '/' && cssContent[i + 1] === '*') {
        const closeCommentIdx = cssContent.indexOf('*/', i + 2);
        if (closeCommentIdx !== -1) {
          const commentBlock = cssContent.slice(i, closeCommentIdx + 2);
          cleanCssBody += commentBlock; // Tetap simpan komentarnya ke body utama
          i = closeCommentIdx + 2;
          continue;
        }
      }

      // 2. DETEKSI BLOK :root
      if (
        cssContent[i] === ':' &&
        cssContent.substr(i, 5).toLowerCase() === ':root'
      ) {
        let openBraceIdx = cssContent.indexOf('{', i);
        if (openBraceIdx !== -1) {
          let braceCount = 1;
          let j = openBraceIdx + 1;

          // Scan maju untuk mencari penutup '}' asli dari :root
          while (j < len && braceCount > 0) {
            // Abaikan komentar di dalam :root saat menghitung kurung kurawal
            if (cssContent[j] === '/' && cssContent[j + 1] === '*') {
              const innerCloseIdx = cssContent.indexOf('*/', j + 2);
              if (innerCloseIdx !== -1) {
                j = innerCloseIdx + 2;
                continue;
              }
            }

            if (cssContent[j] === '{') braceCount++;
            if (cssContent[j] === '}') braceCount--;
            j++;
          }

          // Ambil isi bersih di dalam { ... }
          const innerContent = cssContent.slice(openBraceIdx + 1, j - 1).trim();
          if (innerContent) {
            combinedRootInner += innerContent + "\n  ";
          }

          i = j; // Lompat ke akhir blok :root
          continue;
        }
      }

      // 3. Masukkan sisa kode non-:root ke body CSS utama
      cleanCssBody += cssContent[i];
      i++;
    }

    if (!combinedRootInner.trim()) return cssContent;

    // Satukan kembali: Blok :root di atas, sisa CSS asli Anda di bawahnya
    return `:root {\n  ${combinedRootInner.trim()}\n}\n\n${cleanCssBody.trim()}`;
  }

  static removeImportExport(code: string): string {
    return code
      .replace(/^import .*?;?$/gm, "")
      .replace(/export\s+\{[\s\S]*?\}(\s+from\s+['"].*?['"])?\s*;/g, "")
      .replace(/^\s*\n/gm, "");
  }

  /**
   * Wraps raw content in either a `script` or `style` tag.
   *
   * @param {string} content - Inner HTML-safe content to wrap.
   * @param {"script" | "style"} tag - Target wrapper tag name.
   * @returns {string} The content wrapped in a normalized HTML tag block.
   * @throws {never} This helper does not throw.
   * @example
   * const html = this._wrapInTag("body { color: red; }", "style");
   * @summary
   * The helper trims content and emits a minimal HTML wrapper so generated assets can be
   * written to disk as standalone `.html` payloads.
   */
  static wrapInTag(content: string, tag: "script" | "style"): string {
    return `<${tag}>\n${content.trim()}\n</${tag}>`;
  }

}