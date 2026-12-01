// ============================================================================
// NARIUS By Abhinash - Point of sale
// Product grid + cart + orders + KOT + one atomic bill per session.
// Unbilled orders never receive a bill number and never count as revenue.
// ============================================================================

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const client = () => window.supabaseClient;

  const state = {
    catalog: { products: [], categories: [], addons: [] },
    profile: null,
    cart: [],
    customer: { id: null, name: '', phone: '' },
    payment: 'cash',
    split: { cash: 0, upi: 0, card: 0, credit: 0 },
    discount: 0,
    notes: '',
    filter: 'all',
    search: '',
    clientToken: '',
    orderClientToken: '',
    orderType: 'dine_in',
    tableNo: '',
    kitchenNotes: '',
    activeOrder: null,
    orderStatus: 'open',
    heldCount: 0,
    lastKot: null,
    forceBill: false,
    busy: false,
    kotBusy: false,
    locked: false,
    lastBill: null,
    nextBill: null,
    lineSeq: 0,
    productTimer: null,
    customerTimer: null,
    phoneTimer: null,
    lookupCustomer: null
  };

  const money = (value) => {
    const n = Number(value) || 0;
    return (n < 0 ? '-₹' : '₹') + Math.abs(n).toFixed(2);
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, kind) {
    let el = $('narius-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'narius-toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.className = 'toast'; }, 3400);
  }

  function error(message) {
    const el = $('pos-error');
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  function newToken() {
    return window.db.uuid();
  }

  function digits(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function normalisePhone(value) {
    let d = digits(value);
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return d;
  }

  const kotMode = () => (state.profile && state.profile.kot_mode) || 'before_bill';

  // ------------------------------------------------------------------ totals

  function lineTotal(line) {
    return (Number(line.unit_price) + Number(line.addons_total || 0)) * Number(line.qty);
  }

  function computeTotals() {
    let subtotal = 0;
    let tax = 0;
    state.cart.forEach((line) => {
      const amount = lineTotal(line);
      subtotal += amount;
      tax += amount * ((Number(line.tax_rate) || 0) / 100);
    });
    const gross = subtotal + tax;
    const discount = Math.min(Math.max(Number(state.discount) || 0, 0), gross);
    return { subtotal, tax, discount, total: Math.max(0, gross - discount) };
  }

  function lineSignature(line) {
    const addons = (line.addons || [])
      .map((a) => (a.option_id || a.option || a.name || '') + ':' + (Number(a.price) || 0))
      .sort().join(',');
    return [line.product_id || '', line.variant_name || '', addons, line.note || ''].join('|');
  }

  // ------------------------------------------------------------------ render

  function categoryOrder() {
    return state.catalog.categories.slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }

  function renderCategoryFilters() {
    const wrap = $('category-filters');
    if (!wrap) return;
    const counts = {};
    state.catalog.products.forEach((p) => {
      counts[p.category_name] = (counts[p.category_name] || 0) + 1;
    });
    const names = categoryOrder().map((c) => c.name).filter((name) => counts[name]);
    const chips = ['<button type="button" class="chip' + (state.filter === 'all' ? ' active' : '') + '" data-filter="all">All <span>' + state.catalog.products.length + '</span></button>'];
    names.forEach((name) => {
      chips.push('<button type="button" class="chip' + (state.filter === name ? ' active' : '') +
        '" data-filter="' + esc(name) + '">' + esc(name) + ' <span>' + counts[name] + '</span></button>');
    });
    wrap.innerHTML = chips.join('');
  }

  function productPriceLabel(product) {
    if (product.has_variants && product.variants && product.variants.length) {
      const prices = product.variants.map((v) => Number(v.price) || 0);
      const min = Math.min.apply(null, prices);
      return 'from ' + money(min);
    }
    return money(product.selling_price);
  }

  function cardHtml(product) {
    const image = product.image_url
      ? '<img src="' + esc(product.image_url) + '" alt="" loading="lazy" onerror="this.remove()">'
      : '';
    const placeholder = product.image_url ? '' :
      '<span class="product-placeholder">' + esc((product.name || '?').slice(0, 1).toUpperCase()) + '</span>';
    return '<button type="button" class="product-card" data-product="' + esc(product.id) + '" aria-label="Add ' + esc(product.name) + '">' +
      '<span class="product-thumb">' + image + placeholder + '</span>' +
      '<span class="product-body">' +
      '<span class="product-name">' + esc(product.name) + '</span>' +
      '<span class="product-price">' + productPriceLabel(product) + '</span>' +
      '</span>' +
      '<span class="product-add" aria-hidden="true">' + window.nariusIcon('plus', 16) + '</span>' +
      '</button>';
  }

  function renderProducts() {
    const grid = $('product-grid');
    if (!grid) return;
    const term = state.search.trim().toLowerCase();
    let list = state.catalog.products;
    if (state.filter !== 'all') list = list.filter((p) => p.category_name === state.filter);
    if (term) {
      list = list.filter((p) =>
        String(p.name || '').toLowerCase().includes(term) ||
        String(p.category_name || '').toLowerCase().includes(term));
    }
    $('product-count').textContent = list.length + (list.length === 1 ? ' item' : ' items');

    if (!state.catalog.products.length) {
      grid.innerHTML = '<div class="empty-state">No active products yet. <a href="products.html">Add products</a> to start billing.</div>';
      return;
    }
    if (!list.length) {
      grid.innerHTML = '<p class="empty-state">No products match this search.</p>';
      return;
    }

    if (term || state.filter !== 'all') {
      grid.innerHTML = '<div class="product-grid-inner">' + list.map(cardHtml).join('') + '</div>';
      return;
    }

    const sections = [];
    categoryOrder().forEach((category) => {
      const products = list.filter((p) => p.category_name === category.name);
      if (!products.length) return;
      sections.push('<section class="product-section"><h3>' + esc(category.name) +
        '<span>' + products.length + '</span></h3><div class="product-grid-inner">' +
        products.map(cardHtml).join('') + '</div></section>');
    });
    const other = list.filter((p) => !categoryOrder().some((c) => c.name === p.category_name));
    if (other.length) {
      sections.push('<section class="product-section"><h3>Other<span>' + other.length +
        '</span></h3><div class="product-grid-inner">' + other.map(cardHtml).join('') + '</div></section>');
    }
    grid.innerHTML = sections.join('');
  }

  function cartLineHtml(line) {
    const addonText = (line.addons || []).length
      ? '<p class="cart-line-addons">' + line.addons.map((a) =>
          esc(a.option || a.name) + ' +' + money(a.price)).join(' · ') + '</p>'
      : '';
    const variant = line.variant_name
      ? '<span class="cart-line-variant">' + esc(line.variant_name) + '</span>'
      : '';
    const note = line.note
      ? '<p class="cart-line-note">Note: ' + esc(line.note) + '</p>'
      : '';
    const sent = Number(line.sent_qty) || 0;
    const badge = sent >= Number(line.qty)
      ? '<span class="line-status sent">Sent</span>'
      : (sent > 0 ? '<span class="line-status new">New</span>' : '<span class="line-status new">Not sent</span>');
    return '<div class="cart-line" data-line="' + esc(line.line_id) + '">' +
      '<div class="cart-line-head">' +
      '<div class="cart-line-title"><p class="cart-line-name">' + esc(line.name) + variant + '</p>' +
      '<p class="cart-line-unit">' + money(line.unit_price) + ' each ' + badge + '</p>' + addonText + note + '</div>' +
      '<button type="button" class="icon-btn danger" data-remove aria-label="Remove ' + esc(line.name) + '">' +
      window.nariusIcon('trash', 16) + '</button>' +
      '</div>' +
      '<div class="cart-line-foot">' +
      '<div class="qty-control">' +
      '<button type="button" data-dec aria-label="Decrease quantity">' + window.nariusIcon('minus', 14) + '</button>' +
      '<span>' + Number(line.qty) + '</span>' +
      '<button type="button" data-inc aria-label="Increase quantity">' + window.nariusIcon('plus', 14) + '</button>' +
      '</div>' +
      '<button type="button" class="link-btn" data-addons>Add-ons / note</button>' +
      '<span class="cart-line-total">' + money(lineTotal(line)) + '</span>' +
      '</div>' +
      '</div>';
  }

  function renderCart() {
    const wrap = $('cart-items');
    if (!wrap) return;
    const count = state.cart.reduce((sum, line) => sum + Number(line.qty), 0);
    $('cart-count').textContent = String(count);
    $('mobile-cart-count').textContent = String(count);

    if (!state.cart.length) {
      wrap.innerHTML = '<p class="empty-state">Tap a product to add it.</p>';
    } else {
      wrap.innerHTML = state.cart.map(cartLineHtml).join('');
    }
    renderTotals();
  }

  function renderTotals() {
    const totals = computeTotals();
    $('sum-subtotal').textContent = money(totals.subtotal);
    $('sum-tax').textContent = money(totals.tax);
    $('sum-total').textContent = money(totals.total);
    $('mobile-cart-total').textContent = money(totals.total);
    const bar = $('mobile-cart-bar');
    if (bar) bar.classList.toggle('has-items', state.cart.length > 0);
    renderSplitSummary(totals);
  }

  function renderSplitSummary(totals) {
    const el = $('split-sum');
    if (!el || state.payment !== 'split') return;
    const allocated = Object.keys(state.split).reduce((sum, key) => sum + (Number(state.split[key]) || 0), 0);
    const diff = Math.round((totals.total - allocated) * 100) / 100;
    el.className = 'split-sum' + (Math.abs(diff) > 0.5 ? ' warn' : ' ok');
    el.textContent = Math.abs(diff) <= 0.5
      ? 'Split matches the total.'
      : (diff > 0 ? money(diff) + ' still unallocated.' : money(Math.abs(diff)) + ' over the total.');
  }

  function renderOrderType() {
    document.querySelectorAll('#order-type-toggle [data-order-type]').forEach((button) => {
      button.classList.toggle('active', button.dataset.orderType === state.orderType);
    });
    const hint = $('order-hint');
    if (hint) hint.textContent = state.orderType === 'dine_in' ? 'Dine-in' : 'Takeaway';
    const tableField = $('table-field');
    if (tableField) tableField.hidden = state.orderType !== 'dine_in';
  }

  function renderActiveOrder() {
    const banner = $('active-order-banner');
    const text = $('active-order-text');
    if (!banner) return;
    if (!state.activeOrder) {
      banner.hidden = true;
      return;
    }
    const type = state.orderType === 'dine_in' ? 'Dine-in' : 'Takeaway';
    const table = state.tableNo ? ' · Table ' + state.tableNo : '';
    const status = state.orderStatus === 'held' ? 'Held' : 'Open';
    banner.hidden = false;
    if (text) {
      text.innerHTML = 'Resumed <strong>Order #' + esc(state.activeOrder.order_no) + '</strong> · ' +
        esc(status) + ' · ' + esc(type) + esc(table);
    }
  }

  function updateKotModeUi() {
    const button = $('generate-bill-btn');
    if (!button) return;
    if (kotMode() === 'kot_only' && !state.forceBill) {
      button.disabled = true;
      button.title = 'KOT-only mode: save the order and finalize it from Orders.';
      button.innerHTML = 'KOT only — use Save Order';
    } else {
      button.disabled = false;
      button.title = '';
      button.innerHTML = window.nariusIcon('billing', 18) + ' Generate Bill';
    }
  }

  // ------------------------------------------------------------------- cart

  function addProduct(product) {
    if (state.locked) return;
    if (product.has_variants && product.variants && product.variants.length) {
      openVariantModal(product);
      return;
    }
    pushLine(product, null);
  }

  function pushLine(product, variant) {
    const variantName = variant ? variant.name : null;
    const unitPrice = variant ? Number(variant.price) : Number(product.selling_price) || 0;
    const signature = product.id + '|' + (variantName || '') + '|';
    const existing = state.cart.find((line) => line.signature === signature);
    if (existing) {
      existing.qty += 1;
    } else {
      state.lineSeq += 1;
      state.cart.push({
        line_id: 'l' + state.lineSeq,
        signature,
        product_id: product.id,
        name: product.name,
        variant_name: variantName,
        unit_price: unitPrice,
        tax_rate: Number(product.gst_rate) || 0,
        qty: 1,
        addons: [],
        addons_total: 0,
        note: '',
        sent_qty: 0
      });
    }
    renderCart();
    flashAdded(product.id);
    error('');
  }

  function flashAdded(productId) {
    const card = document.querySelector('[data-product="' + CSS.escape(productId) + '"]');
    if (!card) return;
    card.classList.add('added');
    setTimeout(() => card.classList.remove('added'), 420);
  }

  function updateLine(lineId, mutate) {
    const line = state.cart.find((row) => row.line_id === lineId);
    if (!line) return;
    mutate(line);
    if (line.qty <= 0) {
      state.cart = state.cart.filter((row) => row.line_id !== lineId);
    } else if (Number(line.sent_qty) > line.qty) {
      line.sent_qty = line.qty;
    }
    if (line._resend && line.qty > 0) line.sent_qty = 0;
    delete line._resend;
    renderCart();
  }

  // ----------------------------------------------------------------- modals

  function openModal(html, options) {
    const root = $('modal-root');
    if (!root) return;
    root.innerHTML = '<div class="modal-backdrop" data-modal-close></div>' +
      '<div class="modal-card" role="dialog" aria-modal="true">' + html + '</div>';
    root.hidden = false;
    document.body.classList.add('modal-open');
    root.querySelectorAll('[data-modal-close]').forEach((el) => {
      el.addEventListener('click', closeModal);
    });
    if (options && options.after) options.after(root);
  }

  function closeModal() {
    const root = $('modal-root');
    if (!root) return;
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function openVariantModal(product) {
    const buttons = product.variants.map((variant, index) =>
      '<button type="button" class="variant-option" data-variant="' + index + '">' +
      '<span>' + esc(variant.name) + '</span><strong>' + money(variant.price) + '</strong></button>').join('');
    openModal(
      '<div class="modal-head"><div><h2>' + esc(product.name) + '</h2><p>Choose a size</p></div>' +
      '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
      '<div class="variant-list">' + buttons + '</div>',
      {
        after: (root) => {
          root.querySelectorAll('[data-variant]').forEach((button) => {
            button.addEventListener('click', () => {
              const variant = product.variants[Number(button.dataset.variant)];
              closeModal();
              pushLine(product, variant);
            });
          });
        }
      }
    );
  }

  function openAddonModal(line) {
    const groups = state.catalog.addons || [];
    const selected = new Map();
    (line.addons || []).forEach((a) => {
      selected.set(a.addon_id + '|' + (a.option_id || a.option || ''), a);
    });

    const groupHtml = groups.length ? groups.map((group) => {
      const options = (group.options || []).map((option) => {
        const key = group.id + '|' + option.id;
        const isOn = selected.has(key);
        return '<button type="button" class="addon-option' + (isOn ? ' active' : '') + '"' +
          ' data-group="' + esc(group.id) + '" data-group-name="' + esc(group.name) + '"' +
          ' data-option="' + esc(option.id) + '" data-option-name="' + esc(option.name) + '"' +
          ' data-price="' + Number(option.price) + '" data-single="' + (group.selection_type === 'single' ? '1' : '0') + '">' +
          '<span>' + esc(option.name) + '</span><strong>+' + money(option.price) + '</strong></button>';
      }).join('');
      return '<div class="addon-group"><h3>' + esc(group.name) +
        (group.selection_type === 'single' ? '<span class="addon-tag">Choose one</span>' : '') +
        '</h3><div class="addon-options">' + options + '</div></div>';
    }).join('') : '<p class="text-muted">No add-ons are configured.</p>';

    openModal(
      '<div class="modal-head"><div><h2>Add-ons &amp; note</h2><p>' + esc(line.name) +
      (line.variant_name ? ' · ' + esc(line.variant_name) : '') + '</p></div>' +
      '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
      '<div class="addon-groups">' + groupHtml + '</div>' +
      '<div class="field mt-2"><label for="line-note">Special instruction for the kitchen</label>' +
      '<input type="text" id="line-note" maxlength="120" placeholder="e.g. no chocolate sauce" value="' + esc(line.note || '') + '"></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="save-addons">Apply</button></div>',
      {
        after: (root) => {
          root.querySelectorAll('.addon-option').forEach((button) => {
            button.addEventListener('click', () => {
              const key = button.dataset.group + '|' + button.dataset.option;
              if (selected.has(key)) {
                selected.delete(key);
                button.classList.remove('active');
                return;
              }
              if (button.dataset.single === '1') {
                root.querySelectorAll('.addon-option[data-group="' + CSS.escape(button.dataset.group) + '"]').forEach((other) => {
                  selected.delete(other.dataset.group + '|' + other.dataset.option);
                  other.classList.remove('active');
                });
              }
              selected.set(key, {
                addon_id: button.dataset.group,
                name: button.dataset.groupName,
                option_id: button.dataset.option,
                option: button.dataset.optionName,
                price: Number(button.dataset.price) || 0
              });
              button.classList.add('active');
            });
          });
          const save = root.querySelector('#save-addons');
          if (save) {
            save.addEventListener('click', () => {
              const note = (root.querySelector('#line-note')?.value || '').trim();
              updateLine(line.line_id, (row) => {
                row.addons = Array.from(selected.values());
                row.addons_total = row.addons.reduce((sum, a) => sum + (Number(a.price) || 0), 0);
                row.note = note;
                row._resend = true;
              });
              closeModal();
            });
          }
        }
      }
    );
  }

  function openHeldOrders() {
    openModal(
      '<div class="modal-head"><div><h2>Held &amp; saved orders</h2>' +
      '<p>Resume an order, or remove one that was abandoned.</p></div>' +
      '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
      '<div id="held-orders-list"><p class="empty-state">Loading…</p></div>',
      {
        after: async (root) => {
          const list = root.querySelector('#held-orders-list');
          try {
            const orders = await window.db.getOrders({ openOnly: true, limit: 60 });
            state.heldCount = orders.length;
            renderHeldCount();
            if (!orders.length) {
              list.innerHTML = '<p class="empty-state">No held orders right now.</p>';
              return;
            }
            list.innerHTML = orders.map((order) => {
              const count = (order.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
              const type = order.order_type === 'takeaway' ? 'Takeaway' : 'Dine-in';
              return '<div class="held-order-card">' +
                '<div class="held-order-main"><strong>Order #' + esc(order.order_no) + '</strong>' +
                '<span class="badge">' + esc(order.status === 'held' ? 'Held' : 'Saved') + '</span>' +
                '<p>' + esc(type) + (order.table_no ? ' · Table ' + esc(order.table_no) : '') +
                (order.customer_name ? ' · ' + esc(order.customer_name) : '') + '</p>' +
                '<p class="text-muted">' + count + ' item(s) · ' + money(order.total_amount) +
                ' · ' + new Date(order.updated_at || order.created_at).toLocaleString('en-IN', {
                  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
                }) + '</p></div>' +
                '<div class="held-order-actions">' +
                '<button class="btn btn-primary btn-small" data-resume="' + esc(order.id) + '">Resume</button>' +
                '<button class="btn btn-danger btn-small" data-remove-order="' + esc(order.id) + '">Remove</button>' +
                '</div></div>';
            }).join('');

            list.querySelectorAll('[data-resume]').forEach((button) => {
              button.addEventListener('click', () => {
                closeModal();
                resumeOrder(button.dataset.resume);
              });
            });
            list.querySelectorAll('[data-remove-order]').forEach((button) => {
              button.addEventListener('click', async () => {
                if (!window.confirm('Remove this held order? Its items will be discarded.')) return;
                try {
                  await window.db.deleteOrder(button.dataset.removeOrder);
                  toast('Held order removed.', 'success');
                  refreshHeldCount();
                  openHeldOrders();
                } catch (err) {
                  toast('Could not remove order: ' + err.message, 'error');
                }
              });
            });
          } catch (err) {
            list.innerHTML = '<p class="empty-state">Could not load held orders: ' + esc(err.message) + '</p>';
          }
        }
      }
    );
  }

  // --------------------------------------------------------------- customer

  function hideSuggestions() {
    const box = $('customer-suggestions');
    if (box) {
      box.hidden = true;
      box.innerHTML = '';
    }
  }

  function showSuggestions(customers) {
    const box = $('customer-suggestions');
    if (!box) return;
    if (!customers.length) {
      hideSuggestions();
      return;
    }
    box.innerHTML = customers.map((c) =>
      '<button type="button" class="suggestion" data-customer="' + esc(c.id) + '">' +
      '<span class="suggestion-name">' + esc(c.name) + '</span>' +
      '<span class="suggestion-meta">' + esc(c.phone || 'No phone') +
      (Number(c.total_purchases) ? ' · ' + money(c.total_purchases) : '') + '</span></button>').join('');
    box.hidden = false;
    box.querySelectorAll('[data-customer]').forEach((button) => {
      button.addEventListener('click', () => {
        const customer = customers.find((c) => String(c.id) === button.dataset.customer);
        if (!customer) return;
        applyCustomer(customer);
        hideSuggestions();
      });
    });
  }

  function applyCustomer(customer) {
    state.customer = { id: customer.id, name: customer.name || '', phone: customer.phone || '' };
    if ($('customer-name')) $('customer-name').value = customer.name || '';
    if ($('customer-phone')) $('customer-phone').value = customer.phone || '';
    renderCustomerLookup(customer);
  }

  function renderCustomerLookup(customer) {
    const hint = $('customer-lookup');
    if (!hint) return;
    if (!customer) {
      hint.hidden = true;
      hint.innerHTML = '';
      return;
    }
    hint.hidden = false;
    hint.innerHTML = 'Existing customer · <strong>' + esc(customer.name || 'Unnamed') + '</strong>' +
      (Number(customer.total_purchases) ? ' · ' + money(customer.total_purchases) + ' lifetime' : '');
  }

  async function searchCustomer(term) {
    if (!term || term.length < 2) {
      hideSuggestions();
      return;
    }
    try {
      const customers = await window.db.searchCustomers(term);
      showSuggestions(customers);
    } catch (_) {
      hideSuggestions();
    }
  }

  async function lookupPhone(phone) {
    const normalised = normalisePhone(phone);
    if (normalised.length !== 10) {
      state.lookupCustomer = null;
      renderCustomerLookup(null);
      return;
    }
    const input = $('customer-phone');
    if (input && input.value !== normalised) input.value = normalised;
    try {
      const customer = await window.db.findCustomerByPhone(normalised);
      state.lookupCustomer = customer;
      if (customer) {
        state.customer.id = customer.id;
        state.customer.phone = customer.phone || normalised;
        if (!$('customer-name')?.value.trim()) {
          $('customer-name').value = customer.name || '';
          state.customer.name = customer.name || '';
        }
        renderCustomerLookup(customer);
      } else {
        renderCustomerLookup(null);
      }
    } catch (_) {
      renderCustomerLookup(null);
    }
  }

  // ---------------------------------------------------------------- payment

  function setPayment(method) {
    if (state.locked) return;
    state.payment = method;
    document.querySelectorAll('#payment-methods .payment-option').forEach((button) => {
      button.classList.toggle('active', button.dataset.method === method);
    });
    const split = $('split-payment-section');
    if (split) split.hidden = method !== 'split';
    renderTotals();
  }

  function readSplit() {
    state.split = {
      cash: Number($('split-cash')?.value) || 0,
      upi: Number($('split-upi')?.value) || 0,
      card: Number($('split-card')?.value) || 0,
      credit: Number($('split-credit')?.value) || 0
    };
    renderSplitSummary(computeTotals());
  }

  // ------------------------------------------------------------------ order

  function cartItemsForOrder() {
    return state.cart.map((line) => ({
      line_id: line.line_id,
      product_id: line.product_id,
      name: line.name,
      product_name: line.name,
      variant_name: line.variant_name || null,
      unit_price: Number(line.unit_price) || 0,
      tax_rate: Number(line.tax_rate) || 0,
      qty: Number(line.qty) || 0,
      addons: (line.addons || []).map((a) => ({
        addon_id: a.addon_id || null,
        name: a.name,
        option_id: a.option_id || null,
        option: a.option || null,
        price: Number(a.price) || 0,
        quantity: 1
      })),
      addons_total: Number(line.addons_total) || 0,
      note: line.note || ''
    }));
  }

  function orderPayload(status) {
    const totals = computeTotals();
    const phone = normalisePhone($('customer-phone')?.value);
    const name = ($('customer-name')?.value || '').trim();
    return {
      client_token: state.activeOrder ? (state.activeOrder.client_token || state.orderClientToken) : state.orderClientToken,
      status,
      order_type: state.orderType,
      table_no: state.orderType === 'dine_in' ? (($('table-no')?.value || '').trim() || null) : null,
      customer_name: name || null,
      customer_phone: phone || null,
      kitchen_notes: ($('kitchen-notes')?.value || '').trim() || null,
      notes: ($('bill-notes')?.value || '').trim() || null,
      items: cartItemsForOrder(),
      subtotal: totals.subtotal,
      discount_amount: totals.discount,
      tax_amount: totals.tax,
      total_amount: totals.total,
      payment_method: state.payment
    };
  }

  async function persistOrder(status) {
    if (!state.cart.length) throw new Error('Add at least one product first.');
    const payload = orderPayload(status || state.orderStatus || 'open');
    let order;
    if (state.activeOrder) {
      order = await window.db.updateOrder(state.activeOrder.id, { ...payload, status });
    } else {
      payload.client_token = state.orderClientToken || newToken();
      state.orderClientToken = payload.client_token;
      order = await window.db.saveOrder(payload);
    }
    state.activeOrder = order;
    state.orderStatus = order.status || status;
    renderActiveOrder();
    return order;
  }

  async function refreshHeldCount() {
    try {
      const orders = await window.db.getOrders({ openOnly: true, limit: 200 });
      state.heldCount = orders.length;
    } catch (_) {
      state.heldCount = 0;
    }
    renderHeldCount();
  }

  function renderHeldCount() {
    const el = $('held-count');
    if (el) el.textContent = String(state.heldCount || 0);
  }

  async function resumeOrder(orderId) {
    if (state.cart.length && !window.confirm('Discard the current cart and resume the held order?')) return;
    try {
      const order = await window.db.getOrder(orderId);
      if (!order) throw new Error('Order not found.');
      if (order.status === 'billed') throw new Error('This order is already billed.');
      state.activeOrder = order;
      state.orderStatus = order.status;
      state.forceBill = true;
      state.orderType = order.order_type === 'takeaway' ? 'takeaway' : 'dine_in';
      state.tableNo = order.table_no || '';
      state.kitchenNotes = order.kitchen_notes || '';
      state.customer = { id: null, name: order.customer_name || '', phone: order.customer_phone || '' };
      state.discount = Number(order.discount_amount) || 0;
      state.notes = order.notes || '';
      state.orderClientToken = order.client_token || newToken();
      state.lineSeq = 0;
      state.cart = (order.items || []).map((item) => {
        state.lineSeq += 1;
        return {
          line_id: 'l' + state.lineSeq,
          signature: 'held-' + state.lineSeq,
          product_id: item.product_id || null,
          name: item.product_name || item.name || 'Item',
          variant_name: item.variant_name || null,
          unit_price: Number(item.unit_price) || 0,
          tax_rate: Number(item.tax_rate) || 0,
          qty: Number(item.qty || item.quantity) || 1,
          addons: item.addons || [],
          addons_total: Number(item.addons_total) || 0,
          note: item.note || '',
          sent_qty: 0
        };
      });

      if ($('customer-name')) $('customer-name').value = state.customer.name;
      if ($('customer-phone')) $('customer-phone').value = state.customer.phone;
      if ($('table-no')) $('table-no').value = state.tableNo;
      if ($('kitchen-notes')) $('kitchen-notes').value = state.kitchenNotes;
      if ($('bill-notes')) $('bill-notes').value = state.notes;
      const discountInput = $('discount-input');
      if (discountInput) discountInput.value = String(state.discount || 0);
      if (order.payment_method) setPayment(order.payment_method);

      // Quantities already sent to the kitchen become the baseline for the
      // next ADDITIONAL KOT.
      try {
        const kots = await window.db.getKots({ orderId: order.id, limit: 100 });
        const sent = {};
        kots.forEach((kot) => (kot.items || []).forEach((item) => {
          const key = [item.product_id || '', item.variant_name || ''].join('|');
          sent[key] = (sent[key] || 0) + (Number(item.quantity || item.qty) || 0);
        }));
        state.cart.forEach((line) => {
          const key = [line.product_id || '', line.variant_name || ''].join('|');
          line.sent_qty = Math.min(line.qty, sent[key] || 0);
        });
      } catch (_) {}

      hideSuggestions();
      renderOrderType();
      renderActiveOrder();
      renderCart();
      updateKotModeUi();
      refreshHeldCount();
      error('');
      toast('Order #' + order.order_no + ' resumed.', 'success');
    } catch (err) {
      toast('Could not resume order: ' + err.message, 'error');
    }
  }

  // -------------------------------------------------------------------- KOT

  function unsentLines() {
    return state.cart
      .map((line) => ({ line, delta: Number(line.qty) - (Number(line.sent_qty) || 0) }))
      .filter((row) => row.delta > 0);
  }

  function kotItemFromLine(line, delta) {
    return {
      product_id: line.product_id || null,
      product_name: line.name,
      variant_name: line.variant_name || null,
      quantity: delta,
      addons: (line.addons || []).map((a) => ({
        name: a.name,
        option: a.option || null,
        price: 0,
        quantity: 1
      })),
      note: line.note || ''
    };
  }

  async function sendKotInternal(options) {
    const opts = options || {};
    if (state.kotBusy) return null;
    if (!state.cart.length) {
      if (!opts.quiet) error('Add at least one product before sending a KOT.');
      return null;
    }
    const pending = unsentLines();
    if (!pending.length) {
      if (!opts.quiet) toast('Every item has already been sent to the kitchen.', 'info');
      return null;
    }

    state.kotBusy = true;
    error('');
    try {
      const order = await persistOrder(state.orderStatus || 'open');
      const token = newToken();
      const kot = await window.db.createKot({
        client_token: token,
        order_id: order.id,
        order_type: state.orderType,
        table_no: state.orderType === 'dine_in' ? (($('table-no')?.value || '').trim() || null) : null,
        customer_name: ($('customer-name')?.value || '').trim() || null,
        notes: ($('kitchen-notes')?.value || '').trim() || null,
        items: pending.map((row) => kotItemFromLine(row.line, row.delta))
      });
      pending.forEach((row) => { row.line.sent_qty = Number(row.line.qty); });
      state.lastKot = kot;
      const printButton = $('print-kot-btn');
      if (printButton) printButton.hidden = false;
      renderCart();
      refreshHeldCount();

      if (!opts.noPrint && window.NariusPrint) {
        const printed = window.NariusPrint.printKot(kot, state.profile, { width: 80 });
        if (printed) window.db.markKotPrinted(kot.id).catch(() => {});
      }
      if (!opts.quiet) toast('KOT #' + kot.kot_no + ' sent to the kitchen.', 'success');
      return kot;
    } catch (err) {
      error('KOT was not saved: ' + (err.message || 'unknown error'));
      if (!opts.quiet) toast('KOT could not be saved.', 'error');
      return null;
    } finally {
      state.kotBusy = false;
    }
  }

  // --------------------------------------------------------------- billing

  function buildPayload(totals, order) {
    const phone = normalisePhone($('customer-phone')?.value);
    const name = ($('customer-name')?.value || '').trim();
    const payments = [];
    let status = 'paid';

    if (state.payment === 'split') {
      Object.keys(state.split).forEach((method) => {
        const amount = Number(state.split[method]) || 0;
        if (amount > 0) payments.push({ method, amount });
      });
      if (state.split.credit > 0) status = 'partial';
    } else {
      payments.push({ method: state.payment, amount: totals.total });
      if (state.payment === 'credit') status = 'credit';
    }

    const items = state.cart.map((line) => {
      const lineAmount = lineTotal(line);
      return {
        product_id: line.product_id,
        product_name: line.name,
        variant_name: line.variant_name || null,
        quantity: Number(line.qty),
        unit: 'pcs',
        unit_price: Number(line.unit_price),
        discount_amount: 0,
        discount_type: 'fixed',
        tax_rate: Number(line.tax_rate) || 0,
        tax_amount: lineAmount * ((Number(line.tax_rate) || 0) / 100),
        addons_total: Number(line.addons_total) || 0,
        total: lineAmount,
        addons: (line.addons || []).map((a) => ({
          name: a.name,
          option: a.option || null,
          price: Number(a.price) || 0,
          quantity: 1
        }))
      };
    });

    const profile = state.profile || {};
    return {
      client_token: state.clientToken,
      order_type: state.orderType,
      table_no: state.orderType === 'dine_in' ? (($('table-no')?.value || '').trim() || null) : null,
      kitchen_notes: ($('kitchen-notes')?.value || '').trim() || null,
      customer_name: name || null,
      customer_phone: phone || null,
      subtotal: totals.subtotal,
      discount_amount: totals.discount,
      discount_type: 'fixed',
      tax_amount: totals.tax,
      total_amount: totals.total,
      payment_method: state.payment,
      payment_status: status,
      payment_details: { split: state.payment === 'split' ? state.split : null },
      notes: ($('bill-notes')?.value || '').trim(),
      bill_date: new Date().toISOString(),
      items,
      payments,
      business_snapshot: {
        business_name: profile.business_name || 'NARIUS By Abhinash',
        business_address: profile.business_address || '',
        business_phone: profile.business_phone || '',
        business_email: profile.business_email || '',
        gst_number: profile.gst_number || '',
        business_logo_url: profile.business_logo_url || null,
        currency: profile.currency || 'INR',
        tax_name: profile.tax_name || 'GST',
        bill_footer: profile.bill_footer || 'Powered via NARIUS By Abhinash',
        receipt_width: Number(profile.receipt_width) || 80,
        show_qr: profile.show_qr !== false
      }
    };
  }

  function validateCart(totals) {
    if (!state.cart.length) {
      error('Add at least one product to the bill.');
      return false;
    }
    if (totals.total <= 0) {
      error('The bill total must be greater than zero.');
      return false;
    }
    const phone = normalisePhone($('customer-phone')?.value);
    const allowWalkin = !state.profile || state.profile.allow_walkin !== false;
    if (phone && phone.length !== 10) {
      error('Enter a valid 10-digit phone number, or leave it blank.');
      return false;
    }
    if (!phone && !allowWalkin) {
      error('Customer phone is required for this business.');
      return false;
    }
    return true;
  }

  async function generateBill() {
    if (state.busy || state.locked) return;
    error('');
    if (kotMode() === 'kot_only' && !state.forceBill) {
      error('KOT-only mode is enabled. Use Save Order and finalize it from the Orders page.');
      return;
    }

    const totals = computeTotals();
    if (!validateCart(totals)) return;

    if (state.payment === 'split') {
      readSplit();
      const allocated = Object.keys(state.split).reduce((sum, key) => sum + (Number(state.split[key]) || 0), 0);
      if (Math.abs(allocated - totals.total) > 0.5) {
        error('Split payments must add up to ' + money(totals.total) + '.');
        return;
      }
    }

    state.busy = true;
    const button = $('generate-bill-btn');
    if (button) {
      button.disabled = true;
      button.dataset.label = button.innerHTML;
      button.textContent = 'Saving bill…';
    }

    try {
      // Kitchen-first: any unsent item becomes a KOT before the invoice exists.
      if (unsentLines().length) {
        const kot = await sendKotInternal({ quiet: true });
        if (!kot) {
          // Keep the cart and stop: never issue a bill without the kitchen ticket
          // in a KOT-first workflow.
          if (kotMode() === 'before_bill') throw new Error('The KOT could not be created. Bill not generated.');
        }
      }

      const order = await persistOrder('open');
      const payload = buildPayload(totals, order);
      payload.customer_name = ($('customer-name')?.value || '').trim() || null;
      const bill = await window.db.createBillAtomic(payload);
      let full = bill;
      let attachError = null;
      try {
        full = await window.db.attachBillOrder(
          bill.id,
          order ? order.id : null,
          state.orderType,
          state.orderType === 'dine_in' ? (($('table-no')?.value || '').trim() || null) : null,
          ($('kitchen-notes')?.value || '').trim() || null
        ) || bill;
      } catch (err) {
        // The bill already exists, so never claim it failed. The order link and
        // table number can still be corrected from Sales History.
        attachError = err;
        try {
          full = await window.db.getBillFull(bill.id);
        } catch (_) {}
      }
      state.lastBill = full;
      state.orderStatus = 'billed';
      state.locked = true;
      showSuccess(full);
      if (attachError) {
        toast('Bill saved, but linking it to the order failed: ' + attachError.message, 'error');
      } else {
        toast('Bill No. ' + full.bill_no + ' saved.', 'success');
      }
      refreshNextBill();
      refreshHeldCount();
    } catch (err) {
      error('Bill was not saved: ' + (err.message || 'unknown error') + '. Your cart is safe — try again.');
      toast('Bill could not be saved. Cart kept.', 'error');
    } finally {
      state.busy = false;
      if (button && !state.locked) {
        error($('pos-error')?.textContent || '');
        button.disabled = kotMode() === 'kot_only' && !state.forceBill;
        button.innerHTML = button.dataset.label || (window.nariusIcon('billing', 18) + ' Generate Bill');
      }
    }
  }

  async function saveOrderFlow(status) {
    if (state.busy || state.locked) return;
    error('');
    const totals = computeTotals();
    if (!validateCart(totals)) return;
    state.busy = true;
    const button = status === 'held' ? $('hold-order-btn') : $('save-order-btn');
    if (button) button.disabled = true;
    try {
      // Sending the kitchen ticket first is useful for both held and saved
      // orders: the kitchen starts while payment is still open.
      if (status === 'open' && unsentLines().length) {
        await sendKotInternal({ quiet: true });
      }
      const order = await persistOrder(status);
      toast((status === 'held' ? 'Order #' + order.order_no + ' held.' : 'Order #' + order.order_no + ' saved without a bill.'),
        'success');
      resetSession(true);
      refreshHeldCount();
    } catch (err) {
      error('Order was not saved: ' + (err.message || 'unknown error'));
      toast('Order could not be saved.', 'error');
    } finally {
      state.busy = false;
      if (button) button.disabled = false;
    }
  }

  function showSuccess(bill) {
    const cart = $('pos-cart');
    if (cart) cart.classList.add('locked');
    const panel = $('bill-success');
    if (panel) panel.hidden = false;
    const number = $('success-bill-no');
    if (number) number.textContent = String(bill.bill_no);
    const label = $('next-bill-label');
    if (label) label.textContent = String(bill.bill_no);
    const bar = $('mobile-cart-bar');
    if (bar) bar.classList.remove('has-items');
    const kotButton = $('print-kot-btn');
    if (kotButton) kotButton.hidden = !state.lastKot;
    closeMobileCart();
  }

  function resetSession(force) {
    if (!force && !state.locked && (state.cart.length || state.activeOrder) &&
      !window.confirm('Start a new bill and discard the current cart/order?')) {
      return;
    }
    state.cart = [];
    state.customer = { id: null, name: '', phone: '' };
    state.lookupCustomer = null;
    state.payment = 'cash';
    state.split = { cash: 0, upi: 0, card: 0, credit: 0 };
    state.discount = 0;
    state.notes = '';
    state.clientToken = newToken();
    state.orderClientToken = newToken();
    state.orderType = 'dine_in';
    state.tableNo = '';
    state.kitchenNotes = '';
    state.activeOrder = null;
    state.orderStatus = 'open';
    state.forceBill = false;
    state.lastKot = null;
    state.busy = false;
    state.kotBusy = false;
    state.locked = false;
    state.lastBill = null;

    ['customer-name', 'customer-phone', 'bill-notes', 'table-no', 'kitchen-notes'].forEach((id) => {
      const el = $(id);
      if (el) el.value = '';
    });
    ['split-cash', 'split-upi', 'split-card', 'split-credit'].forEach((id) => {
      const el = $(id);
      if (el) el.value = '';
    });
    const discount = $('discount-input');
    if (discount) discount.value = '0';

    const panel = $('bill-success');
    if (panel) panel.hidden = true;
    const cart = $('pos-cart');
    if (cart) cart.classList.remove('locked');
    const button = $('generate-bill-btn');
    if (button) {
      button.disabled = false;
      button.innerHTML = window.nariusIcon('billing', 18) + ' Generate Bill';
    }
    const kotButton = $('print-kot-btn');
    if (kotButton) kotButton.hidden = true;
    hideSuggestions();
    renderCustomerLookup(null);
    error('');
    setPayment('cash');
    renderOrderType();
    renderActiveOrder();
    renderCart();
    updateKotModeUi();
    refreshNextBill();
    $('product-search')?.focus();
  }

  async function refreshNextBill() {
    try {
      const { data } = await client().from('bill_sequences').select('last_number').maybeSingle();
      state.nextBill = (Number(data && data.last_number) || 0) + 1;
      const label = $('next-bill-label');
      if (label) label.textContent = String(state.nextBill);
    } catch (_) {}
  }

  // ------------------------------------------------------------ mobile cart

  function openMobileCart() {
    const cart = $('pos-cart');
    if (!cart) return;
    cart.classList.add('mobile-open');
    let overlay = document.querySelector('.cart-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'cart-overlay';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', closeMobileCart);
    }
    overlay.classList.add('active');
  }

  function closeMobileCart() {
    $('pos-cart')?.classList.remove('mobile-open');
    document.querySelector('.cart-overlay')?.classList.remove('active');
  }

  // ------------------------------------------------------------ bill actions

  function billUrl(bill) {
    return new URL('bill.html?token=' + encodeURIComponent(bill.public_token), location.href).href;
  }

  async function printBill() {
    if (!state.lastBill) return;
    window.open('bill.html?token=' + encodeURIComponent(state.lastBill.public_token) + '&print=1', '_blank');
  }

  async function downloadPdf() {
    if (!state.lastBill) return;
    try {
      await window.generatePDFInvoice(state.lastBill, {
        width: Number(state.profile && state.profile.receipt_width) || 80,
        profile: state.profile
      });
      toast('PDF downloaded.', 'success');
    } catch (err) {
      toast('Could not create PDF: ' + err.message, 'error');
    }
  }

  async function copyLink() {
    if (!state.lastBill) return;
    const url = billUrl(state.lastBill);
    try {
      await navigator.clipboard.writeText(url);
      toast('Bill link copied.', 'success');
    } catch (_) {
      window.prompt('Copy this bill link:', url);
    }
  }

  function shareWhatsApp() {
    if (!state.lastBill) return;
    if (typeof window.shareBillWhatsApp !== 'function') {
      toast('Sharing helper did not load.', 'error');
      return;
    }
    window.shareBillWhatsApp(state.lastBill.customer_phone, state.lastBill);
  }

  function printLastKot() {
    if (!state.lastKot) return;
    const printed = window.NariusPrint.printKot(state.lastKot, state.profile, { width: 80, reprint: true });
    if (printed) window.db.markKotPrinted(state.lastKot.id).catch(() => {});
  }

  // ------------------------------------------------------------------ events

  function bindEvents() {
    $('product-search')?.addEventListener('input', (event) => {
      state.search = event.target.value || '';
      clearTimeout(state.productTimer);
      state.productTimer = setTimeout(renderProducts, 90);
    });

    $('category-filters')?.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-filter]');
      if (!chip) return;
      state.filter = chip.dataset.filter;
      renderCategoryFilters();
      renderProducts();
    });

    $('product-grid')?.addEventListener('click', (event) => {
      const card = event.target.closest('[data-product]');
      if (!card) return;
      const product = state.catalog.products.find((p) => String(p.id) === card.dataset.product);
      if (product) addProduct(product);
    });

    $('order-type-toggle')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-order-type]');
      if (!button || state.locked) return;
      state.orderType = button.dataset.orderType === 'takeaway' ? 'takeaway' : 'dine_in';
      if (state.orderType === 'takeaway' && $('table-no')) $('table-no').value = '';
      renderOrderType();
    });

    $('cart-items')?.addEventListener('click', (event) => {
      const row = event.target.closest('[data-line]');
      if (!row) return;
      const lineId = row.dataset.line;
      if (event.target.closest('[data-inc]')) updateLine(lineId, (line) => { line.qty += 1; });
      else if (event.target.closest('[data-dec]')) updateLine(lineId, (line) => { line.qty -= 1; });
      else if (event.target.closest('[data-remove]')) updateLine(lineId, (line) => { line.qty = 0; });
      else if (event.target.closest('[data-addons]')) {
        const line = state.cart.find((l) => l.line_id === lineId);
        if (line) openAddonModal(line);
      }
    });

    $('clear-cart-btn')?.addEventListener('click', () => {
      if (state.locked) return;
      if (!state.cart.length) return;
      if (!window.confirm('Remove all items from this bill?')) return;
      state.cart = [];
      renderCart();
    });

    $('discount-input')?.addEventListener('input', (event) => {
      state.discount = Number(event.target.value) || 0;
      renderTotals();
    });

    $('payment-methods')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-method]');
      if (button) setPayment(button.dataset.method);
    });

    ['split-cash', 'split-upi', 'split-card', 'split-credit'].forEach((id) => {
      $(id)?.addEventListener('input', readSplit);
    });

    $('customer-name')?.addEventListener('input', (event) => {
      state.customer.name = event.target.value;
      state.customer.id = null;
      const term = event.target.value.trim();
      clearTimeout(state.customerTimer);
      state.customerTimer = setTimeout(() => searchCustomer(term), 180);
    });

    $('customer-name')?.addEventListener('blur', () => {
      setTimeout(hideSuggestions, 180);
    });

    $('customer-phone')?.addEventListener('input', (event) => {
      state.customer.phone = event.target.value;
      clearTimeout(state.phoneTimer);
      state.phoneTimer = setTimeout(() => lookupPhone(event.target.value), 350);
    });

    $('customer-phone')?.addEventListener('blur', (event) => lookupPhone(event.target.value));

    $('generate-bill-btn')?.addEventListener('click', generateBill);
    $('send-kot-btn')?.addEventListener('click', () => sendKotInternal({}));
    $('hold-order-btn')?.addEventListener('click', () => saveOrderFlow('held'));
    $('save-order-btn')?.addEventListener('click', () => saveOrderFlow('open'));
    $('held-orders-btn')?.addEventListener('click', openHeldOrders);
    $('active-order-close')?.addEventListener('click', () => resetSession(false));

    $('new-bill-btn')?.addEventListener('click', () => resetSession(false));
    $('new-bill-top')?.addEventListener('click', () => resetSession(false));
    $('print-bill-btn')?.addEventListener('click', printBill);
    $('pdf-bill-btn')?.addEventListener('click', downloadPdf);
    $('copy-link-btn')?.addEventListener('click', copyLink);
    $('whatsapp-bill-btn')?.addEventListener('click', shareWhatsApp);
    $('print-kot-btn')?.addEventListener('click', printLastKot);

    $('mobile-cart-bar')?.addEventListener('click', () => {
      if ($('pos-cart')?.classList.contains('mobile-open')) closeMobileCart();
      else openMobileCart();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeModal();
        closeMobileCart();
        hideSuggestions();
      }
      if (event.target.matches('input, textarea, select')) return;
      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        $('product-search')?.focus();
      }
      if (event.key === 'c' || event.key === 'C') {
        event.preventDefault();
        $('customer-phone')?.focus();
      }
    });

    $('product-search')?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const first = $('product-grid')?.querySelector('[data-product]');
      if (first) first.click();
    });

    window.addEventListener('beforeunload', (event) => {
      if (!state.locked && (state.cart.length || state.activeOrder)) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  // -------------------------------------------------------------------- init

  document.addEventListener('DOMContentLoaded', async () => {
    const user = window.initProtectedPage ? await window.initProtectedPage() : null;
    if (!user) return;

    state.clientToken = newToken();
    state.orderClientToken = newToken();
    window.db.updateOfflineStatus();
    bindEvents();
    setPayment('cash');
    renderOrderType();

    try {
      const [catalog, profile] = await Promise.all([
        window.db.getCatalog(),
        window.db.getBusinessProfile().catch(() => null)
      ]);
      state.catalog = catalog;
      state.profile = profile;
      const hint = $('customer-hint');
      if (hint) {
        hint.textContent = !profile || profile.allow_walkin !== false
          ? 'Walk-in allowed'
          : 'Phone required';
      }
      renderCategoryFilters();
      renderProducts();
      renderCart();
      updateKotModeUi();
      refreshNextBill();
      refreshHeldCount();

      const params = new URLSearchParams(location.search);
      const resumeId = params.get('order');
      if (resumeId) await resumeOrder(resumeId);
    } catch (err) {
      $('product-grid').innerHTML = '<p class="empty-state">Could not load products: ' + esc(err.message) + '</p>';
      toast('Could not load products: ' + err.message, 'error');
    }
  });
})();
