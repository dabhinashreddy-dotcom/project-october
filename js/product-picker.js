// ============================================================================
// NARIUS By Abhinash - Shared product picker + bill editor
//
// Sales History "Edit Bill" uses the same catalogue experience as the Billing
// page: a vertical category rail with counts, a searchable product grid, the
// add-on / variant customiser and quantity controls.
//
// Saving goes through db.editBill() -> edit_bill_atomic(), so the original
// bill number, token and transaction identity are preserved and inventory is
// moved inside one database transaction. This module never creates a sale.
// ============================================================================

(function () {
  'use strict';

  const RUPEE = '\u20B9';

  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
  const money = (value) => RUPEE + (Number(value) || 0).toFixed(2);
  const icon = (name, size) => (window.nariusIcon ? window.nariusIcon(name, size) : '');

  const tone = (message, kind) => {
    if (typeof window.NariusToast === 'function') return window.NariusToast(message, kind);
    if (window.NariusBillEditor && typeof window.NariusBillEditor.toast === 'function') {
      return window.NariusBillEditor.toast(message, kind);
    }
  };

  function categoryOrder(categories) {
    return (categories || []).slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }

  function productPriceLabel(product) {
    const variants = (product.variants || []).filter((v) => v && v.is_active !== false);
    if (variants.length) {
      const prices = variants.map((v) => Number(v.price) || 0);
      const min = Math.min.apply(null, prices);
      const max = Math.max.apply(null, prices);
      return min === max ? money(min) : money(min) + ' - ' + money(max);
    }
    return money(product.selling_price);
  }

  function addonSum(addons) {
    return round2((addons || []).reduce(
      (sum, addon) => sum + (Number(addon.price) || 0) * (Number(addon.quantity) || 1),
      0
    ));
  }

  function signature(item) {
    const keys = (item.addons || [])
      .map((addon) => [addon.name || '', addon.option || ''].join('|'))
      .sort()
      .join(',');
    return [item.product_id || '', item.variant_name || '', keys].join('~');
  }

  // ---------------------------------------------------------------- modal shell

  function openShell(html, cardClass) {
    const root = document.getElementById('modal-root');
    if (!root) return null;
    root.innerHTML = '<div class="modal-backdrop" data-modal-close></div>' +
      '<div class="modal-card ' + (cardClass || '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    root.hidden = false;
    document.body.classList.add('modal-open');
    root.querySelectorAll('[data-modal-close]').forEach((el) => {
      el.addEventListener('click', closeShell);
    });
    return root;
  }

  function closeShell() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  // ---------------------------------------------------------------- customiser

  function openCustomiser(options) {
    const product = options.product;
    const existing = options.item || null;
    const onCommit = options.onCommit;
    const variants = (product.variants || []).filter((v) => v && v.is_active !== false);
    const groups = (product.addons || []).filter(Boolean);

    let variant = null;
    if (variants.length) {
      variant = existing && existing.variant_name
        ? variants.find((v) => v.name === existing.variant_name) || variants[0]
        : variants[0];
    }
    let qty = existing ? Math.max(1, Number(existing.quantity) || 1) : 1;

    const selected = new Map();
    (existing ? existing.addons || [] : []).forEach((addon) => {
      selected.set([addon.name || '', addon.option || ''].join('|'), { ...addon, quantity: Number(addon.quantity) || 1 });
    });

    const variantHtml = variants.length
      ? '<div class="variant-block compact"><span class="modal-label">Size / variant</span><div class="variant-list inline">' +
        variants.map((v, index) =>
          '<button type="button" class="variant-option' + (v === variant ? ' active' : '') + '" data-variant="' + index + '">' +
          '<span>' + esc(v.name) + '</span><strong>' + money(v.price) + '</strong></button>').join('') +
        '</div></div>'
      : '';

    const addonHtml = groups.length
      ? groups.map((group) => {
        const opts = (group.options || []).map((option) => {
          const key = [group.name || '', option.name || ''].join('|');
          const on = selected.has(key);
          return '<button type="button" class="addon-option' + (on ? ' active' : '') + '"' +
            ' data-group-name="' + esc(group.name) + '" data-option-name="' + esc(option.name) + '"' +
            ' data-price="' + Number(option.price || 0) + '" data-single="' + (group.selection_type === 'single' ? '1' : '0') + '"' +
            ' aria-pressed="' + (on ? 'true' : 'false') + '"><span>' + esc(option.name) + '</span>' +
            '<strong>+' + money(option.price) + '</strong></button>';
        }).join('');
        return '<div class="addon-group"><h3>' + esc(group.name) +
          (group.selection_type === 'single' ? '<span class="addon-tag">Choose one</span>' : '') +
          '</h3><div class="addon-options">' + opts + '</div></div>';
      }).join('')
      : '<p class="addon-empty">No add-ons for this product.</p>';

    const overlay = document.createElement('div');
    overlay.className = 'be-sheet';
    overlay.innerHTML =
      '<div class="be-sheet-backdrop" data-sheet-close></div>' +
      '<div class="be-sheet-card" role="dialog" aria-modal="true" aria-label="Customise ' + esc(product.name) + '">' +
      '<div class="be-sheet-head">' +
      '<div><span class="modal-eyebrow">' + (existing ? 'Edit item' : 'Customise item') + '</span>' +
      '<h2>' + esc(product.name) + '</h2>' +
      '<p class="be-sheet-price">Base price <strong id="be-sheet-base">' + money(variant ? variant.price : product.selling_price) + '</strong>' +
      (product.category_name ? ' \u00b7 ' + esc(product.category_name) : '') + '</p></div>' +
      '<button type="button" class="icon-btn" data-sheet-close aria-label="Close">' + icon('close', 18) + '</button>' +
      '</div>' +
      '<div class="be-sheet-scroll">' + variantHtml +
      '<div class="addon-groups">' + addonHtml + '</div></div>' +
      '<div class="be-sheet-foot">' +
      '<div class="be-sheet-qty"><span class="modal-label">Quantity</span>' +
      '<div class="qty-control">' +
      '<button type="button" id="be-qty-dec" aria-label="Decrease quantity">' + icon('minus', 14) + '</button>' +
      '<span id="be-qty-value">' + qty + '</span>' +
      '<button type="button" id="be-qty-inc" aria-label="Increase quantity">' + icon('plus', 14) + '</button>' +
      '</div></div>' +
      '<div class="be-sheet-total"><span>Line total</span><strong id="be-sheet-total">' + money(0) + '</strong></div>' +
      '<div class="be-sheet-actions">' +
      '<button type="button" class="btn btn-ghost" data-sheet-close>Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="be-sheet-commit">' + (existing ? 'Update item' : 'Add item') + '</button>' +
      '</div></div></div>';

    document.body.appendChild(overlay);
    document.body.classList.add('modal-open');

    const baseEl = overlay.querySelector('#be-sheet-base');
    const qtyEl = overlay.querySelector('#be-qty-value');
    const totalEl = overlay.querySelector('#be-sheet-total');

    const recalc = () => {
      const unit = variant ? Number(variant.price) : Number(product.selling_price) || 0;
      const extras = Array.from(selected.values())
        .reduce((sum, addon) => sum + (Number(addon.price) || 0) * (Number(addon.quantity) || 1), 0);
      if (baseEl) baseEl.textContent = money(unit);
      if (qtyEl) qtyEl.textContent = String(qty);
      if (totalEl) totalEl.textContent = money(round2((unit + extras) * qty));
    };

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };

    const close = () => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      if (!document.getElementById('modal-root') || document.getElementById('modal-root').hidden) {
        document.body.classList.remove('modal-open');
      }
    };

    document.addEventListener('keydown', onKey);

    overlay.querySelectorAll('[data-sheet-close]').forEach((el) => el.addEventListener('click', close));

    overlay.querySelectorAll('[data-variant]').forEach((button) => {
      button.addEventListener('click', () => {
        variant = variants[Number(button.dataset.variant)];
        overlay.querySelectorAll('[data-variant]').forEach((other) => other.classList.remove('active'));
        button.classList.add('active');
        recalc();
      });
    });

    overlay.querySelectorAll('.addon-option').forEach((button) => {
      button.addEventListener('click', () => {
        const key = [button.dataset.groupName || '', button.dataset.optionName || ''].join('|');
        if (selected.has(key)) {
          selected.delete(key);
          button.classList.remove('active');
          button.setAttribute('aria-pressed', 'false');
          recalc();
          return;
        }
        if (button.dataset.single === '1') {
          overlay.querySelectorAll('.addon-option').forEach((other) => {
            if (other.dataset.groupName !== button.dataset.groupName) return;
            selected.delete([other.dataset.groupName || '', other.dataset.optionName || ''].join('|'));
            other.classList.remove('active');
            other.setAttribute('aria-pressed', 'false');
          });
        }
        selected.set(key, {
          name: button.dataset.groupName || 'Add-on',
          option: button.dataset.optionName || null,
          price: Number(button.dataset.price) || 0,
          quantity: 1
        });
        button.classList.add('active');
        button.setAttribute('aria-pressed', 'true');
        recalc();
      });
    });

    overlay.querySelector('#be-qty-inc')?.addEventListener('click', () => {
      qty = Math.min(99, qty + 1);
      recalc();
    });
    overlay.querySelector('#be-qty-dec')?.addEventListener('click', () => {
      qty = Math.max(1, qty - 1);
      recalc();
    });

    overlay.querySelector('#be-sheet-commit')?.addEventListener('click', () => {
      const addons = Array.from(selected.values());
      onCommit({
        variant_name: variant ? variant.name : null,
        unit_price: variant ? Number(variant.price) : Number(product.selling_price) || 0,
        quantity: qty,
        addons,
        addons_total: addonSum(addons)
      }, close);
    });

    recalc();
    const firstFocus = overlay.querySelector('#be-sheet-commit');
    if (firstFocus) firstFocus.focus({ preventScroll: true });
  }

  // --------------------------------------------------------------- bill editor

  function openBillEditor(options) {
    const bill = options.bill;
    const profile = options.profile || {};
    const catalog = options.catalog || { products: [], categories: [] };
    const products = (catalog.products || []).slice();
    const categories = catalog.categories || [];
    const inclusive = profile.tax_mode === 'inclusive';
    const taxName = profile.tax_name || 'GST';

    const billNumber = bill.bill_no != null ? bill.bill_no : bill.bill_number;
    const token = bill.token_no != null && bill.token_no !== '' ? String(bill.token_no) : '';

    let keySeq = 0;
    const items = (bill.items || []).map((item) => {
      const addons = (item.addons || []).map((addon) => ({
        name: addon.name || addon.addon_name || 'Add-on',
        option: addon.option || addon.option_name || null,
        price: Number(addon.price) || 0,
        quantity: Number(addon.quantity) || 1
      }));
      return {
        key: keySeq++,
        product_id: item.product_id || null,
        product_name: item.product_name || item.name || 'Item',
        variant_name: item.variant_name || null,
        hsn_code: item.hsn_code || null,
        unit: item.unit || 'pcs',
        quantity: Math.max(1, Number(item.quantity) || 1),
        unit_price: Number(item.unit_price) || 0,
        tax_rate: Number(item.tax_rate) || 0,
        addons,
        addons_total: addonSum(addons)
      };
    });

    let filter = 'all';
    let search = '';
    let discountType = bill.discount_type === 'percent' ? 'percent' : 'fixed';
    let discountValue = Number(bill.discount_amount) || 0;
    let payment = bill.payment_method || 'cash';
    const hadSplit = payment === 'split' || (bill.payments || []).length > 1;
    let busy = false;

    const findProduct = (id) => products.find((product) => String(product.id) === String(id));
    const selectedQty = (productId) => items
      .filter((item) => String(item.product_id) === String(productId))
      .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

    const visibleProducts = () => {
      const term = search.trim().toLowerCase();
      let list = products.slice();
      if (filter !== 'all') list = list.filter((product) => product.category_name === filter);
      if (term) {
        list = list.filter((product) =>
          String(product.name || '').toLowerCase().includes(term) ||
          String(product.category_name || '').toLowerCase().includes(term));
      }
      const order = {};
      categoryOrder(categories).forEach((category, index) => { order[category.name] = index; });
      return list.sort((a, b) => {
        const ca = order[a.category_name] == null ? 999 : order[a.category_name];
        const cb = order[b.category_name] == null ? 999 : order[b.category_name];
        if (ca !== cb) return ca - cb;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
    };

    const categoryCounts = () => {
      const counts = {};
      products.forEach((product) => {
        counts[product.category_name] = (counts[product.category_name] || 0) + 1;
      });
      return counts;
    };

    const modal = openShell(
      '<div class="modal-head bill-editor-head"><div class="be-head-title">' +
      '<h2><span class="be-head-eyebrow">Edit bill</span> Bill No. ' + esc(billNumber) + (token ? ' <span class="be-token">Token ' + esc(token) + '</span>' : '') + '</h2>' +
      '<p class="be-head-note">Bill, token and payments are kept; stock and totals are corrected.</p>' +
      '</div><button type="button" class="icon-btn" data-modal-close aria-label="Close">' + icon('close', 18) + '</button></div>' +
      '<div class="bill-editor">' +
      '<section class="be-catalog" aria-label="Products">' +
      '<div class="be-search-row">' +
      '<div class="pos-search"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>' +
      '<input type="search" id="be-search" placeholder="Search products" autocomplete="off" aria-label="Search products"></div>' +
      '<span class="pos-result-count" id="be-result-count">0 items</span></div>' +
      '<div class="be-body">' +
      '<aside class="be-rail" aria-label="Product categories">' +
      '<div class="category-rail-head"><span>Categories</span><span class="category-rail-count" id="be-category-count">0</span></div>' +
      '<div class="category-filters" id="be-categories" role="tablist"></div></aside>' +
      '<div class="be-products" id="be-products"><p class="empty-state">Loading products\u2026</p></div>' +
      '</div></section>' +
      '<section class="be-order" aria-label="Order details">' +
      '<div class="be-order-scroll" id="be-order-scroll">' +
      '<div class="be-field-row">' +
      '<div class="field"><label>Order type</label><div class="segmented be-segmented" id="be-order-type">' +
      '<button type="button" data-order-type="dine_in" class="' + (bill.order_type !== 'takeaway' ? 'active' : '') + '">Dine-in</button>' +
      '<button type="button" data-order-type="takeaway" class="' + (bill.order_type === 'takeaway' ? 'active' : '') + '">Takeaway</button></div></div>' +
      '<div class="field" id="be-table-field"><label for="be-table">Table</label>' +
      '<input type="text" id="be-table" maxlength="12" value="' + esc(bill.table_no || '') + '"></div>' +
      '</div>' +
      '<div class="be-field-row">' +
      '<div class="field"><label for="be-phone">Customer phone</label>' +
      '<input type="tel" id="be-phone" inputmode="numeric" maxlength="10" value="' + esc(bill.customer_phone || '') + '" placeholder="10-digit phone"></div>' +
      '<div class="field"><label for="be-name">Customer name</label>' +
      '<input type="text" id="be-name" maxlength="80" value="' + esc(bill.customer_name || '') + '"></div>' +
      '</div>' +
      '<div class="be-items-head"><h3>Selected items <span id="be-item-count"></span></h3>' +
      '<span class="cart-hint">Tap a product to add it</span></div>' +
      '<div class="be-items" id="be-items"></div>' +
      '<div class="be-field-row">' +
      '<div class="field"><label for="be-kitchen">Kitchen notes</label>' +
      '<input type="text" id="be-kitchen" maxlength="200" value="' + esc(bill.kitchen_notes || '') + '" placeholder="Optional"></div>' +
      '</div>' +
      '<div class="field"><label for="be-notes">Bill note <span class="optional">optional</span></label>' +
      '<textarea id="be-notes" rows="2" maxlength="300">' + esc(bill.notes || '') + '</textarea></div>' +
      '<div class="be-field-row">' +
      '<div class="field"><label>Discount</label><div class="be-discount">' +
      '<div class="segmented be-segmented" id="be-discount-type">' +
      '<button type="button" data-discount-type="fixed">' + RUPEE + '</button>' +
      '<button type="button" data-discount-type="percent">%</button></div>' +
      '<input type="number" id="be-discount" min="0" step="0.01" value="' + discountValue + '" aria-label="Discount amount"></div></div>' +
      '<div class="field"><label for="be-payment">Payment method</label>' +
      '<select id="be-payment">' +
      ['cash', 'upi', 'card', 'credit', 'other'].map((method) =>
        '<option value="' + method + '"' + (payment === method ? ' selected' : '') + '>' +
        (method === 'upi' ? 'UPI' : method.charAt(0).toUpperCase() + method.slice(1)) + '</option>').join('') +
      (hadSplit ? '<option value="split"' + (payment === 'split' ? ' selected' : '') + '>Split</option>' : '') +
      '</select></div></div>' +
      '<div class="field"><label for="be-reason">Reason for edit <span class="required">Required</span></label>' +
      '<input type="text" id="be-reason" maxlength="160" placeholder="e.g. wrong quantity entered" value="' + esc(bill.edit_reason || '') + '"></div>' +
      '</div>' +
      '<div class="be-summary">' +
      '<button type="button" class="be-totals-toggle" id="be-totals-toggle" aria-expanded="false" aria-controls="be-totals">' +
      '<span class="be-totals-toggle-label">Total</span>' +
      '<span class="be-totals-toggle-value" id="be-totals-value">' + RUPEE + '0.00</span>' +
      '<svg class="be-totals-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
      '</button>' +
      '<div class="be-totals" id="be-totals" hidden></div>' +
      '<p class="form-error" id="be-error" hidden></p>' +
      '<div class="be-summary-actions">' +
      '<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="be-save">Save changes</button>' +
      '</div></div>' +
      '</section></div>',
      'modal-card-editor'
    );

    if (!modal) return;

    const listEl = modal.querySelector('#be-items');
    const productsEl = modal.querySelector('#be-products');
    const railEl = modal.querySelector('#be-categories');
    const totalsEl = modal.querySelector('#be-totals');
    const errorEl = modal.querySelector('#be-error');

    const totalsToggle = modal.querySelector('#be-totals-toggle');
    totalsToggle?.addEventListener('click', () => {
      const open = totalsToggle.getAttribute('aria-expanded') === 'true';
      totalsToggle.setAttribute('aria-expanded', String(!open));
      totalsToggle.classList.toggle('open', !open);
      totalsEl.hidden = open;
    });

    modal.querySelector('#be-search')?.addEventListener('input', (event) => {
      search = event.target.value || '';
      renderProducts();
    });

    railEl?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-filter]');
      if (!button) return;
      filter = button.dataset.filter;
      renderCategories();
      renderProducts();
    });

    productsEl?.addEventListener('click', (event) => {
      const card = event.target.closest('[data-product]');
      if (!card) return;
      const product = findProduct(card.dataset.product);
      if (!product) return;
      addProduct(product);
    });

    productsEl?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const card = event.target.closest('[data-product]');
      if (!card) return;
      event.preventDefault();
      const product = findProduct(card.dataset.product);
      if (product) addProduct(product);
    });

    modal.querySelector('#be-order-type')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-order-type]');
      if (!button) return;
      modal.querySelectorAll('#be-order-type [data-order-type]').forEach((el) => {
        el.classList.toggle('active', el === button);
      });
      const field = modal.querySelector('#be-table-field');
      if (field) field.hidden = button.dataset.orderType !== 'dine_in';
    });

    modal.querySelector('#be-discount-type')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-discount-type]');
      if (!button) return;
      discountType = button.dataset.discountType === 'percent' ? 'percent' : 'fixed';
      modal.querySelectorAll('#be-discount-type [data-discount-type]').forEach((el) => {
        el.classList.toggle('active', el === button);
      });
      const input = modal.querySelector('#be-discount');
      if (input) input.max = discountType === 'percent' ? '100' : '';
      renderTotals();
    });

    modal.querySelector('#be-discount')?.addEventListener('input', (event) => {
      discountValue = Math.max(0, Number(event.target.value) || 0);
      renderTotals();
    });
    modal.querySelector('#be-payment')?.addEventListener('change', (event) => {
      payment = event.target.value || 'cash';
    });

    const setError = (message) => {
      if (!errorEl) return;
      errorEl.textContent = message || '';
      errorEl.hidden = !message;
    };

    const addonsSummary = (item) => (item.addons || []).map((addon) =>
      '<span class="be-addon-chip">+ ' + esc(addon.option || addon.name) +
      (Number(addon.price) ? ' ' + money(addon.price) : '') +
      (Number(addon.quantity) > 1 ? ' \u00d7' + Number(addon.quantity) : '') + '</span>').join('');

    const itemHtml = (item) => {
      const line = round2((item.unit_price + item.addons_total) * item.quantity);
      const product = item.product_id ? findProduct(item.product_id) : null;
      const variant = item.variant_name
        ? '<span class="be-variant">' + esc(item.variant_name) + '</span>' : '';
      const addons = addonsSummary(item);
      return '<div class="be-item" data-item="' + item.key + '">' +
        '<div class="be-item-main">' +
        '<p class="be-item-name">' + esc(item.product_name) + variant + '</p>' +
        (addons ? '<p class="be-item-addons">' + addons + '</p>' : '') +
        '<p class="be-item-meta">' + money(item.unit_price) + ' \u00d7 ' + item.quantity + '</p>' +
        '</div>' +
        '<div class="be-item-side">' +
        '<strong class="be-item-line">' + money(line) + '</strong>' +
        '<div class="qty-control">' +
        '<button type="button" data-dec aria-label="Decrease quantity">' + icon('minus', 13) + '</button>' +
        '<span>' + item.quantity + '</span>' +
        '<button type="button" data-inc aria-label="Increase quantity">' + icon('plus', 13) + '</button>' +
        '</div>' +
        '<div class="be-item-actions">' +
        '<button type="button" class="link-btn" data-customise' + (product ? '' : ' disabled') + '>Customise</button>' +
        '<button type="button" class="icon-btn danger" data-remove aria-label="Remove ' + esc(item.product_name) + '">' + icon('trash', 15) + '</button>' +
        '</div></div></div>';
    };

    const renderItems = () => {
      if (!listEl) return;
      if (!items.length) {
        listEl.innerHTML = '<p class="empty-state">No items. Pick a product to add it back.</p>';
      } else {
        listEl.innerHTML = items.map(itemHtml).join('');
      }
      const count = items.reduce((sum, item) => sum + Number(item.quantity), 0);
      const badge = modal.querySelector('#be-item-count');
      if (badge) badge.textContent = count + (count === 1 ? ' item' : ' items');
      renderTotals();
      renderProducts();
    };

    const effectiveRate = (item) => {
      const own = Number(item.tax_rate) || 0;
      if (own > 0) return own;
      return profile.apply_default_tax ? Number(profile.default_tax_rate) || 0 : 0;
    };

    const computeTotals = () => {
      let net = 0;
      let tax = 0;
      let gross = 0;
      items.forEach((item) => {
        const amount = (item.unit_price + item.addons_total) * item.quantity;
        const rate = effectiveRate(item) / 100;
        if (inclusive && rate > 0) {
          const base = amount / (1 + rate);
          net += base;
          tax += amount - base;
          gross += amount;
        } else {
          net += amount;
          tax += amount * rate;
          gross += amount * (1 + rate);
        }
      });
      let discount;
      if (discountType === 'percent') {
        discount = gross * Math.min(Math.max(discountValue, 0), 100) / 100;
      } else {
        discount = Math.min(Math.max(discountValue, 0), gross);
      }
      discount = round2(discount);
      const ratio = gross > 0 ? Math.max(0, (gross - discount) / gross) : 0;
      return {
        subtotal: round2(net * ratio),
        tax: round2(tax * ratio),
        discount,
        total: Math.max(0, round2(gross - discount)),
        ratio
      };
    };

    const renderTotals = () => {
      const totals = computeTotals();
      if (!totalsEl) return;
      const valueEl = modal.querySelector('#be-totals-value');
      if (valueEl) valueEl.textContent = money(totals.total);
      totalsEl.innerHTML =
        '<div><span>Subtotal</span><span>' + money(totals.subtotal) + '</span></div>' +
        '<div><span>' + esc(taxName) + (inclusive ? ' (included)' : '') + '</span><span>' + money(totals.tax) + '</span></div>' +
        '<div><span>Discount</span><span>' + (totals.discount > 0 ? '-' : '') + money(totals.discount) + '</span></div>' +
        '<div class="be-total"><span>Total</span><span>' + money(totals.total) + '</span></div>';
    };

    const renderCategories = () => {
      if (!railEl) return;
      const counts = categoryCounts();
      const names = categoryOrder(categories)
        .map((category) => category.name)
        .filter((name) => counts[name]);
      const buttons = [
        '<button type="button" class="category-btn' + (filter === 'all' ? ' active' : '') + '" data-filter="all" role="tab" aria-selected="' + (filter === 'all') + '">' +
        '<span class="category-name">All</span><span class="category-count">' + products.length + '</span></button>'
      ];
      names.forEach((name) => {
        const active = filter === name;
        buttons.push('<button type="button" class="category-btn' + (active ? ' active' : '') + '" data-filter="' + esc(name) + '" role="tab" aria-selected="' + active + '">' +
          '<span class="category-name">' + esc(name) + '</span><span class="category-count">' + counts[name] + '</span></button>');
      });
      railEl.innerHTML = buttons.join('');
      const total = modal.querySelector('#be-category-count');
      if (total) total.textContent = String(names.length);
    };

    const renderProducts = () => {
      if (!productsEl) return;
      const list = visibleProducts();
      const countEl = modal.querySelector('#be-result-count');
      if (countEl) countEl.textContent = list.length + (list.length === 1 ? ' item' : ' items');
      if (!list.length) {
        productsEl.innerHTML = '<p class="empty-state">No products match this search.</p>';
        return;
      }
      productsEl.innerHTML = '<div class="product-grid-inner">' + list.map((product) => {
        const qty = selectedQty(product.id);
        return '<div class="product-card be-product-card' + (qty > 0 ? ' selected' : '') + '" data-product="' + esc(product.id) + '" role="button" tabindex="0" aria-label="Add ' + esc(product.name) + '">' +
          '<span class="product-body"><span class="product-name">' + esc(product.name) + '</span>' +
          '<span class="product-price">' + productPriceLabel(product) + '</span></span>' +
          (qty > 0 ? '<span class="product-qty" aria-label="' + qty + ' in bill">' + qty + '</span>' : '') +
          '</div>';
      }).join('') + '</div>';
    };

    const addProduct = (product) => {
      const variants = (product.variants || []).filter((v) => v && v.is_active !== false);
      const groups = (product.addons || []).filter(Boolean);
      if (!variants.length && !groups.length) {
        const addons = [];
        const item = {
          key: keySeq++,
          product_id: product.id,
          product_name: product.name,
          variant_name: null,
          hsn_code: product.hsn_code || null,
          unit: 'pcs',
          quantity: 1,
          unit_price: Number(product.selling_price) || 0,
          tax_rate: Number(product.gst_rate) || 0,
          addons,
          addons_total: 0
        };
        const existing = items.find((row) => signature(row) === signature(item));
        if (existing) existing.quantity += 1;
        else items.push(item);
        setError('');
        renderItems();
        return;
      }
      openCustomiser({
        product,
        item: null,
        onCommit: (picked, close) => {
          const item = {
            key: keySeq++,
            product_id: product.id,
            product_name: product.name,
            variant_name: picked.variant_name,
            hsn_code: product.hsn_code || null,
            unit: 'pcs',
            quantity: picked.quantity,
            unit_price: picked.unit_price,
            tax_rate: Number(product.gst_rate) || 0,
            addons: picked.addons,
            addons_total: picked.addons_total
          };
          const existing = items.find((row) => signature(row) === signature(item));
          if (existing) existing.quantity += picked.quantity;
          else items.push(item);
          close();
          setError('');
          renderItems();
        }
      });
    };

    listEl?.addEventListener('click', (event) => {
      const row = event.target.closest('[data-item]');
      if (!row) return;
      const item = items.find((entry) => String(entry.key) === row.dataset.item);
      if (!item) return;
      if (event.target.closest('[data-inc]')) {
        item.quantity = Math.min(99, item.quantity + 1);
        renderItems();
        return;
      }
      if (event.target.closest('[data-dec]')) {
        if (item.quantity <= 1) {
          items.splice(items.indexOf(item), 1);
        } else {
          item.quantity -= 1;
        }
        renderItems();
        return;
      }
      if (event.target.closest('[data-remove]')) {
        items.splice(items.indexOf(item), 1);
        renderItems();
        return;
      }
      const customise = event.target.closest('[data-customise]');
      if (customise) {
        const product = item.product_id ? findProduct(item.product_id) : null;
        if (!product) {
          setError('This product is no longer in the catalogue, so its add-ons cannot be changed. Quantity still works.');
          return;
        }
        openCustomiser({
          product,
          item,
          onCommit: (picked, close) => {
            item.variant_name = picked.variant_name;
            item.unit_price = picked.unit_price;
            item.quantity = picked.quantity;
            item.addons = picked.addons;
            item.addons_total = picked.addons_total;
            close();
            renderItems();
          }
        });
      }
    });

    const buildPayments = (total) => {
      if (total <= 0) return [];
      if (payment !== 'split') return [{ method: payment, amount: total }];
      const base = (bill.payments || []).filter((entry) => Number(entry.amount) > 0);
      if (!base.length) return [{ method: 'cash', amount: total }];
      const sum = base.reduce((acc, entry) => acc + Number(entry.amount), 0);
      let allocated = 0;
      return base.map((entry, index) => {
        const amount = index === base.length - 1
          ? round2(total - allocated)
          : round2(total * (Number(entry.amount) / sum));
        allocated = round2(allocated + amount);
        return { method: entry.method || 'cash', amount };
      });
    };

    modal.querySelector('#be-save')?.addEventListener('click', async () => {
      if (busy) return;
      setError('');
      if (!items.length) return setError('Add at least one item before saving.');
      const reason = (modal.querySelector('#be-reason')?.value || '').trim();
      if (!reason) return setError('Enter a reason for this change.');
      let phone = String(modal.querySelector('#be-phone')?.value || '').replace(/\D/g, '');
      if (phone.length === 11 && phone.startsWith('0')) phone = phone.slice(1);
      if (phone && phone.length !== 10) return setError('Enter a valid 10-digit phone number.');

      const totals = computeTotals();
      const totalsSafe = computeTotals();
      const method = payment || 'cash';
      const orderType = modal.querySelector('#be-order-type [data-order-type].active')?.dataset.orderType === 'takeaway'
        ? 'takeaway' : 'dine_in';
      const tableNo = orderType === 'dine_in'
        ? (modal.querySelector('#be-table')?.value || '').trim() || null
        : null;

      const payments = buildPayments(totalsSafe.total);
      const hasCredit = payments.some((entry) => entry.method === 'credit');
      let paymentStatus = 'paid';
      if (hasCredit) paymentStatus = payments.length > 1 ? 'partial' : 'credit';

      const payload = {
        customer_name: (modal.querySelector('#be-name')?.value || '').trim() || null,
        customer_phone: phone || null,
        order_type: orderType,
        table_no: tableNo,
        kitchen_notes: (modal.querySelector('#be-kitchen')?.value || '').trim() || null,
        notes: (modal.querySelector('#be-notes')?.value || '').trim(),
        edit_reason: reason,
        subtotal: totals.subtotal,
        tax_amount: totals.tax,
        discount_amount: totals.discount,
        discount_type: discountType,
        total_amount: totals.total,
        payment_method: method,
        payment_status: paymentStatus,
        payment_details: payment === 'split' ? { split: Object.fromEntries(payments.map((entry) => [entry.method, entry.amount])) } : {},
        items: items.map((item) => {
          const amount = (item.unit_price + item.addons_total) * item.quantity;
          const rate = effectiveRate(item);
          const taxAmount = inclusive && rate > 0
            ? amount - amount / (1 + rate / 100)
            : amount * rate / 100;
          return {
            product_id: item.product_id,
            product_name: item.product_name,
            variant_name: item.variant_name,
            hsn_code: item.hsn_code,
            quantity: item.quantity,
            unit: item.unit || 'pcs',
            unit_price: item.unit_price,
            discount_amount: 0,
            discount_type: 'fixed',
            tax_rate: rate,
            tax_amount: round2(taxAmount * totals.ratio),
            addons_total: item.addons_total,
            total: round2(amount),
            addons: (item.addons || []).map((addon) => ({
              name: addon.name,
              option: addon.option || null,
              price: Number(addon.price) || 0,
              quantity: Number(addon.quantity) || 1
            }))
          };
        }),
        payments
      };

      const button = modal.querySelector('#be-save');
      busy = true;
      button.disabled = true;
      button.textContent = 'Saving\u2026';
      try {
        const updated = await window.db.editBill(bill.id, payload);
        closeShell();
        if (typeof options.onSaved === 'function') options.onSaved(updated);
      } catch (error) {
        busy = false;
        button.disabled = false;
        button.textContent = 'Save changes';
        setError(error.message || 'Could not update the bill.');
      }
    });

    renderCategories();
    renderProducts();
    renderItems();
  }

  window.NariusBillEditor = {
    open: openBillEditor,
    customise: openCustomiser,
    toast: function (message, kind) {
      if (window.NariusBillEditor._toast) return window.NariusBillEditor._toast(message, kind);
      console.log('[NARIUS]', message);
    }
  };
})();
