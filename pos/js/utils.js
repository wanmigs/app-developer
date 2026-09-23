/* ========================================
   Shared helpers: escaping, money, dates, totals
   ======================================== */
const Utils = (() => {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

  const uid = () =>
    crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  // All money is stored as integer cents to avoid floating point drift.
  const toCents = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  };
  const toDecimal = (cents) => Math.round(cents) / 100;
  const round3 = (n) => Math.round(n * 1000) / 1000;
  const lineTotal = (item) => Math.round(item.price * item.qty);

  let formatter = null;
  function setCurrency(code) {
    formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency: code });
  }
  const money = (cents) => {
    if (!formatter) setCurrency('PHP');
    return formatter.format((cents || 0) / 100);
  };

  const fmtQty = (q) => (Number.isInteger(q) ? String(q) : String(round3(q)));
  const fmtRate = (n) => String(+Number(n || 0).toFixed(2));

  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const isoLocal = (ts) => {
    const d = new Date(ts);
    return `${dayKey(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  const fmtDateTime = (ts) =>
    new Date(ts).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const startOfDay = (ts = Date.now()) => {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const addDays = (ts, n) => {
    const d = new Date(ts);
    d.setDate(d.getDate() + n);
    return d.getTime();
  };

  /**
   * Discount is applied to the subtotal first, then tax.
   * exclusive: tax is added on top of the discounted amount.
   * inclusive: prices already contain tax; tax is extracted for reporting.
   */
  function computeTotals(items, discount, tax) {
    const subtotal = items.reduce((sum, i) => sum + lineTotal(i), 0);
    const dv = parseFloat(discount.value) || 0;
    const discountAmt =
      discount.type === 'percent'
        ? Math.round((subtotal * Math.min(Math.max(dv, 0), 100)) / 100)
        : Math.min(Math.max(toCents(dv), 0), subtotal);
    const net = subtotal - discountAmt;
    const rate = tax.mode === 'none' ? 0 : Math.max(parseFloat(tax.rate) || 0, 0);
    let taxAmt = 0;
    let total = net;
    if (tax.mode === 'exclusive') {
      taxAmt = Math.round((net * rate) / 100);
      total = net + taxAmt;
    } else if (tax.mode === 'inclusive') {
      taxAmt = Math.round(net - net / (1 + rate / 100));
    }
    return { subtotal, discount: discountAmt, taxable: total - taxAmt, tax: taxAmt, total };
  }

  function download(data, filename, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const debounce = (fn, ms) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  return {
    esc,
    uid,
    toCents,
    toDecimal,
    round3,
    lineTotal,
    setCurrency,
    money,
    fmtQty,
    fmtRate,
    pad,
    dayKey,
    isoLocal,
    fmtDateTime,
    startOfDay,
    addDays,
    computeTotals,
    download,
    debounce,
  };
})();
