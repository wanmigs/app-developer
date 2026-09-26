/* ========================================
   Receipt templates & renderer
   ======================================== */
const Receipt = (() => {
  const { esc, money, fmtQty, fmtRate, lineTotal, fmtDateTime } = Utils;

  const TEMPLATES = {
    classic: {
      label: 'Classic Thermal',
      desc: 'Monospace, centered, dashed rules',
      preset: { paper: '80', font: 'mono', fontSize: 12, align: 'center', divider: 'dashed' },
    },
    modern: {
      label: 'Modern',
      desc: 'Bold header, inverted total',
      preset: { paper: '80', font: 'sans', fontSize: 12, align: 'left', divider: 'solid' },
    },
    minimal: {
      label: 'Minimal',
      desc: 'Airy spacing, no rules',
      preset: { paper: '58', font: 'sans', fontSize: 11, align: 'center', divider: 'none' },
    },
    invoice: {
      label: 'Invoice (A4)',
      desc: 'Full-page itemized table',
      preset: { paper: 'a4', font: 'sans', fontSize: 11, align: 'left', divider: 'solid' },
    },
  };

  const DEFAULTS = {
    template: 'classic',
    paper: '80',
    font: 'mono',
    fontSize: 12,
    bold: false,
    padX: null,
    padY: null,
    align: 'center',
    divider: 'dashed',
    logo: null,
    showLogo: true,
    logoWidth: 50,
    logoGrayscale: false,
    businessName: 'My Store',
    address: '123 Main Street\nCity, Province',
    phone: '',
    email: '',
    website: '',
    taxIdLabel: 'TIN',
    taxId: '',
    headerNote: '',
    footer: 'Thank you for your purchase!\nPlease come again.',
    showUnitPrice: true,
    showTaxBreakdown: true,
    showPayment: true,
    showCustomer: true,
    showItemCount: true,
  };

  const BUSINESS_KEYS = [
    'logo',
    'businessName',
    'address',
    'phone',
    'email',
    'website',
    'taxIdLabel',
    'taxId',
    'headerNote',
    'footer',
  ];

  const PAYMENT_LABELS = { cash: 'Cash', card: 'Card', ewallet: 'E-Wallet', other: 'Other' };

  const DIVIDERS = {
    dashed: '1px dashed #000',
    dotted: '1px dotted #000',
    solid: '1px solid #000',
    double: '3px double #000',
    none: '0 none transparent',
  };
  const ALIGNS = new Set(['left', 'center', 'right']);

  // mm; padX/padY of null follow the paper size.
  const PAPER_PADDING = { 58: { x: 3, y: 4 }, 80: { x: 4, y: 5 }, a4: { x: 15, y: 16 } };
  const MAX_PADDING = 25;
  function padding(cfg) {
    const base = PAPER_PADDING[cfg.paper] || PAPER_PADDING[80];
    const pick = (v, fallback) =>
      v === null || v === undefined || v === '' || !Number.isFinite(Number(v))
        ? fallback
        : Math.min(MAX_PADDING, Math.max(0, Number(v)));
    return { x: pick(cfg.padX, base.x), y: pick(cfg.padY, base.y) };
  }

  // Firefox < 136 does not support plaintext-only.
  const EDITABLE = (() => {
    try {
      const d = document.createElement('div');
      d.contentEditable = 'plaintext-only';
      return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true';
    } catch {
      return 'true';
    }
  })();

  function render(txn, cfg, { editable = false } = {}) {
    const ed = (field) =>
      editable ? ` contenteditable="${EDITABLE}" spellcheck="false" data-field="${field}"` : '';
    const multiline = (s) => esc(s).replace(/\n/g, '<br>');
    const text = (field, cls, isMultiline = false) =>
      cfg[field]
        ? `<div class="${cls}"${ed(field)}>${isMultiline ? multiline(cfg[field]) : esc(cfg[field])}</div>`
        : '';
    const rows = (list) =>
      list
        .filter(Boolean)
        .map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${esc(v)}</td></tr>`)
        .join('');

    const template = TEMPLATES[cfg.template] ? cfg.template : 'classic';
    const divider = DIVIDERS[cfg.divider] ? cfg.divider : 'dashed';
    const classes = [
      'rcpt',
      `rcpt--${template}`,
      `rcpt--paper-${esc(cfg.paper)}`,
      `rcpt--font-${esc(cfg.font)}`,
      `rcpt--divider-${divider}`,
      cfg.bold && 'rcpt--bold',
    ]
      .filter(Boolean)
      .join(' ');
    const pad = padding(cfg);
    const style = [
      `--rcpt-fs:${Number(cfg.fontSize) || 12}px`,
      `--rcpt-align:${ALIGNS.has(cfg.align) ? cfg.align : 'center'}`,
      `--rcpt-divider:${DIVIDERS[divider]}`,
      `--rcpt-pad-x:${pad.x}mm`,
      `--rcpt-pad-y:${pad.y}mm`,
    ].join(';');

    const logoWidth = Math.min(100, Math.max(10, Number(cfg.logoWidth) || 50));
    const logo =
      cfg.showLogo && cfg.logo
        ? `<div class="rcpt-logo-wrap"><img class="rcpt-logo${cfg.logoGrayscale ? ' gray' : ''}" src="${esc(cfg.logo)}" style="width:${logoWidth}%" alt=""></div>`
        : '';
    const taxId = cfg.taxId
      ? `<div class="rcpt-contact">${esc(cfg.taxIdLabel || 'TIN')}: <span${ed('taxId')}>${esc(cfg.taxId)}</span></div>`
      : '';
    const header = `<header class="rcpt-header">${logo}${text('businessName', 'rcpt-biz')}${text('address', 'rcpt-addr', true)}${text('phone', 'rcpt-contact')}${text('email', 'rcpt-contact')}${text('website', 'rcpt-contact')}${taxId}${text('headerNote', 'rcpt-note', true)}</header>`;

    const meta = `<div class="rcpt-kv">${[
      ['Receipt #', txn.number],
      ['Date', fmtDateTime(txn.createdAt)],
      cfg.showCustomer && txn.customer && ['Customer', txn.customer],
      cfg.showPayment && ['Payment', PAYMENT_LABELS[txn.paymentMethod] || txn.paymentMethod],
    ]
      .filter(Boolean)
      .map(([k, v]) => `<div class="rcpt-kv-row"><span class="rcpt-kv-key">${esc(k)}</span><span class="rcpt-kv-val">${esc(v)}</span></div>`)
      .join('')}</div>`;

    const taxName = `${txn.taxLabel || 'Tax'} (${fmtRate(txn.taxRate)}%)`;
    const before = [['Subtotal', money(txn.subtotal)]];
    if (txn.discount) {
      before.push([
        txn.discountType === 'percent' ? `Discount (${fmtRate(txn.discountValue)}%)` : 'Discount',
        `-${money(txn.discount)}`,
      ]);
    }
    if (txn.taxMode === 'exclusive' && txn.taxRate) before.push([taxName, money(txn.tax)]);
    const after =
      cfg.showPayment && txn.paymentMethod === 'cash'
        ? [
            ['Cash tendered', money(txn.tendered)],
            ['Change', money(txn.change)],
          ]
        : [];
    const totals = `<table class="rcpt-totals">${rows(before)}<tr class="rcpt-grand"><td>TOTAL</td><td class="r">${esc(money(txn.total))}</td></tr>${rows(after)}</table>`;

    const taxInfo =
      txn.taxMode === 'inclusive' && txn.taxRate && cfg.showTaxBreakdown
        ? `<table class="rcpt-taxinfo">${rows([
            [`Sales excl. ${txn.taxLabel || 'tax'}`, money(txn.total - txn.tax)],
            [taxName, money(txn.tax)],
          ])}</table>`
        : '';

    const qty = txn.items.reduce((sum, i) => sum + i.qty, 0);
    const count = cfg.showItemCount
      ? `<div class="rcpt-count">${fmtQty(qty)} item${qty === 1 ? '' : 's'}</div>`
      : '';
    const footer = cfg.footer
      ? `<hr><footer class="rcpt-footer"${ed('footer')}>${multiline(cfg.footer)}</footer>`
      : '';

    if (template === 'invoice') {
      const items = txn.items
        .map(
          (i) =>
            `<tr><td>${esc(i.name)}${i.sku ? `<div class="rcpt-sku">${esc(i.sku)}</div>` : ''}</td><td class="r">${fmtQty(i.qty)}</td>${cfg.showUnitPrice ? `<td class="r">${esc(money(i.price))}</td>` : ''}<td class="r">${esc(money(lineTotal(i)))}</td></tr>`
        )
        .join('');
      return `<div class="${classes}" style="${style}">
        <div class="rcpt-inv-head">${header}<div class="rcpt-inv-meta"><div class="rcpt-inv-title">RECEIPT</div>${meta}</div></div>
        <table class="rcpt-inv-items"><thead><tr><th>Item</th><th class="r">Qty</th>${cfg.showUnitPrice ? '<th class="r">Unit price</th>' : ''}<th class="r">Amount</th></tr></thead><tbody>${items}</tbody></table>
        <div class="rcpt-inv-totals">${totals}${taxInfo}${count}</div>
        ${footer}
      </div>`;
    }

    const items = txn.items
      .map(
        (i) =>
          `<tr class="rcpt-item-name"><td colspan="2">${esc(i.name)}</td></tr><tr class="rcpt-item-calc"><td>${cfg.showUnitPrice ? `${fmtQty(i.qty)} × ${esc(money(i.price))}` : `× ${fmtQty(i.qty)}`}</td><td class="r">${esc(money(lineTotal(i)))}</td></tr>`
      )
      .join('');
    return `<div class="${classes}" style="${style}">${header}<hr>${meta}<hr><table class="rcpt-items">${items}</table><hr>${totals}${taxInfo}${count}${footer}</div>`;
  }

  return { TEMPLATES, DEFAULTS, BUSINESS_KEYS, PAYMENT_LABELS, MAX_PADDING, padding, render };
})();
