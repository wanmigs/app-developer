/* ========================================
   Experimental: receipt → PNG using html-to-image
   ======================================== */
const ReceiptImage = (() => {
  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

  /** node must be attached to the document so its computed styles can be read. */
  async function toPng(node, scale = 2) {
    if (!window.htmlToImage) throw new Error('html-to-image failed to load');
    const options = {
      pixelRatio: scale,
      backgroundColor: '#ffffff',
      // Receipts use system fonts; skipping avoids fetching every @font-face on the page.
      skipFonts: true,
    };

    // Safari often paints images/fonts only on the second pass.
    if (isSafari) await htmlToImage.toCanvas(node, options);
    const canvas = await htmlToImage.toCanvas(node, options);

    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Empty image'))), 'image/png')
    );
    return { dataUrl, blob, width: canvas.width, height: canvas.height, cssWidth: node.offsetWidth };
  }

  return { toPng };
})();
