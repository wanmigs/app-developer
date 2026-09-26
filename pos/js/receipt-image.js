/* ========================================
   Experimental: receipt → PNG using html-to-image
   ======================================== */
const ReceiptImage = (() => {
  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

  const FONT_FACES = {
    bitmatrix: [
      { family: 'BitMatrix A5', weight: '400', url: 'fonts/bitMatrix-A5.ttf' },
      { family: 'BitMatrix A5', weight: '600 900', url: 'fonts/bitMatrix-A5-bold.ttf' },
    ],
    'bitmatrix-wide': [{ family: 'BitMatrix A5 Wide', weight: '400', url: 'fonts/bitMatrix-A5-wide.ttf' }],
    typer: [{ family: 'TypeR 05', weight: '400', url: 'fonts/typeR-05.ttf' }],
  };
  const embedCache = new Map();

  const toDataUrl = async (url) => {
    const blob = await (await fetch(url)).blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  };

  // Only the receipt's own font is inlined, instead of every @font-face on the page.
  async function fontEmbedCss(node) {
    const key = [...node.classList].find((c) => c.startsWith('rcpt--font-'))?.slice('rcpt--font-'.length);
    const faces = FONT_FACES[key];
    if (!faces) return '';
    if (!embedCache.has(key)) {
      const css = Promise.all(
        faces.map(
          async (f) =>
            `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(${await toDataUrl(f.url)}) format('truetype');}`
        )
      ).then((rules) => rules.join(''));
      css.catch(() => embedCache.delete(key));
      embedCache.set(key, css);
    }
    return embedCache.get(key);
  }

  /** node must be attached to the document so its computed styles can be read. */
  async function toPng(node, scale = 2) {
    if (!window.htmlToImage) throw new Error('html-to-image failed to load');
    const options = {
      pixelRatio: scale,
      backgroundColor: '#ffffff',
      fontEmbedCSS: await fontEmbedCss(node),
      skipFonts: false,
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
