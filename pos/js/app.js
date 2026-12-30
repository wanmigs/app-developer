(() => {
  'use strict';

  const {
    esc,
    uid,
    toCents,
    toDecimal,
    round3,
    lineTotal,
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
  } = Utils;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const field = (form, name) => form.elements.namedItem(name);

  const DEFAULT_GENERAL = {
    currency: 'PHP',
    taxMode: 'inclusive',
    taxRate: 12,
    taxLabel: 'VAT',
    receiptPrefix: 'OR-',
    nextNumber: 1,
  };
  const DEFAULT_SYNC = { url: '', auto: true };
  const PAYMENT_LABELS = Receipt.PAYMENT_LABELS;
  const MAX_ROWS = 300;

  const state = {
    view: 'pos',
    products: [],
    transactions: [],
    general: { ...DEFAULT_GENERAL },
    receipt: { ...Receipt.DEFAULTS },
    sync: { ...DEFAULT_SYNC },
    cart: [],
    discount: { type: 'percent', value: '' },
    tax: { mode: 'none', rate: 0 },
    payment: { method: 'cash', tendered: '' },
    customer: '',
    productQuery: '',
    category: 'All',
    editingProductId: null,
  };

  const byName = (a, b) => a.name.localeCompare(b.name);
  const isTyping = (el) =>
    !!el.closest('input, textarea, select, [contenteditable]');

  /* ========================================
     Toasts & confirm
     ======================================== */
  function toast(message, type = 'ok') {
    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.textContent = message;
    $('#toasts').append(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  function confirmDialog(message, { okLabel = 'Delete', danger = true } = {}) {
    const dlg = $('#confirm-dialog');
    $('#confirm-message').textContent = message;
    const ok = $('#confirm-ok');
    ok.textContent = okLabel;
    ok.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise((resolve) =>
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), {
        once: true,
      })
    );
  }

  /* ========================================
     Routing
     ======================================== */
  const RENDER = {
    pos: () => renderPOS(),
    products: () => renderProducts(),
    designer: () => renderDesigner(),
    transactions: () => renderTransactions(),
    reports: () => renderReports(),
    settings: () => renderSettings(),
    guide: () => renderGuide(),
  };

  function route() {
    const hash = location.hash.slice(1);
    state.view = hash in RENDER ? hash : 'pos';
    $$('.view').forEach((v) => (v.hidden = v.dataset.view !== state.view));
    $$('.tabs a').forEach((a) => {
      if (a.dataset.view === state.view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    RENDER[state.view]();
  }

  /* ========================================
     Register (POS)
     ======================================== */
  function renderPOS() {
    renderCategories();
    renderProductGrid();
    renderCart();
  }

  function categories() {
    const set = new Set(state.products.map((p) => p.category).filter(Boolean));
    return ['All', ...[...set].sort((a, b) => a.localeCompare(b))];
  }

  function renderCategories() {
    const cats = categories();
    if (!cats.includes(state.category)) state.category = 'All';
    $('#category-chips').innerHTML =
      cats.length > 1
        ? cats
            .map(
              (c) =>
                `<button type="button" class="chip" data-category="${esc(
                  c
                )}" aria-pressed="${c === state.category}">${esc(c)}</button>`
            )
            .join('')
        : '';
  }

  function filteredProducts() {
    const q = state.productQuery.trim().toLowerCase();
    return state.products.filter(
      (p) =>
        (state.category === 'All' || p.category === state.category) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q))
    );
  }

  function stockBadge(p) {
    if (typeof p.stock !== 'number') return '';
    const cls = p.stock <= 0 ? 'out' : p.stock <= 5 ? 'low' : '';
    return `<span class="stock ${cls}">${
      p.stock <= 0 ? 'Out of stock' : `${fmtQty(p.stock)} left`
    }</span>`;
  }

  function renderProductGrid() {
    const grid = $('#product-grid');
    if (!state.products.length) {
      grid.innerHTML = `<div class="empty">No saved products yet.<br><a href="#products">Add products</a>, use <em>Quick add</em> below, or <button type="button" class="btn-link" data-action="demo">load demo products</button>.</div>`;
      return;
    }
    const list = filteredProducts();
    if (!list.length) {
      grid.innerHTML = `<div class="empty">No products match “${esc(
        state.productQuery
      )}”.</div>`;
      return;
    }
    grid.innerHTML = list
      .map((p) => {
        const line = state.cart.find((l) => l.productId === p.id);
        return `<button type="button" class="product-tile" data-id="${esc(
          p.id
        )}">${
          line ? `<span class="tile-badge">${fmtQty(line.qty)}</span>` : ''
        }<span class="tile-name">${esc(
          p.name
        )}</span><span class="tile-meta"><span class="tile-price">${esc(
          money(p.price)
        )}</span>${stockBadge(p)}</span></button>`;
      })
      .join('');
  }

  function addToCart(item, qty = 1) {
    const existing =
      item.productId && state.cart.find((l) => l.productId === item.productId);
    if (existing) {
      existing.qty = round3(existing.qty + qty);
    } else {
      state.cart.push({
        key: uid(),
        productId: item.productId || null,
        name: item.name,
        sku: item.sku || '',
        price: item.price,
        qty,
      });
    }
    renderCart();
    renderProductGrid();
  }

  function addProduct(p) {
    addToCart({ productId: p.id, name: p.name, sku: p.sku, price: p.price });
    const line = state.cart.find((l) => l.productId === p.id);
    if (typeof p.stock === 'number' && line.qty > p.stock) {
      toast(
        `Only ${fmtQty(Math.max(p.stock, 0))} of “${p.name}” in stock`,
        'warn'
      );
    }
  }

  function removeLine(key) {
    state.cart = state.cart.filter((l) => l.key !== key);
  }

  const currentTotals = () =>
    computeTotals(state.cart, state.discount, state.tax);

  function renderCart() {
    const ul = $('#cart-lines');
    ul.innerHTML = state.cart.length
      ? state.cart
          .map(
            (l) => `<li class="cart-line" data-key="${l.key}">
              <div class="line-info"><span class="line-name" title="${esc(
                l.name
              )}">${esc(l.name)}</span><span class="line-unit">${esc(
              money(l.price)
            )} each</span></div>
              <div class="stepper"><button type="button" data-step="-1" aria-label="Decrease">−</button><input type="number" class="line-qty" value="${
                l.qty
              }" min="0" step="any" aria-label="Quantity"><button type="button" data-step="1" aria-label="Increase">+</button></div>
              <span class="line-total">${esc(money(lineTotal(l)))}</span>
              <button type="button" class="line-remove" aria-label="Remove ${esc(
                l.name
              )}">×</button>
            </li>`
          )
          .join('')
      : '<li class="cart-empty">Tap a product to start a sale.</li>';
    renderTotals();
  }

  function renderTotals() {
    const t = currentTotals();
    const label = state.general.taxLabel || 'Tax';
    const rate = parseFloat(state.tax.rate) || 0;
    const rows = [['Subtotal', money(t.subtotal)]];
    if (t.discount) {
      rows.push([
        state.discount.type === 'percent'
          ? `Discount (${fmtRate(state.discount.value)}%)`
          : 'Discount',
        `−${money(t.discount)}`,
      ]);
    }
    if (state.tax.mode === 'exclusive' && rate)
      rows.push([`${label} (${fmtRate(rate)}%)`, money(t.tax)]);
    if (state.tax.mode === 'inclusive' && rate)
      rows.push([`${label} incl. (${fmtRate(rate)}%)`, money(t.tax)]);
    $('#cart-totals').innerHTML =
      rows
        .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
        .join('') +
      `<div class="grand"><dt>Total</dt><dd>${esc(money(t.total))}</dd></div>`;
    renderPayment(t);
  }

  function quickCashOptions(total) {
    if (total <= 0) return [];
    const opts = new Set([total]);
    for (const step of [2000, 5000, 10000, 50000, 100000]) {
      const rounded = Math.ceil(total / step) * step;
      if (rounded > total) opts.add(rounded);
      if (opts.size >= 4) break;
    }
    return [...opts].sort((a, b) => a - b);
  }

  function renderPayment(t = currentTotals()) {
    const isCash = state.payment.method === 'cash';
    $$('#payment-methods button').forEach((b) =>
      b.setAttribute('aria-pressed', b.dataset.method === state.payment.method)
    );
    $('#cash-fields').hidden = !isCash;

    const blank = state.payment.tendered === '';
    const tendered = toCents(state.payment.tendered);
    const change = tendered - t.total;
    const changeEl = $('#change-due');
    changeEl.textContent = blank
      ? '—'
      : change < 0
      ? `Short ${money(-change)}`
      : money(change);
    changeEl.classList.toggle('short', !blank && change < 0);

    $('#quick-cash').innerHTML = quickCashOptions(t.total)
      .map(
        (c) =>
          `<button type="button" data-cash="${c}">${
            c === t.total ? 'Exact' : esc(money(c))
          }</button>`
      )
      .join('');

    const ready =
      state.cart.length > 0 && (!isCash || blank || tendered >= t.total);
    const btn = $('#complete-sale');
    btn.disabled = !ready;
    btn.textContent = state.cart.length
      ? `Complete Sale · ${money(t.total)}`
      : 'Complete Sale';
  }

  function resetSale() {
    state.cart = [];
    state.discount = { type: 'percent', value: '' };
    state.tax = { mode: state.general.taxMode, rate: state.general.taxRate };
    state.payment = { method: 'cash', tendered: '' };
    state.customer = '';
    $('#discount-type').value = state.discount.type;
    $('#discount-value').value = '';
    $('#tax-mode').value = state.tax.mode;
    $('#tax-rate').value = state.tax.rate;
    $('#tax-rate').disabled = state.tax.mode === 'none';
    $('#tendered').value = '';
    $('#customer-name').value = '';
  }

  async function saveProduct(p) {
    await DB.put('products', p);
    const i = state.products.findIndex((x) => x.id === p.id);
    if (i >= 0) state.products[i] = p;
    else state.products.push(p);
    state.products.sort(byName);
  }

  async function completeSale() {
    if (!state.cart.length) return;
    const t = currentTotals();
    const g = state.general;
    const isCash = state.payment.method === 'cash';
    const tendered =
      isCash && state.payment.tendered !== ''
        ? toCents(state.payment.tendered)
        : t.total;
    if (tendered < t.total) {
      toast('Amount tendered is less than the total', 'error');
      return;
    }

    const txn = {
      id: uid(),
      number: `${g.receiptPrefix}${String(g.nextNumber).padStart(6, '0')}`,
      createdAt: Date.now(),
      customer: state.customer.trim(),
      items: state.cart.map(({ productId, name, sku, price, qty }) => ({
        productId,
        name,
        sku,
        price,
        qty,
      })),
      subtotal: t.subtotal,
      discount: t.discount,
      discountType: state.discount.type,
      discountValue: parseFloat(state.discount.value) || 0,
      taxMode: state.tax.mode,
      taxRate: state.tax.mode === 'none' ? 0 : parseFloat(state.tax.rate) || 0,
      taxLabel: g.taxLabel,
      tax: t.tax,
      total: t.total,
      paymentMethod: state.payment.method,
      tendered,
      change: tendered - t.total,
      currency: g.currency,
      syncedAt: null,
    };

    const btn = $('#complete-sale');
    btn.disabled = true;
    const nextGeneral = { ...g, nextNumber: g.nextNumber + 1 };
    try {
      await DB.commitSale(txn, nextGeneral);
    } catch (err) {
      toast(`Could not save sale: ${err.message}`, 'error');
      renderPayment();
      return;
    }

    state.general = nextGeneral;
    for (const item of txn.items) {
      const p = state.products.find((x) => x.id === item.productId);
      if (p && typeof p.stock === 'number')
        p.stock = round3(p.stock - item.qty);
    }
    state.transactions.unshift(txn);
    resetSale();
    renderPOS();
    showReceipt(txn, { afterSale: true });
    renderSyncStatus();
    if (state.sync.auto && state.sync.url) syncPending({ silent: true });
  }

  function bindPOS() {
    const search = $('#product-search');
    search.addEventListener('input', () => {
      state.productQuery = search.value;
      renderProductGrid();
    });
    // Barcode scanners type the code followed by Enter.
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const q = search.value.trim().toLowerCase();
      const exact =
        q && state.products.find((p) => (p.sku || '').toLowerCase() === q);
      const p = exact || (q && filteredProducts()[0]);
      if (p) {
        addProduct(p);
        search.value = '';
        state.productQuery = '';
        renderProductGrid();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (state.view !== 'pos' || document.querySelector('dialog[open]'))
        return;
      if (e.key === '/' && !isTyping(e.target)) {
        e.preventDefault();
        search.focus();
      } else if (
        e.key === 'Enter' &&
        (e.metaKey || e.ctrlKey) &&
        !$('#complete-sale').disabled
      ) {
        e.preventDefault();
        completeSale();
      }
    });

    $('#category-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-category]');
      if (!chip) return;
      state.category = chip.dataset.category;
      renderCategories();
      renderProductGrid();
    });

    $('#product-grid').addEventListener('click', (e) => {
      if (e.target.closest('[data-action="demo"]')) {
        loadDemo();
        return;
      }
      const tile = e.target.closest('.product-tile');
      const p = tile && state.products.find((x) => x.id === tile.dataset.id);
      if (p) addProduct(p);
    });

    $('#custom-item-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const data = Object.fromEntries(new FormData(form));
      const name = data.name.trim();
      const price = toCents(data.price);
      const qty = round3(parseFloat(data.qty) || 1);
      if (!name) return;
      let productId = null;
      if (data.save) {
        const p = {
          id: uid(),
          name,
          price,
          sku: '',
          category: '',
          stock: null,
          createdAt: Date.now(),
        };
        try {
          await saveProduct(p);
          productId = p.id;
          renderCategories();
        } catch (err) {
          toast(`Could not save product: ${err.message}`, 'error');
        }
      }
      addToCart({ productId, name, price }, qty);
      form.reset();
      field(form, 'qty').value = 1;
      field(form, 'name').focus();
    });

    const cartLines = $('#cart-lines');
    cartLines.addEventListener('click', (e) => {
      const li = e.target.closest('.cart-line');
      const line = li && state.cart.find((l) => l.key === li.dataset.key);
      if (!line) return;
      const step = e.target.closest('[data-step]');
      if (step) {
        line.qty = Math.max(0, round3(line.qty + Number(step.dataset.step)));
        if (line.qty === 0) removeLine(line.key);
      } else if (e.target.closest('.line-remove')) {
        removeLine(line.key);
      } else {
        return;
      }
      renderCart();
      renderProductGrid();
    });
    cartLines.addEventListener('change', (e) => {
      if (!e.target.matches('.line-qty')) return;
      const key = e.target.closest('.cart-line').dataset.key;
      const line = state.cart.find((l) => l.key === key);
      const q = parseFloat(e.target.value);
      if (q > 0) line.qty = round3(q);
      else removeLine(key);
      renderCart();
      renderProductGrid();
    });

    $('#cart-clear').addEventListener('click', () => {
      resetSale();
      renderCart();
      renderProductGrid();
    });

    $('#discount-type').addEventListener('change', (e) => {
      state.discount.type = e.target.value;
      renderTotals();
    });
    $('#discount-value').addEventListener('input', (e) => {
      state.discount.value = e.target.value;
      renderTotals();
    });
    $('#tax-mode').addEventListener('change', (e) => {
      state.tax.mode = e.target.value;
      $('#tax-rate').disabled = state.tax.mode === 'none';
      renderTotals();
    });
    $('#tax-rate').addEventListener('input', (e) => {
      state.tax.rate = e.target.value;
      renderTotals();
    });

    $('#payment-methods').addEventListener('click', (e) => {
      const b = e.target.closest('[data-method]');
      if (!b) return;
      state.payment.method = b.dataset.method;
      renderPayment();
    });
    $('#tendered').addEventListener('input', (e) => {
      state.payment.tendered = e.target.value;
      renderPayment();
    });
    $('#quick-cash').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cash]');
      if (!b) return;
      state.payment.tendered = toDecimal(Number(b.dataset.cash)).toFixed(2);
      $('#tendered').value = state.payment.tendered;
      renderPayment();
    });
    $('#customer-name').addEventListener(
      'input',
      (e) => (state.customer = e.target.value)
    );
    $('#complete-sale').addEventListener('click', completeSale);
  }

  /* ========================================
     Receipt dialog & printing
     ======================================== */
  let dialogTxn = null;

  function showReceipt(txn, { afterSale = false } = {}) {
    dialogTxn = txn;
    $('#receipt-dialog-title').textContent = afterSale
      ? txn.paymentMethod === 'cash'
        ? `Sale complete · Change ${money(txn.change)}`
        : 'Sale complete'
      : `Receipt ${txn.number}`;
    $('#receipt-dialog-body').innerHTML = Receipt.render(txn, state.receipt);
    $('#receipt-new-sale').hidden = !afterSale;
    $('#receipt-dialog').showModal();
  }

  async function imagesLoaded(root) {
    await Promise.all(
      $$('img', root).map((img) =>
        img.complete ? null : new Promise((r) => (img.onload = img.onerror = r))
      )
    );
    // Layout triggers loading of the receipt's web font; measure only once it has arrived.
    root.getBoundingClientRect();
    await document.fonts.ready;
  }

  let receiptPng = null;

  async function renderReceiptPng(txn) {
    const area = $('#print-area');
    area.innerHTML = Receipt.render(txn, state.receipt);
    try {
      await imagesLoaded(area);
      const png = await ReceiptImage.toPng(area.firstElementChild, 2);
      png.filename = `receipt-${txn.number}.png`;
      png.paper = state.receipt.paper;
      return png;
    } catch (err) {
      toast(
        `Could not create image: ${err.message}. Try Chrome, Edge or Firefox.`,
        'error'
      );
      return null;
    } finally {
      area.innerHTML = '';
    }
  }

  async function thermalPrint(txn, button) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const png = await renderReceiptPng(txn);
      if (png) printReceiptImage(png);
    } finally {
      button.disabled = false;
    }
  }

  async function saveReceiptImage(txn) {
    const png = await renderReceiptPng(txn);
    if (!png) return;
    receiptPng = png;
    const img = $('#receipt-image');
    img.src = receiptPng.dataUrl;
    img.style.width = `${receiptPng.cssWidth}px`;
    $('#image-meta').textContent = `${receiptPng.width}×${
      receiptPng.height
    } px · ${Math.round(receiptPng.blob.size / 1024)} KB`;
    const file = new File([receiptPng.blob], receiptPng.filename, {
      type: 'image/png',
    });
    $('#image-share').hidden = !(
      navigator.canShare && navigator.canShare({ files: [file] })
    );
    $('#image-dialog').showModal();
  }

  function printReceiptImage(png) {
    // Inside the React Native app, hand the image to the native thermal printer bridge.
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(
        JSON.stringify({
          data_img: png.dataUrl,
        })
      );
      toast('Sent to printer');
      return;
    }

    const area = $('#print-area');
    area.innerHTML = `<img src="${png.dataUrl}" alt="" style="display:block;width:${png.cssWidth}px;max-width:100%">`;
    let page = 'size: A4; margin: 12mm;';
    if (png.paper !== 'a4') {
      const widthMm = Number(png.paper);
      const heightMm = Math.ceil((widthMm * png.height) / png.width) + 2;
      page = `size: ${widthMm}mm ${heightMm}mm; margin: 0;`;
    }
    $('#print-page-style').textContent = `@page { ${page} }`;
    imagesLoaded(area).then(() => window.print());
  }

  function bindImageDialog() {
    $('#image-print').addEventListener(
      'click',
      () => receiptPng && printReceiptImage(receiptPng)
    );
    $('#image-download').addEventListener('click', () => {
      if (receiptPng) download(receiptPng.blob, receiptPng.filename);
    });
    $('#image-copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': receiptPng.blob }),
        ]);
        toast('Image copied to clipboard');
      } catch {
        toast('This browser cannot copy images — use Download instead', 'warn');
      }
    });
    $('#image-share').addEventListener('click', async () => {
      const file = new File([receiptPng.blob], receiptPng.filename, {
        type: 'image/png',
      });
      try {
        await navigator.share({ files: [file], title: receiptPng.filename });
      } catch (err) {
        if (err.name !== 'AbortError')
          toast(`Share failed: ${err.message}`, 'error');
      }
    });
  }

  function printReceipt(txn) {
    const area = $('#print-area');
    area.innerHTML = Receipt.render(txn, state.receipt);
    imagesLoaded(area).then(() => {
      const cfg = state.receipt;
      let page;
      if (cfg.paper === 'a4') {
        page = 'size: A4; margin: 12mm;';
      } else {
        // Size the page to the receipt so "Save as PDF" yields one continuous slip.
        const mm =
          Math.ceil(
            (area.firstElementChild.getBoundingClientRect().height * 25.4) / 96
          ) + 2;
        page = `size: ${cfg.paper}mm ${mm}mm; margin: 0;`;
      }
      $('#print-page-style').textContent = `@page { ${page} }`;
      window.print();
    });
  }

  function bindDialogs() {
    $$('[data-close]').forEach((b) =>
      b.addEventListener('click', () => b.closest('dialog').close())
    );
    const dlg = $('#receipt-dialog');
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    dlg.addEventListener('close', () => {
      if (state.view === 'pos') $('#product-search').focus();
    });
    $('#receipt-print').addEventListener(
      'click',
      () => dialogTxn && printReceipt(dialogTxn)
    );
    $('#receipt-image-btn').addEventListener(
      'click',
      () => dialogTxn && saveReceiptImage(dialogTxn)
    );
    $('#receipt-thermal').addEventListener(
      'click',
      (e) => dialogTxn && thermalPrint(dialogTxn, e.currentTarget)
    );
    bindImageDialog();
    $('#receipt-new-sale').addEventListener('click', () => dlg.close());
    window.addEventListener(
      'afterprint',
      () => ($('#print-area').innerHTML = '')
    );
  }

  /* ========================================
     Products
     ======================================== */
  function renderProducts() {
    const q = $('#product-filter').value.trim().toLowerCase();
    const list = state.products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
    );
    $(
      '#product-count'
    ).textContent = `${list.length} of ${state.products.length}`;
    $('#product-rows').innerHTML = list.length
      ? list
          .map(
            (p) => `<tr data-id="${esc(p.id)}">
              <td>${esc(p.name)}</td>
              <td class="mono">${esc(p.sku || '—')}</td>
              <td>${esc(p.category || '—')}</td>
              <td class="num">${esc(money(p.price))}</td>
              <td class="num">${
                typeof p.stock === 'number'
                  ? `<span class="${
                      p.stock <= 0
                        ? 'text-danger'
                        : p.stock <= 5
                        ? 'text-warn'
                        : ''
                    }">${fmtQty(p.stock)}</span>`
                  : '<span class="muted">—</span>'
              }</td>
              <td class="actions"><button type="button" class="btn-link" data-action="edit">Edit</button><button type="button" class="btn-link danger" data-action="delete">Delete</button></td>
            </tr>`
          )
          .join('')
      : `<tr><td colspan="6" class="empty-cell">${
          state.products.length
            ? 'No matches.'
            : 'No products yet — add your first one.'
        }</td></tr>`;
    $('#category-list').innerHTML = categories()
      .slice(1)
      .map((c) => `<option value="${esc(c)}"></option>`)
      .join('');
  }

  function resetProductForm() {
    const form = $('#product-form');
    form.reset();
    field(form, 'id').value = '';
    $('#product-form-title').textContent = 'Add product';
    $('#product-form-cancel').hidden = true;
  }

  function editProduct(p) {
    const form = $('#product-form');
    field(form, 'id').value = p.id;
    field(form, 'name').value = p.name;
    field(form, 'price').value = toDecimal(p.price).toFixed(2);
    field(form, 'sku').value = p.sku || '';
    field(form, 'category').value = p.category || '';
    field(form, 'stock').value = typeof p.stock === 'number' ? p.stock : '';
    $('#product-form-title').textContent = 'Edit product';
    $('#product-form-cancel').hidden = false;
    field(form, 'name').focus();
  }

  function bindProducts() {
    $('#product-filter').addEventListener('input', renderProducts);
    $('#product-form-cancel').addEventListener('click', resetProductForm);

    $('#product-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      const existing = data.id && state.products.find((p) => p.id === data.id);
      const stock = data.stock === '' ? null : parseFloat(data.stock);
      const product = {
        ...(existing || { id: uid(), createdAt: Date.now() }),
        name: data.name.trim(),
        price: toCents(data.price),
        sku: data.sku.trim(),
        category: data.category.trim(),
        stock: Number.isFinite(stock) ? stock : null,
      };
      if (!product.name) return;
      const skuTaken =
        product.sku &&
        state.products.some(
          (p) =>
            p.id !== product.id &&
            (p.sku || '').toLowerCase() === product.sku.toLowerCase()
        );
      if (skuTaken) {
        toast(
          `SKU “${product.sku}” is already used by another product`,
          'error'
        );
        return;
      }
      try {
        await saveProduct(product);
      } catch (err) {
        toast(`Could not save product: ${err.message}`, 'error');
        return;
      }
      resetProductForm();
      renderProducts();
      toast(existing ? 'Product updated' : 'Product added');
    });

    $('#product-rows').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const p = state.products.find(
        (x) => x.id === btn.closest('tr').dataset.id
      );
      if (!p) return;
      if (btn.dataset.action === 'edit') {
        editProduct(p);
        return;
      }
      if (
        !(await confirmDialog(
          `Delete “${p.name}”? Past receipts are not affected.`
        ))
      )
        return;
      try {
        await DB.del('products', p.id);
      } catch (err) {
        toast(`Could not delete: ${err.message}`, 'error');
        return;
      }
      state.products = state.products.filter((x) => x.id !== p.id);
      if (field($('#product-form'), 'id').value === p.id) resetProductForm();
      renderProducts();
      toast('Product deleted');
    });
  }

  const DEMO_PRODUCTS = [
    ['Brewed Coffee', 'BEV-001', 'Beverages', 9500, 50],
    ['Iced Caramel Latte', 'BEV-002', 'Beverages', 14500, 40],
    ['Matcha Latte', 'BEV-003', 'Beverages', 15500, 30],
    ['Bottled Water 500ml', 'BEV-010', 'Beverages', 2500, 100],
    ['Ensaymada', 'BAK-001', 'Bakery', 6500, 24],
    ['Pandesal (10 pcs)', 'BAK-002', 'Bakery', 5000, 30],
    ['Banana Bread Slice', 'BAK-003', 'Bakery', 7500, 4],
    ['Chicken Sandwich', 'FOD-001', 'Food', 18500, 15],
    ['Tuna Pesto Pasta', 'FOD-002', 'Food', 22000, 10],
    ['Tote Bag', 'MER-001', 'Merch', 35000, null],
  ];

  async function loadDemo() {
    const skus = new Set(
      state.products.map((p) => (p.sku || '').toLowerCase())
    );
    const fresh = DEMO_PRODUCTS.filter(
      ([, sku]) => !skus.has(sku.toLowerCase())
    ).map(([name, sku, category, price, stock]) => ({
      id: uid(),
      name,
      sku,
      category,
      price,
      stock,
      createdAt: Date.now(),
    }));
    if (!fresh.length) {
      toast('Demo products are already loaded');
      return;
    }
    try {
      await DB.bulkPut('products', fresh);
    } catch (err) {
      toast(`Could not add demo products: ${err.message}`, 'error');
      return;
    }
    state.products.push(...fresh);
    state.products.sort(byName);
    RENDER[state.view]();
    toast(`Added ${fresh.length} demo products`);
  }

  /* ========================================
     Receipt designer
     ======================================== */
  const SINGLE_LINE_FIELDS = new Set([
    'businessName',
    'phone',
    'email',
    'website',
    'taxId',
  ]);
  const persistReceipt = debounce(() => {
    DB.put('settings', state.receipt, 'receipt').catch((err) =>
      toast(`Could not save receipt settings: ${err.message}`, 'error')
    );
  }, 300);

  function sampleTxn() {
    const items = [
      {
        productId: null,
        name: 'Iced Caramel Latte',
        sku: 'BEV-002',
        price: 14500,
        qty: 2,
      },
      {
        productId: null,
        name: 'Ensaymada',
        sku: 'BAK-001',
        price: 6500,
        qty: 3,
      },
      {
        productId: null,
        name: 'Bottled Water 500ml',
        sku: 'BEV-010',
        price: 2500,
        qty: 1,
      },
    ];
    const tax = { mode: state.general.taxMode, rate: state.general.taxRate };
    const discount = { type: 'percent', value: 10 };
    const t = computeTotals(items, discount, tax);
    const tendered = Math.ceil(t.total / 50000) * 50000;
    return {
      id: 'sample',
      number: `${state.general.receiptPrefix}${String(
        state.general.nextNumber
      ).padStart(6, '0')}`,
      createdAt: Date.now(),
      customer: 'Juan Dela Cruz',
      items,
      ...t,
      discountType: 'percent',
      discountValue: 10,
      taxMode: tax.mode,
      taxRate: tax.mode === 'none' ? 0 : tax.rate,
      taxLabel: state.general.taxLabel,
      paymentMethod: 'cash',
      tendered,
      change: tendered - t.total,
      currency: state.general.currency,
    };
  }

  function renderDesigner() {
    fillDesignerForm();
    renderTemplatePicker();
    renderLogoThumb();
    renderDesignerPreview();
  }

  function fillDesignerForm() {
    const form = $('#designer-form');
    for (const el of form.elements) {
      if (!el.name || !(el.name in state.receipt)) continue;
      if (el.type === 'checkbox') el.checked = !!state.receipt[el.name];
      else el.value = state.receipt[el.name] ?? '';
    }
    updateOutputs();
  }

  function updateOutputs() {
    const form = $('#designer-form');
    const pad = Receipt.padding(state.receipt);
    for (const [name, v] of [['padX', pad.x], ['padY', pad.y]]) {
      field(form, name).value = v;
      $(`output[data-for="${name}"]`, form).textContent =
        state.receipt[name] == null ? `${v} mm (default)` : `${v} mm`;
    }
    $$('#designer-form output[data-for]').forEach((o) => {
      const v = state.receipt[o.dataset.for];
      if (o.dataset.for === 'logoWidth') o.textContent = `${v}%`;
      else if (o.dataset.for === 'fontSize') o.textContent = `${v}px`;
    });
  }

  function renderTemplatePicker() {
    $('#template-picker').innerHTML = Object.entries(Receipt.TEMPLATES)
      .map(
        ([id, t]) =>
          `<button type="button" class="template-card" data-template="${id}" aria-pressed="${
            state.receipt.template === id
          }"><span class="template-thumb template-thumb--${id}" aria-hidden="true"><i></i><i></i><i></i><i></i></span><strong>${esc(
            t.label
          )}</strong><small>${esc(t.desc)}</small></button>`
      )
      .join('');
  }

  function renderLogoThumb() {
    $('#logo-thumb').innerHTML = state.receipt.logo
      ? `<img src="${esc(state.receipt.logo)}" alt="Current logo">`
      : '<span>No logo</span>';
    $('#logo-remove').disabled = !state.receipt.logo;
  }

  function renderDesignerPreview() {
    $('#designer-preview').innerHTML = Receipt.render(
      sampleTxn(),
      state.receipt,
      {
        editable: true,
      }
    );
  }

  function processLogo(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 600;
        let w = img.naturalWidth || max;
        let h = img.naturalHeight || max;
        const scale = Math.min(1, max / Math.max(w, h));
        w = Math.round(w * scale);
        h = Math.round(h * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Unreadable image'));
      };
      img.src = url;
    });
  }

  function bindDesigner() {
    const form = $('#designer-form');
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.name || !(el.name in state.receipt)) return;
      state.receipt[el.name] =
        el.type === 'checkbox'
          ? el.checked
          : el.type === 'range'
          ? Number(el.value)
          : el.value;
      updateOutputs();
      renderDesignerPreview();
      persistReceipt();
    });

    const setPadding = (value) => {
      state.receipt.padX = value;
      state.receipt.padY = value;
      updateOutputs();
      renderDesignerPreview();
      persistReceipt();
    };
    $('#padding-none').addEventListener('click', () => setPadding(0));
    $('#padding-default').addEventListener('click', () => setPadding(null));

    $('#template-picker').addEventListener('click', (e) => {
      const card = e.target.closest('[data-template]');
      if (!card) return;
      const id = card.dataset.template;
      Object.assign(
        state.receipt,
        { template: id },
        Receipt.TEMPLATES[id].preset
      );
      fillDesignerForm();
      renderTemplatePicker();
      renderDesignerPreview();
      persistReceipt();
    });

    // Inline (WYSIWYG) editing directly on the preview.
    const preview = $('#designer-preview');
    preview.addEventListener('input', (e) => {
      const el = e.target.closest('[data-field]');
      if (!el) return;
      const name = el.dataset.field;
      let value = el.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
      if (SINGLE_LINE_FIELDS.has(name)) value = value.replace(/\n/g, ' ');
      state.receipt[name] = value;
      const input = field(form, name);
      if (input) input.value = value;
      persistReceipt();
    });
    preview.addEventListener('keydown', (e) => {
      const el = e.target.closest('[data-field]');
      if (!el) return;
      if (
        e.key === 'Escape' ||
        (e.key === 'Enter' && SINGLE_LINE_FIELDS.has(el.dataset.field))
      ) {
        e.preventDefault();
        el.blur();
      }
    });
    preview.addEventListener('focusout', (e) => {
      if (e.target.closest('[data-field]')) renderDesignerPreview();
    });

    const logoInput = $('#logo-input');
    $('#logo-upload').addEventListener('click', () => logoInput.click());
    logoInput.addEventListener('change', async () => {
      const file = logoInput.files[0];
      logoInput.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        toast('Please choose an image file', 'error');
        return;
      }
      try {
        state.receipt.logo = await processLogo(file);
      } catch {
        toast('Could not read that image', 'error');
        return;
      }
      state.receipt.showLogo = true;
      renderDesigner();
      persistReceipt();
      toast('Logo updated');
    });
    $('#logo-remove').addEventListener('click', () => {
      state.receipt.logo = null;
      renderDesigner();
      persistReceipt();
    });

    $('#designer-reset').addEventListener('click', async () => {
      const ok = await confirmDialog(
        'Reset template, paper and display options? Business details and logo are kept.',
        { okLabel: 'Reset', danger: false }
      );
      if (!ok) return;
      const keep = Object.fromEntries(
        Receipt.BUSINESS_KEYS.map((k) => [k, state.receipt[k]])
      );
      state.receipt = { ...Receipt.DEFAULTS, ...keep };
      renderDesigner();
      persistReceipt();
    });
    $('#designer-print').addEventListener('click', () =>
      printReceipt(sampleTxn())
    );
    $('#designer-image').addEventListener('click', () =>
      saveReceiptImage(sampleTxn())
    );
  }

  /* ========================================
     Transactions & export
     ======================================== */
  function filteredTransactions() {
    const q = $('#txn-search').value.trim().toLowerCase();
    const fromVal = $('#txn-from').value;
    const toVal = $('#txn-to').value;
    const from = fromVal
      ? new Date(`${fromVal}T00:00:00`).getTime()
      : -Infinity;
    const to = toVal ? new Date(`${toVal}T23:59:59.999`).getTime() : Infinity;
    const method = $('#txn-method').value;
    return state.transactions.filter(
      (t) =>
        t.createdAt >= from &&
        t.createdAt <= to &&
        (!method || t.paymentMethod === method) &&
        (!q ||
          t.number.toLowerCase().includes(q) ||
          (t.customer || '').toLowerCase().includes(q) ||
          t.items.some((i) => i.name.toLowerCase().includes(q)))
    );
  }

  function syncBadge(t) {
    if (t.syncedAt) return '<span class="badge ok">Synced</span>';
    return state.sync.url
      ? '<span class="badge pending">Pending</span>'
      : '<span class="muted">—</span>';
  }

  function renderTransactions() {
    const list = filteredTransactions();
    const revenue = list.reduce((s, t) => s + t.total, 0);
    $('#txn-summary').textContent = `${list.length} sale${
      list.length === 1 ? '' : 's'
    } · ${money(revenue)}`;
    $('#txn-rows').innerHTML = list.length
      ? list
          .slice(0, MAX_ROWS)
          .map((t) => {
            const names = t.items
              .map((i) => `${fmtQty(i.qty)}× ${i.name}`)
              .join(', ');
            return `<tr data-id="${esc(t.id)}">
              <td class="mono">${esc(t.number)}</td>
              <td class="nowrap">${esc(fmtDateTime(t.createdAt))}</td>
              <td>${esc(t.customer || '—')}</td>
              <td class="truncate" title="${esc(names)}">${esc(names)}</td>
              <td>${esc(
                PAYMENT_LABELS[t.paymentMethod] || t.paymentMethod
              )}</td>
              <td class="num">${esc(money(t.total))}</td>
              <td>${syncBadge(t)}</td>
              <td class="actions"><button type="button" class="btn-link" data-action="view">View</button><button type="button" class="btn-link" data-action="print">Print</button><button type="button" class="btn-link danger" data-action="void">Void</button></td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="8" class="empty-cell">${
          state.transactions.length
            ? 'No transactions match these filters.'
            : 'No sales yet. Completed sales from the Register appear here.'
        }</td></tr>`;
    $('#txn-more').textContent =
      list.length > MAX_ROWS
        ? `Showing the latest ${MAX_ROWS} of ${list.length}. Exports include all matching sales.`
        : '';
  }

  const SUMMARY_HEADERS = [
    'Receipt #',
    'Date',
    'Customer',
    'Line items',
    'Units',
    'Items',
    'Subtotal',
    'Discount',
    'Tax mode',
    'Tax rate %',
    'Tax',
    'Total',
    'Payment',
    'Tendered',
    'Change',
    'Currency',
    'Transaction ID',
  ];
  const ITEM_HEADERS = [
    'Receipt #',
    'Date',
    'Item',
    'SKU',
    'Unit price',
    'Qty',
    'Line total',
    'Payment',
    'Transaction ID',
  ];

  // "2 x Latte @ 145 [SKU]; 1 x Bread @ 65" — parsed back by parseItemsText on import.
  const itemsText = (items) =>
    items
      .map(
        (i) =>
          `${i.qty} x ${i.name} @ ${toDecimal(i.price)}${
            i.sku ? ` [${i.sku}]` : ''
          }`
      )
      .join('; ');

  const summaryRow = (t) => [
    t.number,
    isoLocal(t.createdAt),
    t.customer || '',
    t.items.length,
    round3(t.items.reduce((s, i) => s + i.qty, 0)),
    itemsText(t.items),
    toDecimal(t.subtotal),
    toDecimal(t.discount),
    t.taxMode,
    t.taxRate,
    toDecimal(t.tax),
    toDecimal(t.total),
    PAYMENT_LABELS[t.paymentMethod] || t.paymentMethod,
    toDecimal(t.tendered),
    toDecimal(t.change),
    t.currency,
    t.id,
  ];
  const itemRows = (t) =>
    t.items.map((i) => [
      t.number,
      isoLocal(t.createdAt),
      i.name,
      i.sku || '',
      toDecimal(i.price),
      i.qty,
      toDecimal(lineTotal(i)),
      PAYMENT_LABELS[t.paymentMethod] || t.paymentMethod,
      t.id,
    ]);

  function exportTransactions(format) {
    const list = filteredTransactions().slice().reverse();
    if (!list.length) {
      toast('No transactions to export', 'warn');
      return;
    }
    const summary = [SUMMARY_HEADERS, ...list.map(summaryRow)];
    const items = [ITEM_HEADERS, ...list.flatMap(itemRows)];
    const stamp = dayKey(Date.now());
    if (format === 'xlsx') {
      download(
        Exporter.xlsx([
          { name: 'Sales', rows: summary },
          { name: 'Line Items', rows: items },
        ]),
        `sales-${stamp}.xlsx`
      );
    } else {
      const detail = $('#export-detail').value;
      download(
        Exporter.csv(detail === 'items' ? items : summary),
        `sales-${detail}-${stamp}.csv`,
        'text/csv;charset=utf-8'
      );
    }
    toast(`Exported ${list.length} sale${list.length === 1 ? '' : 's'}`);
  }

  /* ---------- CSV import (reads both export layouts) ---------- */
  const norm = (s) =>
    String(s ?? '')
      .trim()
      .toLowerCase();
  const unguard = (s) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s);
  const csvNum = (v) => {
    const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const csvCents = (v) => Math.round(csvNum(v) * 100);

  function parseCsvDate(v) {
    const m = String(v)
      .trim()
      .match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m)
      return new Date(
        +m[1],
        m[2] - 1,
        +m[3],
        +m[4],
        +m[5],
        +(m[6] || 0)
      ).getTime();
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }

  const paymentKey = (v) =>
    Object.keys(PAYMENT_LABELS).find(
      (k) => k === norm(v) || norm(PAYMENT_LABELS[k]) === norm(v)
    ) || 'other';

  function parseItemsText(text) {
    if (!text) return [];
    return text
      .split(/;\s*(?=-?\d+(?:\.\d+)?\s*x\s)/)
      .map((part) =>
        part
          .trim()
          .match(
            /^(-?\d+(?:\.\d+)?)\s*x\s+(.+?)\s+@\s+(-?[\d.,]+)(?:\s+\[([^\]]*)\])?$/
          )
      )
      .filter(Boolean)
      .map(([, qty, name, price, sku]) => ({
        name: unguard(name),
        sku: sku || '',
        price: csvCents(price),
        qty: round3(csvNum(qty) || 1),
      }));
  }

  // Older per-sale exports have no item names, only counts; keep the receipt balanced.
  function placeholderItems(subtotal, units) {
    const divisible =
      Number.isInteger(units) && units > 0 && subtotal % units === 0;
    return [
      {
        name: `Items not in file (${fmtQty(units || 1)} unit${
          units === 1 ? '' : 's'
        })`,
        sku: '',
        price: divisible ? subtotal / units : subtotal,
        qty: divisible ? units : 1,
        placeholder: true,
      },
    ];
  }

  function readCsvTable(text) {
    const rows = Exporter.parseCsv(text);
    if (rows.length < 2) throw new Error('no data rows');
    const header = rows[0].map(norm);
    const idx = (name) => header.indexOf(norm(name));
    const get = (row, name) => {
      const i = idx(name);
      return i < 0 ? '' : unguard((row[i] ?? '').trim());
    };
    let kind = null;
    if (idx('Item') >= 0 && idx('Unit price') >= 0) kind = 'items';
    else if (idx('Subtotal') >= 0 && idx('Total') >= 0) kind = 'summary';
    if (!kind || idx('Receipt #') < 0 || idx('Date') < 0) {
      throw new Error(
        'unrecognised columns — use a CSV exported from Transactions'
      );
    }
    return { kind, rows: rows.slice(1), get };
  }

  function inferDiscount(subtotal, discount) {
    if (!discount || !subtotal)
      return { discountType: 'percent', discountValue: 0 };
    const pct = Math.round((discount * 10000) / subtotal) / 100;
    return Number.isInteger(pct) &&
      Math.round((subtotal * pct) / 100) === discount
      ? { discountType: 'percent', discountValue: pct }
      : { discountType: 'fixed', discountValue: toDecimal(discount) };
  }

  function buildImportedTransactions(tables) {
    const groups = new Map();
    let invalid = 0;
    for (const { kind, rows, get } of tables) {
      for (const row of rows) {
        const number = get(row, 'Receipt #');
        const createdAt = parseCsvDate(get(row, 'Date'));
        if (!number || createdAt == null) {
          invalid++;
          continue;
        }
        const id = get(row, 'Transaction ID');
        const key = id || `${number}|${createdAt}`;
        if (!groups.has(key))
          groups.set(key, {
            id: id || uid(),
            number,
            createdAt,
            summary: null,
            items: [],
          });
        const g = groups.get(key);
        if (kind === 'summary') {
          g.summary = {
            customer: get(row, 'Customer'),
            subtotal: csvCents(get(row, 'Subtotal')),
            discount: csvCents(get(row, 'Discount')),
            taxMode: norm(get(row, 'Tax mode')),
            taxRate: csvNum(get(row, 'Tax rate %')),
            tax: csvCents(get(row, 'Tax')),
            total: csvCents(get(row, 'Total')),
            payment: paymentKey(get(row, 'Payment')),
            tendered: csvCents(get(row, 'Tendered')),
            change: csvCents(get(row, 'Change')),
            currency: get(row, 'Currency').toUpperCase(),
            items: parseItemsText(get(row, 'Items')),
            units: csvNum(get(row, 'Units')),
          };
        } else {
          g.items.push({
            name: get(row, 'Item') || 'Item',
            sku: get(row, 'SKU'),
            price: csvCents(get(row, 'Unit price')),
            qty: round3(csvNum(get(row, 'Qty')) || 1),
            payment: get(row, 'Payment'),
          });
        }
      }
    }

    const bySku = new Map(
      state.products
        .filter((p) => p.sku)
        .map((p) => [p.sku.toLowerCase(), p.id])
    );
    const txns = [...groups.values()].map((g) => {
      const s = g.summary;
      let source = g.items.length ? g.items : s?.items || [];
      if (!source.length && s) source = placeholderItems(s.subtotal, s.units);
      const items = source.map(({ name, sku, price, qty, placeholder }) => ({
        productId:
          (!placeholder && sku && bySku.get(sku.toLowerCase())) || null,
        name,
        sku,
        price,
        qty,
        ...(placeholder && { placeholder: true }),
      }));
      const itemsTotal = items.reduce((s, i) => s + lineTotal(i), 0);
      const subtotal = s ? s.subtotal : itemsTotal;
      const total = s ? s.total : itemsTotal;
      const tendered = s ? s.tendered || total : total;
      return {
        id: g.id,
        number: g.number,
        createdAt: g.createdAt,
        customer: s?.customer || '',
        items,
        subtotal,
        discount: s ? s.discount : 0,
        ...inferDiscount(subtotal, s ? s.discount : 0),
        taxMode:
          s && ['none', 'exclusive', 'inclusive'].includes(s.taxMode)
            ? s.taxMode
            : 'none',
        taxRate: s ? s.taxRate : 0,
        taxLabel: state.general.taxLabel,
        tax: s ? s.tax : 0,
        total,
        paymentMethod: s ? s.payment : paymentKey(g.items[0]?.payment),
        tendered,
        change: s ? s.change : tendered - total,
        currency: s?.currency || state.general.currency,
        syncedAt: null,
      };
    });
    return { txns, invalid };
  }

  async function importCsvFiles(files) {
    const tables = [];
    for (const file of files) {
      try {
        tables.push(readCsvTable(await file.text()));
      } catch (err) {
        toast(`${file.name}: ${err.message}`, 'error');
        return;
      }
    }
    const { txns, invalid } = buildImportedTransactions(tables);
    const known = new Set(state.transactions.map((t) => t.id));
    const fresh = txns.filter((t) => !known.has(t.id));
    const dupes = txns.length - fresh.length;
    if (!fresh.length) {
      toast(
        dupes
          ? `All ${dupes} sales are already in your records`
          : 'No sales found in the file',
        'warn'
      );
      return;
    }

    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const noItems = fresh.filter((t) =>
      t.items.some((i) => i.placeholder)
    ).length;
    const noTotals = tables.every((t) => t.kind === 'items');
    const notes = [`Import ${plural(fresh.length, 'sale')}?`];
    if (dupes)
      notes.push(`${plural(dupes, 'sale')} already exist and will be skipped.`);
    if (invalid)
      notes.push(
        `${plural(
          invalid,
          'row'
        )} with a missing receipt # or unreadable date will be ignored.`
      );
    if (noItems)
      notes.push(
        `${plural(
          noItems,
          'sale'
        )} have no item names in this file (it was exported before item detail was added), so each gets one "Items not in file" line with the correct total. To keep real items, also select the per-item CSV from the same export.`
      );
    if (noTotals)
      notes.push(
        'Discounts and tax are not in the per-item CSV — select the per-sale CSV too for exact totals.'
      );
    notes.push('Stock levels are not changed.');
    if (
      !(await confirmDialog(notes.join(' '), {
        okLabel: 'Import',
        danger: false,
      }))
    )
      return;

    const prefix = state.general.receiptPrefix;
    let nextNumber = state.general.nextNumber;
    for (const t of fresh) {
      const rest = t.number.startsWith(prefix)
        ? t.number.slice(prefix.length)
        : '';
      if (/^\d+$/.test(rest))
        nextNumber = Math.max(nextNumber, parseInt(rest, 10) + 1);
    }
    const general = { ...state.general, nextNumber };
    try {
      await DB.bulkPut('transactions', fresh);
      if (nextNumber !== state.general.nextNumber)
        await DB.put('settings', general, 'general');
    } catch (err) {
      toast(`Import failed: ${err.message}`, 'error');
      return;
    }
    state.general = general;
    state.transactions = [...state.transactions, ...fresh].sort(
      (a, b) => b.createdAt - a.createdAt
    );
    renderTransactions();
    renderSyncStatus();
    toast(`Imported ${plural(fresh.length, 'sale')}`);
  }

  // Stock is restored on void, so a sale must never be voided twice.
  const voiding = new Set();

  function bindTransactions() {
    const importInput = $('#import-csv-file');
    $('#import-csv').addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', () => {
      const files = [...importInput.files];
      importInput.value = '';
      if (files.length) importCsvFiles(files);
    });

    ['#txn-search', '#txn-from', '#txn-to', '#txn-method'].forEach((sel) =>
      $(sel).addEventListener('input', renderTransactions)
    );
    $('#txn-reset').addEventListener('click', () => {
      ['#txn-search', '#txn-from', '#txn-to', '#txn-method'].forEach(
        (sel) => ($(sel).value = '')
      );
      renderTransactions();
    });
    $('#export-csv').addEventListener('click', () => exportTransactions('csv'));
    $('#export-xlsx').addEventListener('click', () =>
      exportTransactions('xlsx')
    );

    $('#txn-rows').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const txn = state.transactions.find(
        (t) => t.id === btn.closest('tr').dataset.id
      );
      if (!txn) return;
      const action = btn.dataset.action;
      if (action === 'view') return showReceipt(txn);
      if (action === 'print') return printReceipt(txn);

      if (voiding.has(txn.id)) return;
      const note = txn.syncedAt
        ? ' It has already been sent to Google Sheets and will remain there.'
        : '';
      const ok = await confirmDialog(
        `Void receipt ${txn.number}? It will be removed from records and tracked stock will be restored.${note}`,
        { okLabel: 'Void sale' }
      );
      if (!ok || voiding.has(txn.id) || !state.transactions.includes(txn))
        return;
      voiding.add(txn.id);
      try {
        await DB.voidSale(txn);
      } catch (err) {
        toast(`Could not void sale: ${err.message}`, 'error');
        return;
      } finally {
        voiding.delete(txn.id);
      }
      state.transactions = state.transactions.filter((t) => t.id !== txn.id);
      for (const item of txn.items) {
        const p = state.products.find((x) => x.id === item.productId);
        if (p && typeof p.stock === 'number')
          p.stock = round3(p.stock + item.qty);
      }
      renderTransactions();
      renderSyncStatus();
      toast(`Receipt ${txn.number} voided`);
    });
  }

  /* ========================================
     Reports
     ======================================== */
  function reportRange() {
    const range = $('#report-range').value;
    const today = startOfDay();
    if (range === 'today')
      return { from: today, bucket: 'hour', caption: 'by hour' };
    if (range === '7d')
      return { from: addDays(today, -6), bucket: 'day', caption: 'by day' };
    if (range === '30d')
      return { from: addDays(today, -29), bucket: 'day', caption: 'by day' };
    if (range === 'month') {
      const d = new Date();
      return {
        from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
        bucket: 'day',
        caption: 'by day',
      };
    }
    const oldest = state.transactions.length
      ? startOfDay(state.transactions[state.transactions.length - 1].createdAt)
      : today;
    return (today - oldest) / 864e5 > 62
      ? { from: oldest, bucket: 'month', caption: 'by month' }
      : { from: oldest, bucket: 'day', caption: 'by day' };
  }

  const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

  function bucketKey(ts, bucket) {
    const d = new Date(ts);
    if (bucket === 'hour') return String(d.getHours());
    if (bucket === 'month') return monthKey(d);
    return dayKey(d);
  }

  function buildBuckets(from, bucket) {
    const buckets = new Map();
    const now = new Date();
    if (bucket === 'hour') {
      for (let h = 0; h < 24; h++) {
        buckets.set(String(h), {
          label: `${pad(h)}:00`,
          short: `${pad(h)}h`,
          value: 0,
        });
      }
    } else if (bucket === 'day') {
      for (let d = new Date(from); d <= now; d.setDate(d.getDate() + 1)) {
        buckets.set(dayKey(d), {
          label: d.toLocaleDateString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }),
          short: d.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
          }),
          value: 0,
        });
      }
    } else {
      const start = new Date(from);
      for (
        let d = new Date(start.getFullYear(), start.getMonth(), 1);
        d <= now;
        d.setMonth(d.getMonth() + 1)
      ) {
        buckets.set(monthKey(d), {
          label: d.toLocaleDateString(undefined, {
            month: 'long',
            year: 'numeric',
          }),
          short: d.toLocaleDateString(undefined, {
            month: 'short',
            year: '2-digit',
          }),
          value: 0,
        });
      }
    }
    return buckets;
  }

  function renderBarChart(el, data) {
    const max = Math.max(...data.map((d) => d.value), 1);
    const every = Math.ceil(data.length / 10);
    el.innerHTML = `<div class="bars">${data
      .map(
        (d, i) =>
          `<div class="bar-col" title="${esc(d.label)}: ${esc(
            money(d.value)
          )}"><div class="bar-track"><div class="bar" style="height:${(
            (d.value / max) *
            100
          ).toFixed(1)}%"></div></div><span class="bar-label">${
            i % every === 0 ? esc(d.short) : ''
          }</span></div>`
      )
      .join('')}</div>`;
  }

  function renderReports() {
    const { from, bucket, caption } = reportRange();
    const list = state.transactions.filter((t) => t.createdAt >= from);
    const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0);

    const revenue = sum(list, (t) => t.total);
    const units = sum(list, (t) => sum(t.items, (i) => i.qty));
    const todayStart = startOfDay();
    const todayList = state.transactions.filter(
      (t) => t.createdAt >= todayStart
    );

    const kpi = (label, value, sub = '', cls = '') =>
      `<div class="kpi ${cls}"><span>${esc(label)}</span><strong>${esc(
        value
      )}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
    const sales = (n) => `${n} sale${n === 1 ? '' : 's'}`;
    $('#kpis').innerHTML = [
      kpi(
        'Today',
        money(sum(todayList, (t) => t.total)),
        sales(todayList.length),
        'highlight'
      ),
      kpi(
        'All-time revenue',
        money(sum(state.transactions, (t) => t.total)),
        sales(state.transactions.length)
      ),
      kpi('Range revenue', money(revenue), sales(list.length)),
      kpi(
        'Average sale',
        money(list.length ? Math.round(revenue / list.length) : 0)
      ),
      kpi('Units sold', fmtQty(round3(units))),
      kpi('Tax collected', money(sum(list, (t) => t.tax))),
      kpi('Discounts given', money(sum(list, (t) => t.discount))),
    ].join('');

    const buckets = buildBuckets(from, bucket);
    for (const t of list) {
      const b = buckets.get(bucketKey(t.createdAt, bucket));
      if (b) b.value += t.total;
    }
    $('#chart-caption').textContent = caption;
    renderBarChart($('#revenue-chart'), [...buckets.values()]);

    const items = new Map();
    for (const t of list) {
      for (const i of t.items) {
        if (i.placeholder) continue;
        const key = i.productId || `custom:${i.name.toLowerCase()}`;
        const entry = items.get(key) || { name: i.name, qty: 0, revenue: 0 };
        entry.qty += i.qty;
        entry.revenue += lineTotal(i);
        items.set(key, entry);
      }
    }
    const top = [...items.values()]
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .slice(0, 10);
    $('#top-items').innerHTML = top.length
      ? top
          .map((it, idx) => {
            const share = units ? (it.qty / units) * 100 : 0;
            return `<tr><td class="muted">${idx + 1}</td><td>${esc(
              it.name
            )}</td><td class="num">${fmtQty(
              round3(it.qty)
            )}</td><td class="num">${esc(
              money(it.revenue)
            )}</td><td><div class="share"><i style="width:${share.toFixed(
              1
            )}%"></i></div><small class="muted">${share.toFixed(
              1
            )}%</small></td></tr>`;
          })
          .join('')
      : '<tr><td colspan="5" class="empty-cell">No sales in this period.</td></tr>';

    const methods = Object.keys(PAYMENT_LABELS)
      .map((m) => {
        const txns = list.filter((t) => t.paymentMethod === m);
        return {
          label: PAYMENT_LABELS[m],
          count: txns.length,
          total: sum(txns, (t) => t.total),
        };
      })
      .filter((m) => m.count);
    $('#payment-breakdown').innerHTML = methods.length
      ? methods
          .map((m) => {
            const share = revenue ? (m.total / revenue) * 100 : 0;
            return `<div class="breakdown-row"><div class="breakdown-head"><span>${esc(
              m.label
            )} <small class="muted">· ${m.count}</small></span><strong>${esc(
              money(m.total)
            )}</strong></div><div class="share"><i style="width:${share.toFixed(
              1
            )}%"></i></div></div>`;
          })
          .join('')
      : '<p class="muted">No sales in this period.</p>';
  }

  function bindReports() {
    $('#report-range').addEventListener('change', renderReports);
  }

  /* ========================================
     Google Sheets sync (webhook)
     ======================================== */
  const APPS_SCRIPT = `// Pocket POS -> Google Sheets
const SALES_SHEET = "Sales";
const ITEMS_SHEET = "Sale Items";
const LOG_SHEET = "Sync Log";

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (data.type === "ping") {
      sheet_(ss, LOG_SHEET, ["Received", "Message"]).appendRow([new Date(), "Test from Pocket POS"]);
      return json_({ ok: true });
    }

    const sales = sheet_(ss, SALES_SHEET, ["Transaction ID", "Receipt #", "Date", "Customer", "Line items",
      "Subtotal", "Discount", "Tax", "Total", "Payment", "Tendered", "Change", "Currency"]);
    const items = sheet_(ss, ITEMS_SHEET, ["Transaction ID", "Receipt #", "Date", "Item", "SKU",
      "Unit price", "Qty", "Line total"]);

    const last = sales.getLastRow();
    const seen = new Set(last > 1
      ? sales.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return r[0]; })
      : []);

    const saleRows = [];
    const itemRows = [];
    (data.transactions || []).forEach(function (t) {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      saleRows.push([t.id, t.number, t.date, t.customer, t.items.length, t.subtotal, t.discount,
        t.tax, t.total, t.payment, t.tendered, t.change, t.currency]);
      t.items.forEach(function (i) {
        itemRows.push([t.id, t.number, t.date, i.name, i.sku, i.price, i.qty, i.total]);
      });
    });

    append_(sales, saleRows);
    append_(items, itemRows);
    return json_({ ok: true, added: saleRows.length });
  } finally {
    lock.releaseLock();
  }
}

function sheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  }
  return sh;
}

function append_(sh, rows) {
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;

  let syncing = false;

  const sheetPayload = (t) => ({
    id: t.id,
    number: t.number,
    date: isoLocal(t.createdAt),
    timestamp: new Date(t.createdAt).toISOString(),
    customer: t.customer || '',
    subtotal: toDecimal(t.subtotal),
    discount: toDecimal(t.discount),
    taxMode: t.taxMode,
    taxRate: t.taxRate,
    tax: toDecimal(t.tax),
    total: toDecimal(t.total),
    payment: PAYMENT_LABELS[t.paymentMethod] || t.paymentMethod,
    tendered: toDecimal(t.tendered),
    change: toDecimal(t.change),
    currency: t.currency,
    items: t.items.map((i) => ({
      name: i.name,
      sku: i.sku || '',
      price: toDecimal(i.price),
      qty: i.qty,
      total: toDecimal(lineTotal(i)),
    })),
  });

  // Apps Script web apps don't send CORS headers, so we post as a "simple"
  // no-cors request. The response is opaque; a resolved fetch means delivered.
  const postToWebhook = (body) =>
    fetch(state.sync.url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });

  async function syncPending({ silent = false } = {}) {
    if (syncing) return;
    if (!state.sync.url) {
      if (!silent) toast('Add a webhook URL in Settings first', 'warn');
      return;
    }
    const pending = state.transactions.filter((t) => !t.syncedAt).reverse();
    if (!pending.length) {
      if (!silent) toast('Everything is already synced');
      return;
    }
    syncing = true;
    renderSyncStatus();
    let sent = 0;
    try {
      for (let i = 0; i < pending.length; i += 50) {
        const batch = pending.slice(i, i + 50);
        await postToWebhook({
          type: 'sales',
          sentAt: new Date().toISOString(),
          transactions: batch.map(sheetPayload),
        });
        const now = Date.now();
        batch.forEach((t) => (t.syncedAt = now));
        await DB.bulkPut('transactions', batch);
        sent += batch.length;
      }
      if (!silent)
        toast(`Sent ${sent} sale${sent === 1 ? '' : 's'} to Google Sheets`);
    } catch (err) {
      if (!silent)
        toast(
          `Sync failed${sent ? ` after ${sent} sales` : ''} — will retry. ${
            err.message
          }`,
          'error'
        );
    } finally {
      syncing = false;
      renderSyncStatus();
      if (state.view === 'transactions') renderTransactions();
      if (state.view === 'settings') renderSyncBadge();
    }
  }

  function renderSyncStatus() {
    const el = $('#sync-status');
    const pending = state.transactions.filter((t) => !t.syncedAt).length;
    let text = '';
    let cls = '';
    if (!navigator.onLine) {
      text = 'Offline · saving locally';
      cls = 'warn';
    } else if (state.sync.url) {
      if (syncing) text = 'Syncing…';
      else if (pending) {
        text = `${pending} unsynced`;
        cls = 'warn';
      } else {
        text = 'Sheets up to date';
        cls = 'ok';
      }
    }
    el.textContent = text;
    el.className = `sync-status ${cls}`;
    el.hidden = !text;
    el.title = pending && state.sync.url ? 'Click to sync now' : '';
  }

  function renderSyncBadge() {
    const pending = state.transactions.filter((t) => !t.syncedAt).length;
    const badge = $('#sync-badge');
    badge.textContent = !state.sync.url
      ? 'Not connected'
      : pending
      ? `${pending} pending`
      : 'Up to date';
    badge.className = `badge ${
      !state.sync.url ? '' : pending ? 'pending' : 'ok'
    }`;
    $('#sync-now').textContent = pending
      ? `Sync pending (${pending})`
      : 'Sync pending';
  }

  /* ========================================
     Settings & data
     ======================================== */
  async function renderSettings() {
    const gForm = $('#general-form');
    Object.entries(state.general).forEach(([k, v]) => {
      const el = field(gForm, k);
      if (el) el.value = v;
    });
    const sForm = $('#sync-form');
    field(sForm, 'url').value = state.sync.url;
    field(sForm, 'auto').checked = state.sync.auto;
    $('#apps-script').textContent = APPS_SCRIPT;
    renderSyncBadge();

    const info = $('#storage-info');
    if (navigator.storage?.estimate) {
      const [{ usage = 0 }, persisted] = await Promise.all([
        navigator.storage.estimate(),
        navigator.storage.persisted ? navigator.storage.persisted() : false,
      ]);
      info.textContent = `${state.products.length} products · ${
        state.transactions.length
      } sales · ${(usage / 1024 / 1024).toFixed(2)} MB used · ${
        persisted
          ? 'Persistent storage granted'
          : 'Browser may clear data under storage pressure — keep backups'
      }`;
    }
  }

  async function reloadState() {
    const [products, transactions, general, receipt, sync] = await Promise.all([
      DB.getAll('products'),
      DB.getAll('transactions'),
      DB.get('settings', 'general'),
      DB.get('settings', 'receipt'),
      DB.get('settings', 'sync'),
    ]);
    state.products = products.sort(byName);
    state.transactions = transactions.sort((a, b) => b.createdAt - a.createdAt);
    state.general = { ...DEFAULT_GENERAL, ...general };
    state.receipt = { ...Receipt.DEFAULTS, ...receipt };
    state.sync = { ...DEFAULT_SYNC, ...sync };
    try {
      Utils.setCurrency(state.general.currency);
    } catch {
      state.general.currency = DEFAULT_GENERAL.currency;
      Utils.setCurrency(state.general.currency);
    }
  }

  function bindSettings() {
    $('#general-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      const currency = data.currency.trim().toUpperCase();
      try {
        Utils.setCurrency(currency);
      } catch {
        toast(`“${currency}” is not a valid ISO currency code`, 'error');
        return;
      }
      const next = {
        ...state.general,
        currency,
        receiptPrefix: data.receiptPrefix.trim(),
        taxMode: data.taxMode,
        taxRate: Math.min(Math.max(parseFloat(data.taxRate) || 0, 0), 100),
        taxLabel: data.taxLabel.trim() || 'Tax',
        nextNumber: Math.max(1, parseInt(data.nextNumber, 10) || 1),
      };
      try {
        await DB.put('settings', next, 'general');
      } catch (err) {
        Utils.setCurrency(state.general.currency);
        toast(`Could not save: ${err.message}`, 'error');
        return;
      }
      state.general = next;
      if (!state.cart.length) resetSale();
      renderSettings();
      toast('Defaults saved');
    });

    $('#sync-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const url = field(form, 'url').value.trim();
      if (url && !/^https:\/\//i.test(url)) {
        toast('Webhook URL must start with https://', 'error');
        return;
      }
      const next = { url, auto: field(form, 'auto').checked };
      try {
        await DB.put('settings', next, 'sync');
      } catch (err) {
        toast(`Could not save: ${err.message}`, 'error');
        return;
      }
      state.sync = next;
      renderSyncBadge();
      renderSyncStatus();
      toast(url ? 'Sync settings saved' : 'Sync disconnected');
    });

    $('#sync-test').addEventListener('click', async () => {
      if (!state.sync.url) {
        toast('Save a webhook URL first', 'warn');
        return;
      }
      try {
        await postToWebhook({ type: 'ping', sentAt: new Date().toISOString() });
        toast('Test sent — check the “Sync Log” tab in your sheet');
      } catch (err) {
        toast(`Could not reach the webhook: ${err.message}`, 'error');
      }
    });
    $('#sync-now').addEventListener('click', () => syncPending());
    $('#sync-status').addEventListener('click', () => syncPending());

    $('#copy-script').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(APPS_SCRIPT);
        toast('Script copied');
      } catch {
        toast('Copy failed — select the code and copy manually', 'warn');
      }
    });

    $('#backup-export').addEventListener('click', () => {
      const backup = {
        app: 'pocket-pos',
        version: 1,
        exportedAt: new Date().toISOString(),
        products: state.products,
        transactions: state.transactions,
        settings: {
          general: state.general,
          receipt: state.receipt,
          sync: state.sync,
        },
      };
      download(
        JSON.stringify(backup, null, 2),
        `pocket-pos-backup-${dayKey(Date.now())}.json`,
        'application/json'
      );
    });

    const backupFile = $('#backup-file');
    $('#backup-import').addEventListener('click', () => backupFile.click());
    backupFile.addEventListener('change', async () => {
      const file = backupFile.files[0];
      backupFile.value = '';
      if (!file) return;
      let data;
      try {
        data = JSON.parse(await file.text());
        if (
          data.app !== 'pocket-pos' ||
          !Array.isArray(data.products) ||
          !Array.isArray(data.transactions)
        ) {
          throw new Error('Not a Pocket POS backup');
        }
      } catch (err) {
        toast(`Invalid backup file: ${err.message}`, 'error');
        return;
      }
      const ok = await confirmDialog(
        `Replace all current data with this backup (${data.products.length} products, ${data.transactions.length} sales)?`,
        { okLabel: 'Replace data' }
      );
      if (!ok) return;
      try {
        await DB.replaceAll({
          products: data.products,
          transactions: data.transactions,
          settings: data.settings || {},
        });
        await reloadState();
      } catch (err) {
        toast(`Import failed: ${err.message}`, 'error');
        return;
      }
      resetSale();
      renderSyncStatus();
      RENDER[state.view]();
      toast('Backup restored');
    });

    $('#demo-load').addEventListener('click', loadDemo);

    $('#erase-all').addEventListener('click', async () => {
      const ok = await confirmDialog(
        'Erase ALL products, sales and settings from this browser? This cannot be undone — export a backup first.',
        { okLabel: 'Erase everything' }
      );
      if (!ok) return;
      try {
        await DB.clearAll();
        await reloadState();
      } catch (err) {
        toast(`Could not erase data: ${err.message}`, 'error');
        return;
      }
      resetSale();
      renderSyncStatus();
      RENDER[state.view]();
      toast('All data erased');
    });
  }

  /* ========================================
     Printlet integration guide
     ======================================== */
  function renderGuide() {
    const inPrintlet = Boolean(window.ReactNativeWebView);
    const status = $('#guide-status');
    status.textContent = inPrintlet ? 'Running in Printlet' : 'Running in a browser';
    status.classList.toggle('ok', inPrintlet);
    $('#guide-printer-settings').hidden = !inPrintlet;
    // The tab bar scrolls sideways on phones; keep the active tab visible.
    const tabs = $('.tabs');
    const tab = $('.tabs a[data-view="guide"]');
    tabs.scrollLeft = tab.offsetLeft - tabs.offsetLeft - tabs.clientWidth + tab.offsetWidth;
    window.scrollTo(0, 0);
  }

  function bindGuide() {
    $('#guide').addEventListener('click', async (e) => {
      // Hash links would be treated as routes, so jump between sections in script.
      const jump = e.target.closest('[data-guide-jump]');
      if (jump) {
        document.getElementById(jump.dataset.guideJump).scrollIntoView({ behavior: 'smooth' });
        return;
      }
      const copy = e.target.closest('[data-copy-code]');
      if (!copy) return;
      try {
        await navigator.clipboard.writeText($('pre', copy.closest('.guide-code')).textContent);
        toast('Code copied');
      } catch {
        toast('Copy failed — select the code and copy manually', 'warn');
      }
    });
    $('#guide-printer-settings').addEventListener('click', () =>
      window.ReactNativeWebView?.postMessage(JSON.stringify({ action: 'open-printer-setting' }))
    );
  }

  /* ========================================
     Theme
     ======================================== */
  const THEME_KEY = 'pocket-pos-theme';

  function applyTheme(theme) {
    const dark = theme === 'dark';
    if (dark) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    $('meta[name="theme-color"]').content = dark ? '#0a0a0f' : '#ffffff';
    $('#theme-toggle').setAttribute(
      'aria-label',
      dark ? 'Switch to light mode' : 'Switch to dark mode'
    );
  }

  function bindTheme() {
    applyTheme(document.documentElement.dataset.theme);
    $('#theme-toggle').addEventListener('click', () => {
      const next =
        document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {}
    });
  }

  /* ========================================
     Boot
     ======================================== */
  async function init() {
    bindTheme();
    try {
      await reloadState();
    } catch (err) {
      toast(`Local storage unavailable: ${err.message}`, 'error');
    }
    resetSale();
    bindPOS();
    bindProducts();
    bindDesigner();
    bindTransactions();
    bindReports();
    bindSettings();
    bindGuide();
    bindDialogs();
    window.addEventListener('hashchange', route);
    route();
    renderSyncStatus();

    window.addEventListener('online', () => {
      renderSyncStatus();
      if (state.sync.auto) syncPending({ silent: true });
    });
    window.addEventListener('offline', renderSyncStatus);
    if (state.sync.auto && navigator.onLine) syncPending({ silent: true });

    navigator.storage?.persist?.().catch(() => {});
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  init();
})();
