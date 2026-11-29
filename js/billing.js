// ============================================================================
// NARIUS By Abhinash - Billing / POS
// ============================================================================

(function () {
  'use strict';

  const state = {
    items: [],
    customer: null,
    products: [],
    customers: [],
    selectedProduct: null,
    paymentMethod: 'cash',
    split: { cash: 0, upi: 0, card: 0, credit: 0 },
    totals: { subtotal: 0, discount: 0, tax: 0, total: 0 },
    lastBill: null
  };

  const $ = (id) => document.getElementById(id);
  const money = (value) => {
    const n = Number(value) || 0;
    return (n < 0 ? '-₹' : '₹') + Math.abs(n).toFixed(2);
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, kind) {
    let el = document.getElementById('narius-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'narius-toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.className = 'toast'; }, 3200);
  }

  // ------------------------------------------------------------------ setup

  document.addEventListener('DOMContentLoaded', async () => {
    const user = window.initProtectedPage ? await window.initProtectedPage() : null;
    if (!user) return;

    try {
      await loadData();
    } catch (error) {
      toast('Could not load products/customers: ' + error.message, 'error');
      return;
    }

    bindEvents();
    renderItems();
    updateTotals();
    window.db.updateOfflineStatus();
  });

  async function loadData() {
    const results = await Promise.all([window.db.getProducts(), window.db.getCustomers()]);
    state.products = results[0];
    state.customers = results[1];
  }

  function bindEvents() {
    const productSearch = $('product-search');
    const customerSearch = $('customer-search');

    if (productSearch) {
      productSearch.addEventListener('input', (e) => showProductSuggestions(e.target.value));
      productSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const first = document.querySelector('#product-suggestions .suggestion-item');
          if (first) first.click();
        }
      });
    }

    if (customerSearch) {
      customerSearch.addEventListener('input', (e) => showCustomerSuggestions(e.target.value));
    }

    $('add-item-btn')?.addEventListener('click', addItem);
    $('item-qty')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
    $('item-discount')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });

    document.querySelectorAll('input[name="payment-method"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        state.paymentMethod = e.target.value;
        const split = $('split-payment-section');
        if (split) split.hidden = e.target.value !== 'split';
      });
    });

    ['split-cash', 'split-upi', 'split-card', 'split-credit'].forEach((id) => {
      $(id)?.addEventListener('input', (e) => {
        state.split[e.target.id.replace('split-', '')] = Number(e.target.value) || 0;
      });
    });

    $('generate-bill-btn')?.addEventListener('click', generateBill);
    $('print-bill-btn')?.addEventListener('click', printLastBill);
    $('whatsapp-bill-btn')?.addEventListener('click', shareLastBill);
    $('new-bill-btn')?.addEventListener('click', resetBill);
    $('add-customer-btn')?.addEventListener('click', addCustomer);

    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); $('product-search')?.focus(); }
      if (e.key === 'c' || e.key === 'C') { e.preventDefault(); $('customer-search')?.focus(); }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#product-suggestions') && e.target.id !== 'product-search') {
        const box = $('product-suggestions');
        if (box) box.style.display = 'none';
      }
      if (!e.target.closest('#customer-suggestions') && e.target.id !== 'customer-search') {
        const box = $('customer-suggestions');
        if (box) box.style.display = 'none';
      }
    });
  }

  // -------------------------------------------------------------- searching

  function showProductSuggestions(query) {
    const box = $('product-suggestions');
    if (!box) return;
    const term = String(query || '').trim().toLowerCase();

    if (!term) {
      box.style.display = 'none';
      return;
    }

    const matches = state.products.filter((p) => {
      return (p.name || '').toLowerCase().includes(term) ||
        (p.barcode && String(p.barcode).toLowerCase().includes(term)) ||
        (p.sku && String(p.sku).toLowerCase().includes(term));
    }).slice(0, 8);

    if (!matches.length) {
      box.style.display = 'none';
      return;
    }

    box.innerHTML = matches.map((p) => {
      const stock = Number(p.stock_quantity) || 0;
      return '<div class="suggestion-item" data-id="' + escapeHtml(p.id) + '">' +
        '<strong>' + escapeHtml(p.name) + '</strong> · ' + money(p.selling_price) +
        ' <span class="text-muted">(' + stock + ' in stock)</span></div>';
    }).join('');

    box.style.display = 'block';
    box.querySelectorAll('.suggestion-item').forEach((item) => {
      item.addEventListener('click', () => selectProduct(item.dataset.id));
    });
  }

  function selectProduct(id) {
    const product = state.products.find((p) => String(p.id) === String(id));
    if (!product) return;
    state.selectedProduct = product;
    const input = $('product-search');
    if (input) input.value = product.name;
    const box = $('product-suggestions');
    if (box) box.style.display = 'none';
    $('item-qty')?.focus();
  }

  function showCustomerSuggestions(query) {
    const box = $('customer-suggestions');
    if (!box) return;
    const term = String(query || '').trim().toLowerCase();

    if (!term) {
      box.style.display = 'none';
      return;
    }

    const matches = state.customers.filter((c) => {
      return (c.name || '').toLowerCase().includes(term) ||
        (c.phone && String(c.phone).includes(term));
    }).slice(0, 8);

    if (!matches.length) {
      box.style.display = 'none';
      return;
    }

    box.innerHTML = matches.map((c) =>
      '<div class="suggestion-item" data-id="' + escapeHtml(c.id) + '">' +
      '<strong>' + escapeHtml(c.name) + '</strong>' +
      (c.phone ? ' · ' + escapeHtml(c.phone) : '') + '</div>'
    ).join('');

    box.style.display = 'block';
    box.querySelectorAll('.suggestion-item').forEach((item) => {
      item.addEventListener('click', () => selectCustomer(item.dataset.id));
    });
  }

  function selectCustomer(id) {
    const customer = state.customers.find((c) => String(c.id) === String(id));
    if (!customer) return;
    state.customer = customer;
    if ($('customer-name')) $('customer-name').value = customer.name || '';
    if ($('customer-phone')) $('customer-phone').value = customer.phone || '';
    if ($('customer-search')) $('customer-search').value = customer.name || '';
    const box = $('customer-suggestions');
    if (box) box.style.display = 'none';
  }

  // ------------------------------------------------------------------ items

  function cartQuantityFor(productId) {
    return state.items
      .filter((item) => String(item.product_id) === String(productId))
      .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  }

  function addItem() {
    const product = state.selectedProduct;
    if (!product) {
      toast('Select a product first.', 'error');
      return;
    }

    const qty = Number($('item-qty')?.value) || 1;
    const discount = Number($('item-discount')?.value) || 0;

    if (qty <= 0) {
      toast('Quantity must be greater than 0.', 'error');
      return;
    }
    if (discount < 0) {
      toast('Discount cannot be negative.', 'error');
      return;
    }

    const unitPrice = Number(product.selling_price) || 0;
    const lineBeforeDiscount = unitPrice * qty;
    if (discount > lineBeforeDiscount) {
      toast('Discount cannot be more than the line total.', 'error');
      return;
    }

    const available = Number(product.stock_quantity) || 0;
    if (cartQuantityFor(product.id) + qty > available) {
      toast('Only ' + available + ' in stock for ' + product.name + '.', 'error');
      return;
    }

    const gstRate = Number(product.gst_rate) || 0;
    const taxable = lineBeforeDiscount - discount;
    const taxAmount = taxable * gstRate / 100;

    state.items.push({
      product_id: product.id,
      product_name: product.name,
      hsn_code: product.hsn_code || '',
      quantity: qty,
      unit: product.unit || 'pcs',
      unit_price: unitPrice,
      discount_amount: discount,
      discount_type: 'fixed',
      tax_rate: gstRate,
      tax_amount: taxAmount,
      total: taxable + taxAmount
    });

    renderItems();
    updateTotals();

    if ($('product-search')) $('product-search').value = '';
    if ($('item-qty')) $('item-qty').value = '1';
    if ($('item-discount')) $('item-discount').value = '';
    state.selectedProduct = null;
    $('product-search')?.focus();
  }

  function renderItems() {
    const tbody = $('bill-items-tbody');
    const empty = $('empty-items');
    if (!tbody) return;

    if (!state.items.length) {
      tbody.innerHTML = '';
      if (empty) empty.style.display = 'block';
      return;
    }

    if (empty) empty.style.display = 'none';

    tbody.innerHTML = state.items.map((item, index) =>
      '<tr>' +
      '<td>' + escapeHtml(item.product_name) +
      (item.hsn_code ? '<br><small class="text-muted">HSN ' + escapeHtml(item.hsn_code) + '</small>' : '') + '</td>' +
      '<td>' + item.quantity + '</td>' +
      '<td>' + money(item.unit_price) + '</td>' +
      '<td>' + money(item.discount_amount) + '</td>' +
      '<td>' + money(item.tax_amount) + '</td>' +
      '<td>' + money(item.total) + '</td>' +
      '<td><button type="button" class="btn btn-danger btn-small" data-remove="' + index + '" aria-label="Remove ' + escapeHtml(item.product_name) + '">✕</button></td>' +
      '</tr>'
    ).join('');

    tbody.querySelectorAll('[data-remove]').forEach((button) => {
      button.addEventListener('click', () => {
        state.items.splice(Number(button.dataset.remove), 1);
        renderItems();
        updateTotals();
      });
    });
  }

  function computeTotals() {
    const subtotal = state.items.reduce((sum, item) => sum + (item.unit_price * item.quantity), 0);
    const discount = state.items.reduce((sum, item) => sum + item.discount_amount, 0);
    const tax = state.items.reduce((sum, item) => sum + item.tax_amount, 0);
    const total = subtotal - discount + tax;
    return { subtotal, discount, tax, total };
  }

  function updateTotals() {
    const totals = computeTotals();
    state.totals = totals;
    if ($('amt-subtotal')) $('amt-subtotal').textContent = money(totals.subtotal);
    if ($('amt-discount')) $('amt-discount').textContent = money(totals.discount);
    if ($('amt-tax')) $('amt-tax').textContent = money(totals.tax);
    if ($('amt-total')) $('amt-total').textContent = money(totals.total);
  }

  // ---------------------------------------------------------------- payment

  function buildPayments(total) {
    if (state.paymentMethod !== 'split') {
      return [{ method: state.paymentMethod, amount: total }];
    }

    const rows = [];
    ['cash', 'upi', 'card', 'credit'].forEach((method) => {
      const amount = Number(state.split[method]) || 0;
      if (amount > 0) rows.push({ method, amount });
    });
    return rows;
  }

  function validateSplit(total) {
    const sum = ['cash', 'upi', 'card', 'credit']
      .reduce((acc, method) => acc + (Number(state.split[method]) || 0), 0);
    return Math.abs(sum - total) <= 0.01;
  }

  // ---------------------------------------------------------------- generate

  async function generateBill() {
    if (!state.items.length) {
      toast('Add at least one item.', 'error');
      return;
    }

    const total = computeTotals().total;

    if (state.paymentMethod === 'split' && !validateSplit(total)) {
      toast('Split amounts must add up to ' + money(total) + '.', 'error');
      return;
    }

    const button = $('generate-bill-btn');
    if (button) {
      button.disabled = true;
      button.textContent = 'Generating…';
    }

    try {
      let customer = state.customer;
      const typedName = ($('customer-name')?.value || '').trim();
      const typedPhone = ($('customer-phone')?.value || '').trim();

      // New customer typed manually (not selected from the list).
      if (!customer && typedName && typedName.toLowerCase() !== 'walk-in customer' && typedPhone) {
        try {
          customer = await window.db.createCustomer({ name: typedName, phone: typedPhone });
          state.customers.push(customer);
        } catch (error) {
          console.warn('Customer could not be created, continuing as walk-in.', error);
        }
      }

      const payments = buildPayments(total);
      const credit = payments.filter((p) => p.method === 'credit')
        .reduce((sum, p) => sum + p.amount, 0);

      const paymentStatus = credit >= total - 0.01 ? 'pending' : (credit > 0 ? 'partial' : 'paid');

      const billData = {
        customer_id: customer ? customer.id : null,
        customer_name: customer ? customer.name : (typedName || 'Walk-in Customer'),
        customer_phone: customer ? (customer.phone || '') : typedPhone,
        customer_address: customer ? (customer.address || '') : '',
        subtotal: computeTotals().subtotal,
        discount_amount: computeTotals().discount,
        discount_type: 'fixed',
        tax_amount: computeTotals().tax,
        total_amount: total,
        payment_status: paymentStatus,
        payment_method: state.paymentMethod,
        payment_details: { split: state.paymentMethod === 'split' ? { ...state.split } : null },
        notes: ($('bill-notes')?.value || '').trim()
      };

      const bill = await window.db.createBillTransaction(billData, state.items.slice(), payments);

      state.lastBill = {
        ...bill,
        items: state.items.slice(),
        customer_name: billData.customer_name,
        customer_phone: billData.customer_phone
      };

      if ($('print-bill-btn')) $('print-bill-btn').hidden = false;
      if ($('whatsapp-bill-btn')) $('whatsapp-bill-btn').hidden = false;
      if ($('new-bill-btn')) $('new-bill-btn').hidden = false;

      toast('Bill ' + bill.bill_number + ' saved.' + (bill._offline ? ' Will sync when online.' : ''), 'success');
    } catch (error) {
      toast('Could not generate bill: ' + error.message, 'error');
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = 'Generate Bill';
      }
    }
  }

  function resetBill() {
    state.items = [];
    state.customer = null;
    state.selectedProduct = null;
    state.split = { cash: 0, upi: 0, card: 0, credit: 0 };

    renderItems();
    updateTotals();

    ['product-search', 'item-qty', 'item-discount', 'customer-search', 'customer-name', 'customer-phone', 'bill-notes',
      'split-cash', 'split-upi', 'split-card', 'split-credit'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.value = id === 'item-qty' ? '1' : '';
    });

    const cash = document.querySelector('input[name="payment-method"][value="cash"]');
    if (cash) cash.checked = true;
    state.paymentMethod = 'cash';
    if ($('split-payment-section')) $('split-payment-section').hidden = true;

    if ($('print-bill-btn')) $('print-bill-btn').hidden = true;
    if ($('whatsapp-bill-btn')) $('whatsapp-bill-btn').hidden = true;
    if ($('new-bill-btn')) $('new-bill-btn').hidden = true;
  }

  // ------------------------------------------------------------------ print

  function printLastBill() {
    if (!state.lastBill) return;
    if (typeof window.generatePDFInvoice === 'function') {
      try {
        window.generatePDFInvoice(state.lastBill);
        return;
      } catch (error) {
        console.warn('PDF generation failed, falling back to print.', error);
      }
    }
    window.print();
  }

  function shareLastBill() {
    if (!state.lastBill) return;
    if (typeof window.shareBillWhatsApp === 'function') {
      window.shareBillWhatsApp(state.lastBill.customer_phone, state.lastBill);
    }
  }

  // --------------------------------------------------------------- customer

  async function addCustomer() {
    const name = window.prompt('Customer name:');
    if (!name || !name.trim()) return;
    const phone = window.prompt('Phone number (optional):') || '';
    const address = window.prompt('Address (optional):') || '';

    try {
      const customer = await window.db.createCustomer({
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim()
      });
      state.customers.push(customer);
      selectCustomer(customer.id);
      toast('Customer added.', 'success');
    } catch (error) {
      toast('Could not add customer: ' + error.message, 'error');
    }
  }
})();
