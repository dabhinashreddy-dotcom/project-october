// ============================================================================
// NARIUS By Abhinash - Page controllers
// Each page sets <body data-page="..."> and this file wires that page.
// ============================================================================

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const client = () => window.supabaseClient;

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

  function badge(status) {
    const value = String(status || 'pending');
    const cls = value === 'paid' ? 'badge-success'
      : value === 'partial' ? 'badge-warning'
      : value === 'credit' ? 'badge-warning'
      : value === 'offline' ? 'badge-info'
      : 'badge-danger';
    return '<span class="badge ' + cls + '">' + esc(value) + '</span>';
  }

  function table(headers, rows) {
    // Every data table scrolls horizontally on narrow screens instead of
    // squeezing the columns and clipping the row actions.
    return '<div class="table-wrapper"><table class="data-table"><thead><tr>' +
      headers.map((h) => '<th>' + esc(h) + '</th>').join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function empty(message) {
    return '<p class="empty-state">' + esc(message) + '</p>';
  }

  function formError(id, message) {
    const el = $(id);
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  async function fetchAll(tableName, orderColumn) {
    let query = client().from(tableName).select('*');
    if (orderColumn) query = query.order(orderColumn, { ascending: false });
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  // ------------------------------------------------------------------ sales

  function paymentLabel(method) {
    const map = {
      cash: 'Cash', upi: 'UPI', card: 'Card', credit: 'Credit / Udhar',
      split: 'Split', other: 'Other'
    };
    return map[method] || (method ? String(method).charAt(0).toUpperCase() + String(method).slice(1) : '-');
  }

  function orderTypeText(type) {
    if (type === 'dine_in') return 'Dine-in';
    if (type === 'takeaway') return 'Takeaway';
    return '-';
  }

  function tokenText(value) {
    if (value == null || value === '') return '';
    const n = Number(value);
    return Number.isFinite(n) ? String(Math.trunc(n)).padStart(3, '0') : String(value);
  }

  function dateTime(value) {
    const date = new Date(value || Date.now());
    return date.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function round2(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  async function salesPage() {
    const container = $('sales-table-container');
    const search = $('sales-search');
    const statusSelect = $('sales-status');
    const paymentSelect = $('sales-payment');
    const orderTypeSelect = $('sales-order-type');
    const printSelect = $('sales-print-status');
    const presetSelect = $('sales-date-preset');
    const customRange = $('sales-custom-range');
    const fromInput = $('sales-from');
    const toInput = $('sales-to');
    const countLabel = $('sales-count');
    const pageLabel = $('sales-page');
    const prev = $('sales-prev');
    const next = $('sales-next');

    let page = 1;
    const pageSize = 25;
    let total = 0;
    let rows = [];
    let searchTimer = null;
    let loading = false;

    const startOfDay = (date) => {
      const copy = new Date(date);
      copy.setHours(0, 0, 0, 0);
      return copy;
    };

    // Resolve the chosen preset to a [start, end) UTC window. "All time"
    // returns no bounds so the query stays unbounded.
    function rangeForFilters() {
      const preset = presetSelect ? presetSelect.value : 'all';
      const now = new Date();
      const today = startOfDay(now);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      let start = null;
      let end = null;

      if (preset === 'today') {
        start = today;
        end = tomorrow;
      } else if (preset === 'yesterday') {
        start = new Date(today);
        start.setDate(start.getDate() - 1);
        end = today;
      } else if (preset === 'last7') {
        start = new Date(today);
        start.setDate(start.getDate() - 6);
        end = tomorrow;
      } else if (preset === 'month') {
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        end = tomorrow;
      } else if (preset === 'last_month') {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        end = new Date(now.getFullYear(), now.getMonth(), 1);
      } else if (preset === 'custom') {
        const from = fromInput && fromInput.value ? new Date(fromInput.value + 'T00:00:00') : null;
        const to = toInput && toInput.value ? new Date(toInput.value + 'T00:00:00') : null;
        if (from && !isNaN(from)) start = startOfDay(from);
        if (to && !isNaN(to)) {
          end = startOfDay(to);
          end.setDate(end.getDate() + 1);
        }
      }

      return {
        startIso: start ? start.toISOString() : null,
        endIso: end ? end.toISOString() : null
      };
    }

    function syncCustomRange() {
      if (!customRange) return;
      customRange.hidden = !(presetSelect && presetSelect.value === 'custom');
    }
    syncCustomRange();

    const withBill = async (id, callback) => {
      try {
        const bill = await window.db.getBillFull(id);
        if (!bill) throw new Error('Bill not found.');
        await callback(bill);
      } catch (error) {
        toast('Could not load bill: ' + error.message, 'error');
      }
    };

    // ---------------------------------------------------- print status + reprint
    const PRINT_LABELS = {
      unprinted: 'Unprinted',
      saved: 'Saved · unprinted',
      requested: 'Print requested',
      printed: 'Printed'
    };

    function printBadge(status) {
      const value = status || 'unprinted';
      const cls = value === 'printed' ? 'badge-success'
        : value === 'requested' ? 'badge-warning'
        : value === 'saved' ? 'badge-info'
        : 'badge-completed';
      return '<span class="badge ' + cls + '">' + esc(PRINT_LABELS[value] || value) + '</span>';
    }

    function setPrintStatus(billId, status) {
      return window.db.setBillPrintStatus(billId, status).then((result) => {
        // Keep the local row honest without waiting for a full reload.
        const row = rows.find((item) => item.id === billId);
        if (row) row.print_status = status;
        return result;
      });
    }

    function receiptPreviewHtml(bill, width) {
      if (!window.NariusReceipt || typeof window.NariusReceipt.html !== 'function') return '';
      return window.NariusReceipt.html(bill, { width });
    }

    // Build a standalone receipt document with the bill QR already inlined, so
    // the print-preview window never shows a blank QR placeholder.
    function receiptPrintHtmlWithQr(bill, width) {
      if (!window.NariusPrint || typeof window.NariusPrint.receiptHtml !== 'function') return '';
      let html = window.NariusPrint.receiptHtml(bill, null, { width });
      if (bill.public_token && window.NariusQR) {
        try {
          const url = new URL('bill.html?token=' + encodeURIComponent(bill.public_token), location.href).href;
          const data = window.NariusQR.toDataURL(url, {
            margin: 1,
            size: 560,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#FFFFFF' }
          });
          html = html.replace(
            '<img data-bill-qr alt="QR code to view this bill">',
            '<img data-bill-qr alt="QR code to view this bill" src="' + data + '">'
          );
        } catch (_) {}
      }
      return html;
    }

    // Reprinting an existing sale opens a size picker first. It re-renders the
    // saved bill at 58mm or 80mm; it never creates a sale, payment or stock move.
    async function reprintBill(bill) {
      if (!window.NariusPrint || typeof window.NariusPrint.printReceipt !== 'function') {
        return toast('The print module did not load. Reload the page and try again.', 'error');
      }
      let width = Number(bill.business_snapshot && bill.business_snapshot.receipt_width) === 58 ? 58 : 80;
      const number = bill.bill_no != null ? bill.bill_no : bill.bill_number;
      const token = tokenText(bill.token_no);

      openModal(
        '<div class="modal-head"><div><h2>Select Receipt Size</h2><p>Bill No. ' + esc(number) +
        (token ? ' · Token ' + esc(token) : '') +
        ' · reprinting keeps the original numbers and never creates a new sale.</p></div>' +
        '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
        '<div class="reprint-sizes" role="radiogroup" aria-label="Receipt size">' +
        '<button type="button" class="reprint-size' + (width === 80 ? ' selected' : '') + '" data-size="80" role="radio" aria-checked="' + (width === 80) + '">' +
        '<strong>80mm</strong><span>Thermal Printer</span><small>Standard counter receipt</small></button>' +
        '<button type="button" class="reprint-size' + (width === 58 ? ' selected' : '') + '" data-size="58" role="radio" aria-checked="' + (width === 58) + '">' +
        '<strong>58mm</strong><span>Thermal Printer</span><small>Compact handheld receipt</small></button>' +
        '</div>' +
        '<div class="reprint-preview-wrap">' +
        '<div class="reprint-preview-label"><span>Preview</span><span id="reprint-preview-size">' + width + 'mm</span></div>' +
        '<div class="reprint-preview" id="reprint-preview"></div></div>' +
        '<p class="reprint-hint">Print opens the browser preview where you can choose the 58mm or 80mm printer. The bill data, Bill No. and Token stay exactly as saved.</p>' +
        '<p class="form-error" id="reprint-error" hidden></p>' +
        '<div class="modal-foot reprint-foot">' +
        '<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>' +
        '<button type="button" class="btn btn-outline" id="reprint-pdf">Download PDF</button>' +
        '<button type="button" class="btn btn-outline" id="reprint-open">Print Preview</button>' +
        '<button type="button" class="btn btn-primary" id="reprint-print">Print</button>' +
        '</div>',
        {
          after: () => {
            const preview = $('reprint-preview');
            const sizeLabel = $('reprint-preview-size');
            const setPreview = () => {
              if (!preview) return;
              preview.innerHTML = receiptPreviewHtml(bill, width) || '<p class="empty-state">Could not build the preview.</p>';
              if (window.NariusReceipt && window.NariusReceipt.paintQr) {
                try { window.NariusReceipt.paintQr(preview, bill.public_token); } catch (_) {}
              }
              preview.dataset.width = String(width);
              if (sizeLabel) sizeLabel.textContent = width + 'mm';
              // Scroll anchoring can jump the preview to the QR when the logo
              // or QR image finishes loading. Keep the receipt top visible.
              preview.scrollTop = 0;
            };
            document.querySelectorAll('.reprint-size').forEach((button) => {
              button.addEventListener('click', () => {
                width = Number(button.dataset.size) === 58 ? 58 : 80;
                document.querySelectorAll('.reprint-size').forEach((el) => {
                  const on = el === button;
                  el.classList.toggle('selected', on);
                  el.setAttribute('aria-checked', on ? 'true' : 'false');
                });
                setPreview();
              });
            });
            setPreview();
            const card = document.querySelector('.modal-card');
            if (card) card.scrollTop = 0;

            $('reprint-open')?.addEventListener('click', () => {
              const html = receiptPrintHtmlWithQr(bill, width);
              if (!html) return toast('Could not build the preview.', 'error');
              let win = null;
              try {
                const blob = new Blob([html], { type: 'text/html' });
                const url = URL.createObjectURL(blob);
                win = window.open(url, '_blank');
                setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
              } catch (_) {
                win = null;
              }
              if (!win) toast('Allow pop-ups to open the full print preview, or use Print.', 'info');
            });

            $('reprint-pdf')?.addEventListener('click', async (event) => {
              if (typeof window.generatePDFInvoice !== 'function') {
                return toast('PDF library did not load. Check your connection and reload.', 'error');
              }
              const button = event.currentTarget;
              button.disabled = true;
              button.textContent = 'Preparing…';
              try {
                await window.generatePDFInvoice(bill, { width });
              } catch (error) {
                toast('Could not create PDF: ' + error.message, 'error');
              } finally {
                button.disabled = false;
                button.textContent = 'Download PDF';
              }
            });

            $('reprint-print')?.addEventListener('click', async () => {
              const button = $('reprint-print');
              if (button) { button.disabled = true; button.textContent = 'Opening…'; }
              try {
                await setPrintStatus(bill.id, 'requested');
              } catch (_) {}
              const started = window.NariusPrint.printReceipt(bill, null, {
                width,
                onPrinted: async () => {
                  try {
                    await setPrintStatus(bill.id, 'printed');
                  } catch (_) {}
                  await load();
                }
              });
              if (!started) {
                if (button) { button.disabled = false; button.textContent = 'Print'; }
                return toast('Another print is already open. Try again in a moment.', 'info');
              }
              closeModal();
              await load();
            });
          }
        }
      );
    }

    // ---------------------------------------------------------- audit log
    async function openHistory(bill) {
      openModal(
        '<div class="modal-head"><div><h2>Bill history</h2><p>Bill No. ' +
        esc(bill.bill_no != null ? bill.bill_no : bill.bill_number) + ' · version ' + (bill.version || 1) + '</p></div>' +
        '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
        '<div id="audit-list"><p class="empty-state">Loading…</p></div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>Close</button></div>',
        {
          after: async () => {
            const list = $('audit-list');
            try {
              const audits = await window.db.getBillAudits(bill.id);
              if (!audits.length) {
                list.innerHTML = '<p class="empty-state">This bill has not been edited or cancelled.</p>';
                return;
              }
              list.innerHTML = audits.map((audit) => {
                const action = audit.action === 'void' ? 'Cancelled' : 'Edited';
                const before = Number(audit.old_data && audit.old_data.total_amount) || 0;
                const after = Number(audit.new_data && audit.new_data.total_amount) || 0;
                const performer = audit.user_id && window.getCurrentUser && window.getCurrentUser() &&
                  audit.user_id === window.getCurrentUser().id
                  ? (window.getCurrentUsername ? window.getCurrentUsername() : 'You')
                  : 'Owner';

                // Summarise the item-level change so the audit trail is readable
                // without opening the raw JSON.
                const itemKey = (item) => String(item.product_name || item.name || 'Item') +
                  '|' + String(item.variant_name || '');
                const beforeMap = {};
                const afterMap = {};
                ((audit.old_data && audit.old_data.items) || []).forEach((item) => {
                  const key = itemKey(item);
                  beforeMap[key] = beforeMap[key] || { name: String(item.product_name || item.name || 'Item'), qty: 0 };
                  beforeMap[key].qty += Number(item.quantity) || 0;
                });
                ((audit.new_data && audit.new_data.items) || []).forEach((item) => {
                  const key = itemKey(item);
                  afterMap[key] = afterMap[key] || { name: String(item.product_name || item.name || 'Item'), qty: 0 };
                  afterMap[key].qty += Number(item.quantity) || 0;
                });
                const changes = [];
                Object.keys(beforeMap).forEach((key) => {
                  const b = beforeMap[key];
                  const a = afterMap[key];
                  if (!a) changes.push('Removed ' + b.name + ' ×' + b.qty);
                  else if (a.qty !== b.qty) changes.push(b.name + ' ×' + b.qty + ' → ×' + a.qty);
                });
                Object.keys(afterMap).forEach((key) => {
                  if (!beforeMap[key]) changes.push('Added ' + afterMap[key].name + ' ×' + afterMap[key].qty);
                });

                return '<div class="audit-row">' +
                  '<div class="audit-head"><strong class="badge ' + (audit.action === 'void' ? 'badge-danger' : 'badge-warning') + '">' +
                  esc(action) + '</strong><span class="text-muted">' + dateTime(audit.created_at) + '</span></div>' +
                  '<p>' + (audit.reason ? 'Reason: ' + esc(audit.reason) : 'No reason recorded') + '</p>' +
                  (changes.length
                    ? '<p class="text-muted">' + changes.slice(0, 6).map(esc).join(' · ') +
                      (changes.length > 6 ? ' · +' + (changes.length - 6) + ' more' : '') + '</p>'
                    : '') +
                  '<p class="text-muted">Total ' + money(before) + ' → ' + money(after) + ' · by ' + esc(performer) + '</p>' +
                  '</div>';
              }).join('');
            } catch (error) {
              list.innerHTML = '<p class="empty-state">Could not load history: ' + esc(error.message) + '</p>';
            }
          }
        }
      );
    }

    // -------------------------------------------------------------- editing
    async function openEdit(bill) {
      if (bill.voided_at) return toast('A cancelled bill cannot be edited.', 'error');
      let full;
      try {
        full = await window.db.getBillFull(bill.id);
      } catch (error) {
        return toast('Could not load bill: ' + error.message, 'error');
      }

      let catalog = null;
      try {
        catalog = await window.db.getCatalog();
      } catch (_) {
        catalog = null;
      }
      const products = (catalog && catalog.products) || [];

      let keySeq = 0;
      const items = (full.items || []).map((item) => ({
        key: keySeq++,
        product_id: item.product_id || null,
        product_name: item.product_name || item.name || 'Item',
        variant_name: item.variant_name || null,
        hsn_code: item.hsn_code || null,
        unit: item.unit || 'pcs',
        quantity: Number(item.quantity) || 1,
        unit_price: Number(item.unit_price) || 0,
        tax_rate: Number(item.tax_rate) || 0,
        addons_total: Number(item.addons_total) || 0,
        addons: (item.addons || []).map((addon) => ({ ...addon }))
      }));

      const findProduct = (id) => products.find((product) => String(product.id) === String(id));

      const availableAddons = (item) => {
        const product = findProduct(item.product_id);
        if (!product || !Array.isArray(product.addons)) return [];
        const out = [];
        product.addons.forEach((group) => {
          (group.options || []).forEach((option) => {
            out.push({
              name: group.name,
              option: option.name,
              price: Number(option.price) || 0,
              quantity: 1
            });
          });
        });
        return out;
      };

      const addonsTotal = (item) => (item.addons || [])
        .reduce((sum, addon) => sum + (Number(addon.price) || 0) * (Number(addon.quantity) || 1), 0);

      const productSelectHtml = (item) => {
        const saved = item.product_id && !findProduct(item.product_id)
          ? '<option value="__keep__" selected>' + esc(item.product_name) + ' (saved item)</option>'
          : (!item.product_id ? '<option value="__keep__" selected>' + esc(item.product_name) + ' (custom)</option>' : '');
        const options = products.map((product) =>
          '<option value="' + esc(product.id) + '"' +
          (String(product.id) === String(item.product_id) ? ' selected' : '') + '>' +
          esc(product.name) + ' · ' + money(product.selling_price) + '</option>').join('');
        return '<select class="table-input edit-product-select" data-product-select="' + item.key + '" aria-label="Product">' +
          saved + options + '</select>';
      };

      const addonListHtml = (item) => {
        if (!item.addons || !item.addons.length) return '<span class="text-muted">No add-ons</span>';
        return '<div class="edit-addon-list">' + item.addons.map((addon, index) =>
          '<span class="edit-addon-chip"><span>+ ' + esc(addon.option || addon.name || 'Add-on') +
          (Number(addon.price) ? ' ' + money(addon.price) : '') +
          (Number(addon.quantity) > 1 ? ' ×' + Number(addon.quantity) : '') +
          '</span><button type="button" data-remove-addon="' + item.key + ':' + index +
          '" aria-label="Remove add-on">×</button></span>').join('') + '</div>';
      };

      const addonPickerHtml = (item) => {
        const list = availableAddons(item);
        if (!list.length) return '';
        return '<div class="edit-addon-add">' +
          '<select data-addon-picker="' + item.key + '" aria-label="Add an add-on">' +
          '<option value="">Add an add-on…</option>' +
          list.map((addon, index) => '<option value="' + index + '">' +
            esc(addon.name) + ' · ' + esc(addon.option) + ' +' + money(addon.price) + '</option>').join('') +
          '</select>' +
          '<button type="button" class="btn btn-outline btn-small" data-add-addon="' + item.key + '">Add</button>' +
          '</div>';
      };

      const rowHtml = (item) =>
        '<tr data-item="' + item.key + '">' +
        '<td>' + productSelectHtml(item) +
        (item.variant_name ? '<br><span class="text-muted">' + esc(item.variant_name) + '</span>' : '') +
        '<div class="edit-item-addons">' + addonListHtml(item) + '</div>' +
        addonPickerHtml(item) +
        '</td>' +
        '<td><input type="number" class="table-input" data-qty min="1" step="1" value="' + item.quantity + '"></td>' +
        '<td><input type="number" class="table-input" data-price min="0" step="0.01" value="' + item.unit_price + '"></td>' +
        '<td class="text-right" data-line-total>' + money((item.unit_price + item.addons_total) * item.quantity) + '</td>' +
        '<td class="text-right"><button type="button" class="btn btn-ghost btn-small" data-remove-item="' + item.key + '">Remove</button></td>' +
        '</tr>';

      const productOptions = products.length
        ? products.map((product) =>
          '<option value="' + esc(product.id) + '">' + esc(product.name) +
          ' · ' + money(product.selling_price) + '</option>').join('')
        : '<option value="">No products available</option>';

      openModal(
        '<div class="modal-head"><div><h2>Edit bill</h2><p>Bill No. ' +
        esc(full.bill_no != null ? full.bill_no : full.bill_number) + ' · changes are audited, stock and payments are corrected.</p></div>' +
        '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
        '<div class="edit-bill-grid">' +
        '<div class="field"><label for="edit-phone">Customer phone</label>' +
        '<input type="tel" id="edit-phone" value="' + esc(full.customer_phone || '') + '" placeholder="10-digit phone"></div>' +
        '<div class="field"><label for="edit-name">Customer name</label>' +
        '<input type="text" id="edit-name" value="' + esc(full.customer_name || '') + '"></div>' +
        '<div class="field"><label for="edit-order-type">Order type</label>' +
        '<select id="edit-order-type">' +
        '<option value="dine_in"' + (full.order_type === 'dine_in' ? ' selected' : '') + '>Dine-in</option>' +
        '<option value="takeaway"' + (full.order_type === 'takeaway' ? ' selected' : '') + '>Takeaway</option>' +
        '</select></div>' +
        '<div class="field"><label for="edit-table">Table no.</label>' +
        '<input type="text" id="edit-table" maxlength="12" value="' + esc(full.table_no || '') + '"></div>' +
        '<div class="field"><label for="edit-method">Payment method</label>' +
        '<select id="edit-method">' +
        ['cash', 'upi', 'card', 'credit', 'other'].map((m) =>
          '<option value="' + m + '"' + (full.payment_method === m ? ' selected' : '') + '>' +
          esc(paymentLabel(m)) + '</option>').join('') +
        '</select></div>' +
        '<div class="field"><label for="edit-discount">Discount (₹)</label>' +
        '<input type="number" id="edit-discount" min="0" step="0.01" value="' + (Number(full.discount_amount) || 0) + '"></div>' +
        '</div>' +
        (products.length
          ? '<div class="edit-add-row"><div class="field grow"><label for="edit-add-product">Add a product</label>' +
            '<select id="edit-add-product">' + productOptions + '</select></div>' +
            '<button type="button" class="btn btn-outline" id="edit-add-item">Add item</button></div>'
          : '') +
        '<div class="table-wrapper"><table class="data-table edit-items-table"><thead><tr>' +
        '<th>Item</th><th>Qty</th><th>Unit price</th><th class="text-right">Line</th><th></th>' +
        '</tr></thead><tbody id="edit-items-body">' + items.map(rowHtml).join('') + '</tbody></table></div>' +
        '<p class="edit-items-empty empty-state"' + (items.length ? ' hidden' : '') + '>Add at least one item before saving.</p>' +
        '<div class="edit-totals" id="edit-totals"></div>' +
        '<div class="field mt-2"><label for="edit-notes">Bill note <span class="optional">optional</span></label>' +
        '<textarea id="edit-notes" rows="2" maxlength="300">' + esc(full.notes || '') + '</textarea></div>' +
        '<div class="field"><label for="edit-reason">Reason for edit <span class="required">Required</span></label>' +
        '<input type="text" id="edit-reason" maxlength="160" placeholder="e.g. wrong quantity entered"></div>' +
        '<p class="form-error" id="edit-error" hidden></p>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>' +
        '<button type="button" class="btn btn-primary" id="edit-save">Save changes</button></div>',
        {
          after: () => {
            const tbody = $('edit-items-body');
            const emptyRow = document.querySelector('.edit-items-empty');

            const recalc = () => {
              let subtotal = 0;
              let tax = 0;
              items.forEach((item) => {
                const row = tbody?.querySelector('[data-item="' + item.key + '"]');
                if (!row) return;
                item.quantity = Math.max(1, Number(row.querySelector('[data-qty]').value) || 1);
                item.unit_price = Math.max(0, Number(row.querySelector('[data-price]').value) || 0);
                const line = (item.unit_price + item.addons_total) * item.quantity;
                subtotal += line;
                tax += line * (item.tax_rate / 100);
                row.querySelector('[data-line-total]').textContent = money(line);
              });
              const discount = Math.min(Math.max(Number($('edit-discount')?.value) || 0, 0), subtotal + tax);
              const total = Math.max(0, subtotal + tax - discount);
              const box = $('edit-totals');
              if (box) {
                box.innerHTML =
                  '<div><span>Subtotal</span><span>' + money(subtotal) + '</span></div>' +
                  '<div><span>Tax</span><span>' + money(tax) + '</span></div>' +
                  '<div><span>Discount</span><span>-' + money(discount) + '</span></div>' +
                  '<div class="edit-total"><span>Total</span><span>' + money(total) + '</span></div>';
              }
              if (emptyRow) emptyRow.hidden = items.length > 0;
              return { subtotal: round2(subtotal), tax: round2(tax), discount: round2(discount), total: round2(total) };
            };

            const renderItems = () => {
              if (!tbody) return;
              tbody.innerHTML = items.map(rowHtml).join('');
              recalc();
            };

            tbody?.addEventListener('input', (event) => {
              if (event.target.matches('[data-qty], [data-price]')) recalc();
            });

            tbody?.addEventListener('click', (event) => {
              const removeAddon = event.target.closest('[data-remove-addon]');
              if (removeAddon) {
                const parts = String(removeAddon.dataset.removeAddon || '').split(':');
                const item = items.find((row) => String(row.key) === parts[0]);
                if (item && item.addons) {
                  item.addons.splice(Number(parts[1]), 1);
                  item.addons_total = addonsTotal(item);
                  renderItems();
                }
                return;
              }
              const addAddon = event.target.closest('[data-add-addon]');
              if (addAddon) {
                const item = items.find((row) => String(row.key) === addAddon.dataset.addAddon);
                if (!item) return;
                const picker = tbody?.querySelector('[data-addon-picker="' + item.key + '"]');
                const index = Number(picker ? picker.value : -1);
                const list = availableAddons(item);
                if (Number.isInteger(index) && index >= 0 && list[index]) {
                  item.addons = item.addons || [];
                  item.addons.push({ ...list[index] });
                  item.addons_total = addonsTotal(item);
                  renderItems();
                }
                return;
              }
              const remove = event.target.closest('[data-remove-item]');
              if (remove) {
                const index = items.findIndex((row) => String(row.key) === remove.dataset.removeItem);
                if (index >= 0) {
                  items.splice(index, 1);
                  renderItems();
                }
              }
            });

            tbody?.addEventListener('change', (event) => {
              const select = event.target.closest('[data-product-select]');
              if (!select) return;
              const item = items.find((row) => String(row.key) === String(select.dataset.productSelect));
              const product = findProduct(select.value);
              if (!item || !product) return;
              item.product_id = product.id || null;
              item.product_name = product.name;
              item.variant_name = null;
              item.hsn_code = product.hsn_code || null;
              item.unit = 'pcs';
              item.unit_price = Number(product.selling_price) || 0;
              item.tax_rate = Number(product.gst_rate) || 0;
              item.addons = [];
              item.addons_total = 0;
              renderItems();
            });

            $('edit-add-item')?.addEventListener('click', () => {
              const id = $('edit-add-product')?.value;
              const product = products.find((row) => String(row.id) === String(id));
              if (!product) return;
              items.push({
                key: keySeq++,
                product_id: product.id || null,
                product_name: product.name,
                variant_name: null,
                hsn_code: product.hsn_code || null,
                unit: 'pcs',
                quantity: 1,
                unit_price: Number(product.selling_price) || 0,
                tax_rate: Number(product.gst_rate) || 0,
                addons_total: 0,
                addons: []
              });
              renderItems();
            });

            $('edit-discount')?.addEventListener('input', recalc);
            recalc();

            $('edit-save')?.addEventListener('click', async () => {
              const reason = ($('edit-reason')?.value || '').trim();
              if (!reason) return formError('edit-error', 'Enter a reason for this change.');
              if (!items.length) return formError('edit-error', 'A bill must keep at least one item.');
              const totals = recalc();
              const method = $('edit-method')?.value || 'cash';
              const phone = String($('edit-phone')?.value || '').replace(/\D/g, '').slice(-10);
              if (phone && phone.length !== 10) return formError('edit-error', 'Enter a valid 10-digit phone number.');
              const button = $('edit-save');
              button.disabled = true;
              button.textContent = 'Saving…';
              try {
                await window.db.editBill(full.id, {
                  customer_name: ($('edit-name')?.value || '').trim() || null,
                  customer_phone: phone || null,
                  order_type: $('edit-order-type')?.value === 'takeaway' ? 'takeaway' : 'dine_in',
                  table_no: $('edit-table')?.value.trim() || null,
                  notes: ($('edit-notes')?.value || '').trim(),
                  edit_reason: reason,
                  subtotal: totals.subtotal,
                  tax_amount: totals.tax,
                  discount_amount: totals.discount,
                  discount_type: 'fixed',
                  total_amount: totals.total,
                  payment_method: method,
                  payment_status: method === 'credit' ? 'credit' : 'paid',
                  payment_details: {},
                  items: items.map((item) => {
                    const line = (item.unit_price + item.addons_total) * item.quantity;
                    return {
                      product_id: item.product_id,
                      product_name: item.product_name,
                      variant_name: item.variant_name,
                      hsn_code: item.hsn_code,
                      quantity: item.quantity,
                      unit: item.unit,
                      unit_price: item.unit_price,
                      discount_amount: 0,
                      discount_type: 'fixed',
                      tax_rate: item.tax_rate,
                      tax_amount: round2(line * (item.tax_rate / 100)),
                      addons_total: item.addons_total,
                      total: round2(line),
                      addons: (item.addons || []).map((addon) => ({
                        name: addon.name,
                        option: addon.option || null,
                        price: Number(addon.price) || 0,
                        quantity: Number(addon.quantity) || 1
                      }))
                    };
                  }),
                  payments: totals.total > 0 ? [{ method, amount: totals.total }] : []
                });
                closeModal();
                toast('Bill No. ' + (full.bill_no != null ? full.bill_no : full.bill_number) + ' updated.', 'success');
                await load();
              } catch (error) {
                formError('edit-error', error.message || 'Could not update the bill.');
                button.disabled = false;
                button.textContent = 'Save changes';
              }
            });
          }
        }
      );
    }

    // --------------------------------------------------------------- voiding
    function openVoid(bill) {
      const paid = (bill.payments || [])
        .filter((p) => p.method !== 'credit')
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      openModal(
        '<div class="modal-head"><div><h2>Cancel bill</h2><p>Bill No. ' +
        esc(bill.bill_no != null ? bill.bill_no : bill.bill_number) + ' · ' + money(bill.total_amount) + '</p></div>' +
        '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
        '<div class="danger-panel">' +
        '<p>The bill is kept in history as <strong>cancelled</strong>. It will be removed from revenue and analytics, stock is returned, and the customer total is reversed.</p>' +
        '</div>' +
        '<div class="field"><label for="void-reason">Reason for cancellation <span class="required">Required</span></label>' +
        '<input type="text" id="void-reason" maxlength="160" placeholder="e.g. customer cancelled the order"></div>' +
        '<div class="field"><label for="void-refund">Refund amount (₹)</label>' +
        '<input type="number" id="void-refund" min="0" step="0.01" value="' + round2(paid) + '"></div>' +
        '<p class="form-error" id="void-error" hidden></p>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>Keep bill</button>' +
        '<button type="button" class="btn btn-danger" id="void-save">Cancel bill</button></div>',
        {
          after: () => {
            $('void-save')?.addEventListener('click', async () => {
              const reason = ($('void-reason')?.value || '').trim();
              if (!reason) return formError('void-error', 'A cancellation reason is required.');
              const refund = Math.max(0, Number($('void-refund')?.value) || 0);
              const button = $('void-save');
              button.disabled = true;
              button.textContent = 'Cancelling…';
              try {
                await window.db.voidBill(bill.id, reason, refund);
                closeModal();
                toast('Bill No. ' + (bill.bill_no != null ? bill.bill_no : bill.bill_number) + ' cancelled.', 'success');
                await load();
              } catch (error) {
                formError('void-error', error.message || 'Could not cancel the bill.');
                button.disabled = false;
                button.textContent = 'Cancel bill';
              }
            });
          }
        }
      );
    }

    // ---------------------------------------------------------------- list
    function renderRows() {
      if (!container) return;
      if (!rows.length) {
        container.innerHTML = empty(total ? 'No bills match these filters.' : 'No sales found.');
        return;
      }

      container.innerHTML = table(
        ['Bill', 'Token', 'Date', 'Customer', 'Order', 'Amount', 'Payment', 'Bill status', 'Print status', ''],
        rows.map((bill) => {
          const number = bill.bill_no != null ? bill.bill_no : bill.bill_number;
          const token = tokenText(bill.token_no);
          const printed = (bill.print_status || 'unprinted') === 'printed';
          const actions = '<div class="row-actions">' +
            (bill.public_token
              ? '<a class="btn btn-outline btn-small" href="bill.html?token=' + encodeURIComponent(bill.public_token) + '" target="_blank" rel="noopener">View</a>'
              : '') +
            '<button class="btn btn-outline btn-small" data-pdf="' + esc(bill.id) + '">PDF</button>' +
            '<button class="btn btn-outline btn-small" data-reprint="' + esc(bill.id) + '">' + (printed ? 'Reprint' : 'Print') + '</button>' +
            (bill.voided_at ? '' : '<button class="btn btn-outline btn-small" data-edit="' + esc(bill.id) + '">Edit</button>') +
            '<button class="btn btn-ghost btn-small" data-history="' + esc(bill.id) + '">History</button>' +
            (bill.voided_at ? '' : '<button class="btn btn-danger btn-small" data-void="' + esc(bill.id) + '">Cancel</button>') +
            '</div>';
          const orderText = orderTypeText(bill.order_type) + (bill.table_no ? ' · T' + bill.table_no : '');
          return '<tr class="' + (bill.voided_at ? 'row-voided' : '') + '">' +
            '<td><strong>#' + esc(number) + '</strong>' +
            (Number(bill.version) > 1 ? '<br><span class="text-muted">v' + Number(bill.version) + '</span>' : '') + '</td>' +
            '<td>' + (token ? '<span class="token-badge">' + esc(token) + '</span>' : '<span class="text-muted">—</span>') + '</td>' +
            '<td>' + dateTime(bill.created_at || bill.bill_date) + '</td>' +
            '<td>' + esc(bill.customer_name || 'Walk-in') +
            (bill.customer_phone ? '<br><span class="text-muted">' + esc(bill.customer_phone) + '</span>' : '') + '</td>' +
            '<td>' + esc(orderText) + '</td>' +
            '<td>' + money(bill.total_amount) + '</td>' +
            '<td>' + esc(paymentLabel(bill.payment_method)) + '</td>' +
            '<td>' + (bill.voided_at
              ? '<span class="badge badge-danger">Cancelled</span>'
              : badge(bill.payment_status)) + '</td>' +
            '<td>' + printBadge(bill.print_status) + '</td>' +
            '<td>' + actions + '</td>' +
            '</tr>';
        })
      );

      container.querySelectorAll('[data-pdf]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.pdf, async (bill) => {
          if (typeof window.generatePDFInvoice !== 'function') {
            return toast('PDF library did not load. Check your connection and reload.', 'error');
          }
          try {
            await window.generatePDFInvoice(bill, {
              width: Number(bill.business_snapshot && bill.business_snapshot.receipt_width) || 80
            });
          } catch (error) {
            toast('Could not create PDF: ' + error.message, 'error');
          }
        }));
      });
      container.querySelectorAll('[data-reprint]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.reprint, reprintBill));
      });
      container.querySelectorAll('[data-edit]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.edit, openEdit));
      });
      container.querySelectorAll('[data-void]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.void, openVoid));
      });
      container.querySelectorAll('[data-history]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.history, openHistory));
      });
    }

    function renderPager() {
      if (countLabel) countLabel.textContent = total + (total === 1 ? ' bill' : ' bills');
      if (pageLabel) pageLabel.textContent = 'Page ' + page + ' of ' + Math.max(1, Math.ceil(total / pageSize));
      if (prev) prev.disabled = page <= 1;
      if (next) next.disabled = page * pageSize >= total;
    }

    async function load() {
      if (loading) return;
      loading = true;
      if (container) container.innerHTML = empty('Loading…');
      try {
        const range = rangeForFilters();
        const result = await window.db.getBillsPage({
          page,
          pageSize,
          search: search ? search.value : '',
          status: statusSelect ? statusSelect.value : 'active',
          startIso: range.startIso,
          endIso: range.endIso,
          payment: paymentSelect ? paymentSelect.value : '',
          orderType: orderTypeSelect ? orderTypeSelect.value : '',
          printStatus: printSelect ? printSelect.value : ''
        });
        rows = result.rows;
        total = result.total;
        if (!result.rows.length && page > 1) {
          page = Math.max(1, Math.ceil(total / pageSize));
          loading = false;
          return load();
        }
        renderRows();
        renderPager();
      } catch (error) {
        if (container) container.innerHTML = empty('Could not load sales: ' + error.message);
      } finally {
        loading = false;
      }
    }

    const reload = () => {
      page = 1;
      load();
    };

    if (search) {
      search.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(reload, 260);
      });
    }
    [statusSelect, paymentSelect, orderTypeSelect, printSelect].forEach((select) => {
      select?.addEventListener('change', reload);
    });
    presetSelect?.addEventListener('change', () => {
      syncCustomRange();
      reload();
    });
    fromInput?.addEventListener('change', reload);
    toInput?.addEventListener('change', reload);
    $('sales-refresh')?.addEventListener('click', load);
    prev?.addEventListener('click', () => {
      if (page > 1) {
        page -= 1;
        load();
      }
    });
    next?.addEventListener('click', () => {
      if (page * pageSize < total) {
        page += 1;
        load();
      }
    });

    await load();

    // Dashboard action links point at this page with ?bill=<id>&action=... so
    // each shortcut opens the same audited modal used by the Sales History rows.
    const params = new URLSearchParams(window.location.search);
    const linkedBillId = params.get('bill');
    const linkedAction = params.get('action');
    if (linkedBillId && linkedAction) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('bill');
        url.searchParams.delete('action');
        const qs = url.searchParams.toString();
        window.history.replaceState({}, '', url.pathname + (qs ? '?' + qs : '') + url.hash);
      } catch (_) {}
      try {
        const bill = await window.db.getBillFull(linkedBillId);
        if (!bill) throw new Error('Bill not found.');
        if (linkedAction === 'edit') await openEdit(bill);
        else if (linkedAction === 'reprint') await reprintBill(bill);
        else if (linkedAction === 'cancel') openVoid(bill);
        else if (linkedAction === 'pdf') {
          if (typeof window.generatePDFInvoice !== 'function') {
            toast('PDF library did not load. Check your connection and reload.', 'error');
          } else {
            await window.generatePDFInvoice(bill, {
              width: Number(bill.business_snapshot && bill.business_snapshot.receipt_width) === 58 ? 58 : 80
            });
          }
        }
      } catch (error) {
        toast('Could not open bill: ' + error.message, 'error');
      }
    }
  }

  // -------------------------------------------------------------- customers

  async function customersPage() {
    const container = $('customers-table-container');
    const form = $('customer-form');
    const searchInput = $('customer-search');
    const countLabel = $('customers-count');
    let customers = [];
    let searchTerm = '';

    const visibleCustomers = () => {
      const term = searchTerm.trim().toLowerCase();
      if (!term) return customers;
      return customers.filter((customer) => {
        const haystack = [customer.name, customer.phone, customer.address, customer.gst_number]
          .filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(term);
      });
    };

    const render = () => {
      if (!container) return;
      const rows = visibleCustomers();
      const total = customers.length;

      if (!total) {
        container.innerHTML = empty('No customers yet. Add your first one above.');
        if (countLabel) countLabel.textContent = '0 customers';
        return;
      }

      if (!rows.length) {
        container.innerHTML = empty('No customers match "' + searchTerm.trim() + '".');
        if (countLabel) countLabel.textContent = '0 of ' + total + ' customers';
        return;
      }

      container.innerHTML = table(
        ['Name', 'Phone', 'Purchases', 'Outstanding', ''],
        rows.map((c) =>
          '<tr>' +
          '<td>' + esc(c.name) + '</td>' +
          '<td>' + esc(c.phone || '-') + '</td>' +
          '<td>' + money(c.total_purchases) + '</td>' +
          '<td>' + money(c.outstanding_balance) + '</td>' +
          '<td class="text-right">' +
          '<a class="btn btn-outline btn-small" href="customer-details.html?id=' + encodeURIComponent(c.id) + '">View</a> ' +
          '<button class="btn btn-danger btn-small" data-delete="' + esc(c.id) + '">Delete</button>' +
          '</td>' +
          '</tr>')
      );

      if (countLabel) {
        countLabel.textContent = searchTerm.trim()
          ? rows.length + ' of ' + total + ' customer' + (total === 1 ? '' : 's')
          : total + ' customer' + (total === 1 ? '' : 's');
      }

      container.querySelectorAll('[data-delete]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!(await confirmAction({
            title: 'Delete customer?',
            message: 'Their bills are kept but unlinked from this customer.',
            confirmLabel: 'Delete customer',
            danger: true
          }))) return;
          try {
            await window.db.updateCustomer(button.dataset.delete, { name: '[deleted]', phone: null });
            toast('Customer removed.', 'success');
            await load();
          } catch (error) {
            toast('Could not delete customer: ' + error.message, 'error');
          }
        });
      });
    };

    const load = async () => {
      customers = await window.db.getCustomers();
      render();
    };

    const exportRows = () => {
      const rows = visibleCustomers().filter((customer) => customer.name !== '[deleted]');
      const header = [
        'Name', 'Phone', 'Address', 'GST number',
        'Total purchases', 'Outstanding balance', 'Registered on'
      ];
      return [header].concat(rows.map((customer) => [
        customer.name || '',
        customer.phone || '',
        customer.address || '',
        customer.gst_number || '',
        Number(customer.total_purchases) || 0,
        Number(customer.outstanding_balance) || 0,
        customer.created_at ? dateTime(customer.created_at) : ''
      ]));
    };

    const downloadCsv = () => {
      if (!window.NariusExport) return toast('Export is not available on this page.', 'error');
      const rows = exportRows();
      if (rows.length <= 1) return toast('No customers to export.', 'error');
      window.NariusExport.downloadCsv(
        'narius-customers-' + window.NariusExport.stamp() + '.csv',
        rows
      );
      toast('Customer CSV downloaded.', 'success');
    };

    const downloadXlsx = () => {
      if (!window.NariusExport) return toast('Export is not available on this page.', 'error');
      const rows = exportRows();
      if (rows.length <= 1) return toast('No customers to export.', 'error');
      try {
        const kind = window.NariusExport.downloadXlsx(
          'narius-customers-' + window.NariusExport.stamp(),
          [{ name: 'Customers', rows, widths: [26, 16, 34, 18, 16, 18, 22] }]
        );
        toast(kind === 'csv'
          ? 'Excel library unavailable - CSV downloaded instead.'
          : 'Customer workbook downloaded.', 'success');
      } catch (error) {
        toast('Export failed: ' + error.message, 'error');
      }
    };

    searchInput?.addEventListener('input', (event) => {
      searchTerm = event.target.value || '';
      render();
    });
    $('export-customers-csv')?.addEventListener('click', downloadCsv);
    $('export-customers-xlsx')?.addEventListener('click', downloadXlsx);

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = ($('c-name')?.value || '').trim();
      if (!name) return toast('Customer name is required.', 'error');
      try {
        await window.db.createCustomer({
          name,
          phone: ($('c-phone')?.value || '').trim(),
          address: ($('c-address')?.value || '').trim(),
          gst_number: ($('c-gst')?.value || '').trim()
        });
        form.reset();
        toast('Customer saved.', 'success');
        await load();
      } catch (error) {
        toast('Could not add customer: ' + error.message, 'error');
      }
    });

    await load();
  }

  // --------------------------------------------------------------- products

  async function productsPage() {
    const container = $('products-table-container');
    const form = $('product-form');
    if (!form) return;

    let products = [];
    let categories = [];
    let addonGroups = [];
    let productAddonRows = [];
    let editingId = null;
    let selectedAddonIds = new Set();

    function fillCategorySelect(selectedId) {
      const select = $('p-category');
      if (!select) return;
      select.innerHTML = '<option value="">Select category</option>' +
        categories.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('') +
        '<option value="__new">+ New category</option>';
      if (selectedId) select.value = selectedId;
    }

    function renderAddonGroups() {
      const wrap = $('p-addon-groups');
      if (!wrap) return;
      if (!addonGroups.length) {
        wrap.innerHTML = '<p class="text-muted small">No add-on groups configured. Add them in Settings first.</p>';
        return;
      }
      wrap.innerHTML = addonGroups.map((group) => {
        const checked = selectedAddonIds.has(String(group.id));
        const optionCount = (group.options || []).length;
        const mode = group.selection_type === 'single' ? 'choose one' : 'choose any';
        return '<label class="check-row addon-map-row">' +
          '<input type="checkbox" data-addon-group="' + esc(group.id) + '"' + (checked ? ' checked' : '') + '>' +
          '<span><strong>' + esc(group.name) + '</strong>' +
          '<small>' + optionCount + ' option' + (optionCount === 1 ? '' : 's') + ' · ' + mode + '</small></span>' +
          '</label>';
      }).join('');
      wrap.querySelectorAll('[data-addon-group]').forEach((input) => {
        input.addEventListener('change', () => {
          const id = String(input.dataset.addonGroup);
          if (input.checked) selectedAddonIds.add(id);
          else selectedAddonIds.delete(id);
        });
      });
    }

    function addVariantRow(name, price) {
      const wrap = $('p-variants');
      if (!wrap) return;
      const row = document.createElement('div');
      row.className = 'variant-row';
      row.innerHTML =
        '<input type="text" class="variant-name" placeholder="Size name" maxlength="40" value="' + esc(name || '') + '">' +
        '<input type="number" class="variant-price" placeholder="Price ₹" min="0" step="0.01" inputmode="decimal" value="' + (price != null ? Number(price) : '') + '">' +
        '<button type="button" class="icon-btn danger" data-remove-variant aria-label="Remove variant">' + window.nariusIcon('trash', 15) + '</button>';
      row.querySelector('[data-remove-variant]').addEventListener('click', () => row.remove());
      wrap.appendChild(row);
    }

    function resetForm() {
      form.reset();
      editingId = null;
      selectedAddonIds = new Set();
      form.dataset.id = '';
      $('p-variants').innerHTML = '';
      $('p-variants-wrap').hidden = true;
      $('p-has-variants').checked = false;
      $('p-gst').value = '0';
      $('p-purchase').value = '0';
      $('p-stock').value = '0';
      $('p-min').value = '0';
      $('p-track').checked = false;
      $('product-form-title').textContent = 'Add product';
      $('product-form-note').textContent = 'Available for billing immediately.';
      $('product-submit').textContent = 'Save Product';
      $('product-cancel').hidden = true;
      formError('product-form-error', '');
      fillCategorySelect();
      renderAddonGroups();
    }

    async function load() {
      try {
        [products, categories, addonGroups, productAddonRows] = await Promise.all([
          window.db.getProducts(true),
          window.db.getCategories(),
          window.db.getAddons().catch(() => []),
          window.db.getProductAddons().catch(() => [])
        ]);
      } catch (error) {
        if (container) container.innerHTML = empty('Could not load products: ' + error.message);
        return;
      }
      fillCategorySelect();
      renderAddonGroups();
      if ($('products-summary')) {
        $('products-summary').textContent = products.filter((p) => p.is_active !== false).length +
          ' active · ' + products.length + ' total';
      }
      if (!container) return;
      if (!products.length) {
        container.innerHTML = empty('No products yet. Add your first product above.');
        return;
      }
      const categoryName = (p) => {
        const match = categories.find((c) => c.id === p.category_id);
        return (match && match.name) || 'Uncategorised';
      };
      const addonCount = (productId) =>
        productAddonRows.filter((row) => String(row.product_id) === String(productId)).length;
      container.innerHTML = table(
        ['Product', 'Category', 'Price', 'Variants', 'Add-ons', 'Status', ''],
        products.map((p) => {
          const count = addonCount(p.id);
          return '<tr>' +
            '<td><div class="table-product"><div><strong>' + esc(p.name) + '</strong>' +
            (p.description ? '<small>' + esc(p.description) + '</small>' : '') + '</div></div></td>' +
            '<td>' + esc(categoryName(p)) + '</td>' +
            '<td>' + money(p.selling_price) + '</td>' +
            '<td>' + (p.has_variants ? '<span class="badge badge-info">sizes</span>' : '-') + '</td>' +
            '<td>' + (count ? '<span class="badge">' + count + ' group' + (count === 1 ? '' : 's') + '</span>' : '-') + '</td>' +
            '<td>' + (p.is_active === false ? '<span class="badge badge-danger">inactive</span>' : '<span class="badge badge-success">active</span>') + '</td>' +
            '<td class="text-right">' +
            '<button class="btn btn-outline btn-small" data-pin-product="' + esc(p.id) + '">' + (p.is_pinned ? 'Unpin' : 'Pin') + '</button> ' +
            '<button class="btn btn-outline btn-small" data-edit="' + esc(p.id) + '">Edit</button> ' +
            (p.is_active === false
              ? '<button class="btn btn-outline btn-small" data-restore="' + esc(p.id) + '">Restore</button>'
              : '<button class="btn btn-danger btn-small" data-remove="' + esc(p.id) + '">Deactivate</button>') +
            '</td>' +
            '</tr>';
        })
      );

      const byId = (id) => products.find((p) => String(p.id) === String(id));

      container.querySelectorAll('[data-edit]').forEach((button) => {
        button.addEventListener('click', async () => {
          const product = byId(button.dataset.edit);
          if (!product) return;
          editingId = product.id;
          $('p-name').value = product.name || '';
          $('p-selling').value = product.selling_price || 0;
          $('p-description').value = product.description || '';
          $('p-gst').value = product.gst_rate || 0;
          $('p-sku').value = product.sku || '';
          $('p-purchase').value = product.purchase_price || 0;
          $('p-stock').value = product.stock_quantity || 0;
          $('p-min').value = product.min_stock_level || 0;
          $('p-track').checked = product.track_inventory === true;
          fillCategorySelect(product.category_id);
          $('p-has-variants').checked = Boolean(product.has_variants);
          $('p-variants-wrap').hidden = !product.has_variants;
          $('p-variants').innerHTML = '';
          if (product.has_variants) {
            try {
              const variants = await window.db.getVariants(product.id);
              variants.forEach((v) => addVariantRow(v.name, v.price));
            } catch (_) {}
          }
          try {
            const mappings = await window.db.getProductAddons(product.id);
            selectedAddonIds = new Set(mappings.map((row) => String(row.addon_id)));
          } catch (_) {
            selectedAddonIds = new Set();
          }
          renderAddonGroups();
          $('product-form-title').textContent = 'Edit product';
          $('product-form-note').textContent = 'Changes apply to new bills.';
          $('product-submit').textContent = 'Update Product';
          $('product-cancel').hidden = false;
          form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });

      container.querySelectorAll('[data-pin-product]').forEach((button) => {
        button.addEventListener('click', async () => {
          const product = byId(button.dataset.pinProduct);
          if (!product) return;
          const next = !product.is_pinned;
          button.disabled = true;
          try {
            await window.db.updateProduct(product.id, { is_pinned: next });
            toast(next ? 'Product pinned to billing.' : 'Product unpinned.', 'success');
            load();
          } catch (error) {
            button.disabled = false;
            toast('Could not update pin: ' + error.message, 'error');
          }
        });
      });

      container.querySelectorAll('[data-remove]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!(await confirmAction({
            title: 'Deactivate product?',
            message: 'It disappears from billing, but existing bills keep its name and price.',
            confirmLabel: 'Deactivate',
            danger: true
          }))) return;
          try {
            await window.db.deleteProduct(button.dataset.remove);
            toast('Product deactivated.', 'success');
            load();
          } catch (error) {
            toast('Could not deactivate: ' + error.message, 'error');
          }
        });
      });

      container.querySelectorAll('[data-restore]').forEach((button) => {
        button.addEventListener('click', async () => {
          try {
            await window.db.updateProduct(button.dataset.restore, { is_active: true });
            toast('Product restored.', 'success');
            load();
          } catch (error) {
            toast('Could not restore: ' + error.message, 'error');
          }
        });
      });
    }

    $('p-category')?.addEventListener('change', async (event) => {
      if (event.target.value !== '__new') return;
      const name = await promptAction({
        title: 'New category',
        message: 'Add a category without leaving the product form.',
        label: 'Category name',
        placeholder: 'e.g. Desserts',
        confirmLabel: 'Add category'
      });
      if (!name || !name.trim()) {
        fillCategorySelect();
        return;
      }
      try {
        const category = await window.db.createCategory(name.trim(), categories.length + 1);
        categories.push(category);
        fillCategorySelect(category.id);
        toast('Category added.', 'success');
      } catch (error) {
        toast('Could not add category: ' + error.message, 'error');
        fillCategorySelect();
      }
    });

    $('p-has-variants')?.addEventListener('change', (event) => {
      $('p-variants-wrap').hidden = !event.target.checked;
      if (event.target.checked && !$('p-variants').children.length) {
        addVariantRow('Single', $('p-selling').value || '');
        addVariantRow('Double', '');
      }
    });

    $('add-variant-row')?.addEventListener('click', () => addVariantRow('', ''));

    $('product-cancel')?.addEventListener('click', resetForm);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      formError('product-form-error', '');

      const name = ($('p-name').value || '').trim();
      const price = Number($('p-selling').value);
      let categoryId = $('p-category').value;
      const hasVariants = $('p-has-variants').checked;

      if (!name) return formError('product-form-error', 'Product name is required.');
      if (!Number.isFinite(price) || price < 0) return formError('product-form-error', 'Enter a valid selling price.');
      if (!categoryId) return formError('product-form-error', 'Choose a category.');

      let variantRows = [];
      if (hasVariants) {
        variantRows = Array.from($('p-variants').querySelectorAll('.variant-row')).map((row) => ({
          name: row.querySelector('.variant-name').value.trim(),
          price: Number(row.querySelector('.variant-price').value)
        })).filter((v) => v.name);
        if (!variantRows.length) return formError('product-form-error', 'Add at least one size with a price.');
        if (variantRows.some((v) => !Number.isFinite(v.price) || v.price < 0)) {
          return formError('product-form-error', 'Every size needs a valid price.');
        }
      }

      const category = categories.find((c) => String(c.id) === String(categoryId));
      const submit = $('product-submit');
      const wasEditing = Boolean(editingId);
      submit.disabled = true;
      submit.textContent = 'Saving…';

      try {
        const payload = {
          name,
          selling_price: price,
          category_id: category ? category.id : null,
          description: ($('p-description').value || '').trim(),
          gst_rate: Number($('p-gst').value) || 0,
          sku: ($('p-sku').value || '').trim(),
          purchase_price: Number($('p-purchase').value) || 0,
          stock_quantity: Number($('p-stock').value) || 0,
          min_stock_level: Number($('p-min').value) || 0,
          track_inventory: $('p-track').checked,
          has_variants: hasVariants,
          is_active: true
        };

        let saved;
        if (editingId) saved = await window.db.updateProduct(editingId, payload);
        else saved = await window.db.createProduct(payload);

        if (hasVariants) await window.db.saveVariants(saved.id, variantRows);
        else if (wasEditing) await window.db.saveVariants(saved.id, []);

        await window.db.saveProductAddons(saved.id, Array.from(selectedAddonIds));

        toast(wasEditing ? 'Product updated.' : 'Product added and ready for billing.', 'success');
        resetForm();
        load();
      } catch (error) {
        formError('product-form-error', 'Could not save product: ' + error.message);
      } finally {
        submit.disabled = false;
        submit.textContent = editingId ? 'Update Product' : 'Save Product';
      }
    });

    await load();
  }

  // -------------------------------------------------------------- inventory

  async function inventoryPage() {
    const container = $('inventory-table-container');

    const load = async () => {
      const products = await window.db.getProducts(true);
      if (!container) return;
      if (!products.length) {
        container.innerHTML = empty('No products yet.');
        return;
      }

      container.innerHTML = table(
        ['Product', 'Tracking', 'Stock', 'Min', 'Status', 'Adjust stock'],
        products.map((p) => {
          const tracked = p.track_inventory === true;
          const stock = Number(p.stock_quantity) || 0;
          const min = Number(p.min_stock_level) || 0;
          const low = tracked && stock <= min;
          return '<tr>' +
            '<td>' + esc(p.name) + '</td>' +
            '<td>' + (tracked
              ? '<span class="badge badge-success">tracked</span>'
              : '<span class="badge badge-info">not tracked</span>') + '</td>' +
            '<td>' + (tracked ? stock : '-') + '</td>' +
            '<td>' + (tracked ? min : '-') + '</td>' +
            '<td>' + (!tracked ? '<span class="text-muted">Not tracked</span>'
              : (low ? '<span class="badge badge-danger">LOW</span>' : '<span class="badge badge-success">OK</span>')) + '</td>' +
            '<td>' +
            (tracked
              ? '<input type="number" class="stock-input" data-stock="' + esc(p.id) + '" placeholder="+/-" step="1" inputmode="numeric"> ' +
                '<button class="btn btn-outline btn-small" data-apply="' + esc(p.id) + '">Apply</button> ' +
                '<button class="btn btn-ghost btn-small" data-untrack="' + esc(p.id) + '">Stop</button>'
              : '<button class="btn btn-outline btn-small" data-track="' + esc(p.id) + '">Track stock</button>') +
            '</td>' +
            '</tr>';
        })
      );

      container.querySelectorAll('[data-apply]').forEach((button) => {
        button.addEventListener('click', async () => {
          const input = container.querySelector('[data-stock="' + CSS.escape(button.dataset.apply) + '"]');
          const delta = Number(input?.value) || 0;
          if (!delta) return toast('Enter a positive or negative amount.', 'error');
          try {
            const next = await window.db.adjustStock(button.dataset.apply, delta);
            toast('Stock updated to ' + next + '.', 'success');
            load();
          } catch (error) {
            toast('Could not update stock: ' + error.message, 'error');
          }
        });
      });

      container.querySelectorAll('[data-track]').forEach((button) => {
        button.addEventListener('click', async () => {
          try {
            await window.db.updateProduct(button.dataset.track, { track_inventory: true });
            toast('Stock tracking enabled.', 'success');
            load();
          } catch (error) {
            toast('Could not enable tracking: ' + error.message, 'error');
          }
        });
      });

      container.querySelectorAll('[data-untrack]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!(await confirmAction({
            title: 'Stop tracking stock?',
            message: 'Stock counts for this product will no longer update with each sale.',
            confirmLabel: 'Stop tracking',
            danger: true
          }))) return;
          try {
            await window.db.updateProduct(button.dataset.untrack, { track_inventory: false });
            toast('Stock tracking disabled.', 'success');
            load();
          } catch (error) {
            toast('Could not disable tracking: ' + error.message, 'error');
          }
        });
      });
    };

    await load();
  }

  // --------------------------------------------------------------- expenses

  async function expensesPage() {
    const container = $('expenses-table-container');
    const form = $('expense-form');

    const load = async () => {
      const expenses = await window.db.getExpenses();
      if (!container) return;
      if (!expenses.length) {
        container.innerHTML = empty('No expenses recorded.');
        return;
      }
      const total = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
      container.innerHTML = table(
        ['Date', 'Category', 'Description', 'Amount', ''],
        expenses.map((e) =>
          '<tr>' +
          '<td>' + new Date(e.expense_date || e.created_at).toLocaleDateString('en-IN') + '</td>' +
          '<td>' + esc(e.category) + '</td>' +
          '<td>' + esc(e.description || '-') + '</td>' +
          '<td>' + money(e.amount) + '</td>' +
          '<td class="text-right"><button class="btn btn-danger btn-small" data-delete="' + esc(e.id) + '">Delete</button></td>' +
          '</tr>')
      ) + '<p class="mt-2"><strong>Total expenses:</strong> ' + money(total) + '</p>';

      container.querySelectorAll('[data-delete]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!(await confirmAction({
            title: 'Delete expense?',
            message: 'This expense record will be removed from reports.',
            confirmLabel: 'Delete expense',
            danger: true
          }))) return;
          try {
            await window.db.deleteExpense(button.dataset.delete);
            toast('Expense deleted.', 'success');
            load();
          } catch (error) {
            toast('Could not delete expense: ' + error.message, 'error');
          }
        });
      });
    };

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const category = ($('e-category')?.value || '').trim();
      const amount = Number($('e-amount')?.value) || 0;
      if (!category) return toast('Category is required.', 'error');
      if (amount <= 0) return toast('Amount must be greater than 0.', 'error');

      try {
        const dateValue = $('e-date')?.value;
        await window.db.createExpense({
          category,
          description: ($('e-description')?.value || '').trim(),
          amount,
          expense_date: dateValue ? new Date(dateValue).toISOString() : new Date().toISOString()
        });
        form.reset();
        toast('Expense added.', 'success');
        load();
      } catch (error) {
        toast('Could not add expense: ' + error.message, 'error');
      }
    });

    if ($('e-date')) $('e-date').value = new Date().toISOString().slice(0, 10);
    await load();
  }

  // -------------------------------------------------------------- analytics

  function startOfDay(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function startOfMonth(date) {
    const d = new Date(date);
    d.setDate(1);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function addDays(date, days) {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
  }

  function addMonths(date, months) {
    const d = new Date(date);
    d.setMonth(d.getMonth() + months);
    return startOfMonth(d);
  }

  function isoDate(date) {
    const d = new Date(date);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function shortDate(date) {
    return new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }

  function pct(value, max) {
    if (!max) return 0;
    return Math.max(0, Math.min(100, Math.round((Number(value) || 0) / max * 100)));
  }

  function barList(entries, options) {
    const opts = options || {};
    if (!entries.length) return empty(opts.emptyMessage || 'No data for this period.');
    const max = Math.max.apply(null, entries.map((entry) => Math.abs(entry.value)).concat([1]));
    return '<div class="bar-list">' + entries.map((entry) =>
      '<div class="bar-row">' +
      '<div class="bar-row-head"><span>' + esc(entry.label) +
      (entry.note ? ' <span class="text-muted">' + esc(entry.note) + '</span>' : '') + '</span>' +
      '<strong>' + esc(entry.display != null ? entry.display : money(entry.value)) + '</strong></div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct(entry.value, max) + '%"></div></div>' +
      '</div>').join('') + '</div>';
  }

  const CHART_COLORS = [
    'var(--brand-strong)', 'var(--brand)', '#6f9c84', '#d2a04a',
    '#b07a5a', '#7f8fb5', '#b9778d', '#8b9a6d', '#5f8f9c', '#a08bb5'
  ];

  function chartColor(index) {
    return CHART_COLORS[((index % CHART_COLORS.length) + CHART_COLORS.length) % CHART_COLORS.length];
  }

  function shortMoney(value) {
    const n = Number(value) || 0;
    if (Math.abs(n) >= 100000) return '₹' + (n / 100000).toFixed(1) + 'L';
    if (Math.abs(n) >= 1000) return '₹' + (n / 1000).toFixed(1) + 'k';
    return '₹' + Math.round(n);
  }

  function truncate(text, limit) {
    const value = String(text == null ? '' : text);
    return value.length > limit ? value.slice(0, Math.max(1, limit - 1)) + '…' : value;
  }

  // Pie/donut chart rendered with a conic gradient so it inherits the theme
  // palette and needs no chart library.
  function donutChart(entries, options) {
    const opts = options || {};
    const rows = (entries || []).filter((entry) => Number(entry.value) > 0);
    if (!rows.length) return empty(opts.emptyMessage || 'No data for this period.');
    const total = rows.reduce((sum, entry) => sum + (Number(entry.value) || 0), 0);
    let cursor = 0;
    const stops = rows.map((entry, index) => {
      const start = cursor;
      cursor += ((Number(entry.value) || 0) / total) * 100;
      return chartColor(index) + ' ' + start.toFixed(2) + '% ' + cursor.toFixed(2) + '%';
    });
    const ring = 'conic-gradient(' + stops.join(', ') + ')';

    const legend = rows.map((entry, index) => {
      const share = total ? Math.round(((Number(entry.value) || 0) / total) * 100) : 0;
      return '<li class="donut-legend-row">' +
        '<span class="donut-swatch" style="background:' + chartColor(index) + '"></span>' +
        '<span class="donut-legend-copy"><strong>' + esc(entry.label) + '</strong>' +
        (entry.note ? '<small>' + esc(entry.note) + '</small>' : '') + '</span>' +
        '<span class="donut-legend-value">' +
        esc(entry.display != null ? entry.display : shortMoney(entry.value)) +
        '<small>' + share + '%</small></span>' +
        '</li>';
    }).join('');

    return '<div class="donut-wrap">' +
      '<div class="donut" style="background:' + ring + '" role="img" aria-label="' +
      esc(opts.ariaLabel || 'Share breakdown') + '">' +
      '<div class="donut-hole"><strong>' +
      esc(opts.centerValue != null ? opts.centerValue : shortMoney(total)) + '</strong>' +
      '<span>' + esc(opts.centerLabel || 'Total') + '</span></div>' +
      '</div>' +
      '<ul class="donut-legend">' + legend + '</ul>' +
      '</div>';
  }

  // SVG line/area chart for the sales trend.
  function lineChart(points, options) {
    const opts = options || {};
    if (!points.length) return empty(opts.emptyMessage || 'No data for this period.');
    // A narrower viewBox on small screens keeps the tick text legible once the
    // SVG is scaled down to fit the card.
    const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
    const width = narrow ? 480 : 600;
    const height = 240;
    const pad = { top: 18, right: 14, bottom: 30, left: narrow ? 62 : 54 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const max = Math.max.apply(null, points.map((point) => Number(point.value) || 0).concat([1]));
    const stepX = points.length > 1 ? innerW / (points.length - 1) : 0;
    const coords = points.map((point, index) => {
      const x = pad.left + (points.length > 1 ? index * stepX : innerW / 2);
      const y = pad.top + innerH - ((Number(point.value) || 0) / max) * innerH;
      return { x, y, point };
    });
    const line = coords.map((coord, index) =>
      (index ? 'L' : 'M') + coord.x.toFixed(1) + ',' + coord.y.toFixed(1)).join(' ');
    const baseline = (pad.top + innerH).toFixed(1);
    const area = line + ' L' + coords[coords.length - 1].x.toFixed(1) + ',' + baseline +
      ' L' + coords[0].x.toFixed(1) + ',' + baseline + ' Z';

    const grid = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const y = pad.top + innerH - ratio * innerH;
      return '<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (width - pad.right) +
        '" y2="' + y.toFixed(1) + '" class="chart-grid-line"/>' +
        '<text x="' + (pad.left - 8) + '" y="' + (y + 3.5).toFixed(1) +
        '" class="chart-axis-label" text-anchor="end">' + esc(shortMoney(max * ratio)) + '</text>';
    }).join('');

    const every = Math.max(1, Math.ceil(points.length / (narrow ? 5 : 8)));
    const xLabels = coords.map((coord, index) => (index % every === 0 || index === coords.length - 1)
      ? '<text x="' + coord.x.toFixed(1) + '" y="' + (height - 8) +
        '" class="chart-axis-label" text-anchor="middle">' + esc(coord.point.label) + '</text>'
      : '').join('');

    const dots = coords.map((coord) =>
      '<circle cx="' + coord.x.toFixed(1) + '" cy="' + coord.y.toFixed(1) + '" r="3" class="chart-dot">' +
      '<title>' + esc(coord.point.title || (coord.point.label + ': ' + money(coord.point.value))) +
      '</title></circle>').join('');

    return '<div class="line-chart-wrap">' +
      '<svg class="line-chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' +
      esc(opts.ariaLabel || 'Sales trend line chart') + '">' +
      '<defs><linearGradient id="narius-trend-fill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" style="stop-color:var(--brand);stop-opacity:0.36"/>' +
      '<stop offset="100%" style="stop-color:var(--brand);stop-opacity:0.02"/>' +
      '</linearGradient></defs>' +
      grid +
      '<path class="chart-area" d="' + area + '"/>' +
      '<path class="chart-line" d="' + line + '"/>' +
      dots + xLabels + '</svg>' +
      (opts.footer ? '<div class="line-chart-foot">' + opts.footer + '</div>' : '') +
      '</div>';
  }

  // Vertical bar graph (columns) for grouped categories.
  function columnChart(entries, options) {
    const opts = options || {};
    if (!entries.length) return empty(opts.emptyMessage || 'No data for this period.');
    const max = Math.max.apply(null, entries.map((entry) => Number(entry.value) || 0).concat([1]));
    return '<div class="column-chart" role="img" aria-label="' +
      esc(opts.ariaLabel || 'Category bar chart') + '">' + entries.map((entry) => {
      const value = Number(entry.value) || 0;
      const height = value ? Math.max(6, Math.round((value / max) * 118)) : 2;
      return '<div class="column-col" title="' + esc(entry.label + ': ' + money(value)) + '">' +
        '<strong>' + esc(entry.display != null ? entry.display : shortMoney(value)) + '</strong>' +
        '<div class="column-bar" style="height:' + height + 'px"></div>' +
        '<span>' + esc(truncate(entry.label, 12)) + '</span></div>';
    }).join('') + '</div>';
  }

  // Horizontal stacked bar for small status breakdowns.
  function stackedBar(segments, options) {
    const opts = options || {};
    const rows = (segments || []).filter((segment) => Number(segment.value) > 0);
    if (!rows.length) return empty(opts.emptyMessage || 'No data for this period.');
    const total = rows.reduce((sum, segment) => sum + (Number(segment.value) || 0), 0);
    const bar = rows.map((segment, index) => {
      const share = ((Number(segment.value) || 0) / total) * 100;
      return '<span class="stacked-segment" style="width:' + share.toFixed(2) + '%;background:' +
        chartColor(index) + '" title="' + esc(segment.label + ': ' + segment.value) + '"></span>';
    }).join('');
    const legend = rows.map((segment, index) =>
      '<li><span class="donut-swatch" style="background:' + chartColor(index) + '"></span>' +
      esc(segment.label) + ' <strong>' + esc(String(segment.value)) + '</strong></li>').join('');
    return '<div class="stacked-chart"><div class="stacked-bar">' + bar + '</div>' +
      '<ul class="stacked-legend">' + legend + '</ul></div>';
  }

  async function analyticsPage() {
    const bounds = await window.db.getBillDateBounds().catch(() => ({ first: null, last: null }));
    const today = startOfDay(new Date());
    const tomorrow = addDays(today, 1);

    const state = {
      preset: 'month',
      start: startOfMonth(today),
      end: tomorrow,
      bills: [],
      data: null,
      loading: false
    };

    function presetRange(preset) {
      const now = new Date();
      switch (preset) {
        case 'today':
          return { start: startOfDay(now), end: addDays(startOfDay(now), 1), label: 'Today' };
        case 'yesterday': {
          const start = addDays(startOfDay(now), -1);
          return { start, end: addDays(start, 1), label: 'Yesterday' };
        }
        case 'week': {
          const start = startOfDay(now);
          const day = start.getDay();
          start.setDate(start.getDate() - (day === 0 ? 6 : day - 1));
          return { start, end: addDays(startOfDay(now), 1), label: 'This week' };
        }
        case 'month':
          return { start: startOfMonth(now), end: addDays(startOfDay(now), 1), label: 'This month' };
        case 'last3':
          return { start: addMonths(startOfMonth(now), -2), end: addDays(startOfDay(now), 1), label: 'Last 3 months' };
        case 'last6':
          return { start: addMonths(startOfMonth(now), -5), end: addDays(startOfDay(now), 1), label: 'Last 6 months' };
        case 'year':
          return { start: addMonths(startOfMonth(now), -11), end: addDays(startOfDay(now), 1), label: 'Last 1 year' };
        case 'fy': {
          const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
          return { start: new Date(year, 3, 1), end: addDays(startOfDay(now), 1), label: 'Financial year ' + year + '–' + String(year + 1).slice(-2) };
        }
        case 'all': {
          const first = bounds.first ? new Date(bounds.first) : startOfMonth(now);
          return { start: startOfDay(first), end: addDays(startOfDay(now), 1), label: 'All time' };
        }
        case 'custom': {
          const start = $('analytics-start')?.value ? new Date($('analytics-start').value + 'T00:00:00') : startOfMonth(now);
          const endInput = $('analytics-end')?.value ? new Date($('analytics-end').value + 'T00:00:00') : new Date();
          return { start: startOfDay(start), end: addDays(startOfDay(endInput), 1), label: 'Custom range' };
        }
        default:
          return { start: startOfMonth(now), end: addDays(startOfDay(now), 1), label: 'This month' };
      }
    }

    function rangeLabel(range) {
      const startText = new Date(range.start).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      const endText = new Date(range.end - 1).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      return range.label + ' · ' + startText + ' – ' + endText;
    }

    function populateMonths() {
      const select = $('month-select');
      if (!select) return;
      const months = [];
      const seen = new Set();
      const end = addMonths(startOfMonth(today), 1);
      let cursor = startOfMonth(bounds.first ? new Date(bounds.first) : addMonths(today, -11));
      const floor = addMonths(startOfMonth(today), -35);
      if (cursor < floor) cursor = floor;
      while (cursor < end) {
        const key = cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0');
        if (!seen.has(key)) {
          seen.add(key);
          months.push({ key, label: cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) });
        }
        cursor = addMonths(cursor, 1);
      }
      months.reverse();
      select.innerHTML = '<option value="">Jump to month</option>' + months.map((m) =>
        '<option value="' + m.key + '">' + esc(m.label) + '</option>').join('');
    }

    function setPresetChips() {
      document.querySelectorAll('#preset-row [data-preset]').forEach((button) => {
        button.classList.toggle('active', button.dataset.preset === state.preset);
      });
      const custom = state.preset === 'custom';
      const startField = $('custom-start-field');
      const endField = $('custom-end-field');
      if (startField) startField.hidden = !custom;
      if (endField) endField.hidden = !custom;
    }

    function statCard(label, value, hint) {
      return '<div class="stat-card"><span class="stat-label">' + esc(label) + '</span>' +
        '<strong class="stat-value">' + esc(value) + '</strong>' +
        (hint ? '<span class="stat-hint">' + esc(hint) + '</span>' : '') + '</div>';
    }

    function renderStats(d) {
      const wrap = $('analytics-stats');
      if (!wrap) return;
      wrap.innerHTML =
        statCard('Net sales', money(d.sales), d.billCount + ' bill(s) · cancelled bills excluded') +
        statCard('Average bill', money(d.average), d.itemCount + ' item(s) sold') +
        statCard('Discounts', money(d.discount), 'Given on completed bills') +
        statCard('Tax collected', money(d.tax), 'GST / tax on completed bills') +
        statCard('Refunds', money(d.refund), d.voidCount + ' cancelled bill(s)') +
        statCard('Unbilled orders', money(d.unbilledValue), d.unbilledCount + ' held/saved · not revenue');
    }

    function renderTrend(d) {
      const wrap = $('sales-trend-container');
      if (!wrap) return;
      const buckets = {};
      const spanDays = Math.max(1, Math.round((d.range.end - d.range.start) / 86400000));
      const monthly = spanDays > 62;
      d.bills.forEach((bill) => {
        const date = new Date(bill.created_at);
        const key = monthly
          ? date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
          : isoDate(date);
        if (!buckets[key]) buckets[key] = 0;
        buckets[key] += Number(bill.total_amount) || 0;
      });

      const keys = [];
      if (monthly) {
        let cursor = startOfMonth(d.range.start);
        const last = startOfMonth(new Date(d.range.end - 1));
        while (cursor <= last) {
          keys.push(cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0'));
          cursor = addMonths(cursor, 1);
        }
      } else {
        let cursor = startOfDay(d.range.start);
        const last = startOfDay(new Date(d.range.end - 1));
        while (cursor <= last) {
          keys.push(isoDate(cursor));
          cursor = addDays(cursor, 1);
        }
      }
      const values = keys.map((key) => buckets[key] || 0);
      const max = Math.max.apply(null, values.concat([1]));
      const note = $('trend-note');
      if (note) note.textContent = monthly ? 'By month' : 'By day';

      if (!d.bills.length) {
        wrap.innerHTML = empty('No completed bills in this period.');
        return;
      }
      wrap.innerHTML = lineChart(keys.map((key, i) => {
        const label = monthly
          ? new Date(key + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
          : shortDate(key + 'T00:00:00');
        return { label, value: values[i], title: label + ': ' + money(values[i]) };
      }), {
        ariaLabel: 'Sales trend, ' + (monthly ? 'by month' : 'by day'),
        footer: '<span>Highest ' + (monthly ? 'month' : 'day') + ': <strong>' + money(max) + '</strong></span>' +
          '<span>Total: <strong>' + money(d.sales) + '</strong></span>'
      });
    }

    function renderPayments(d) {
      const wrap = $('payment-container');
      if (!wrap) return;
      const note = $('split-note');
      if (note) note.textContent = 'Split payments are allocated per method';
      wrap.innerHTML = donutChart(d.payments.map((row) => ({
        label: paymentLabel(row.method),
        value: row.amount,
        display: money(row.amount),
        note: row.count + ' payment(s)'
      })), {
        centerLabel: 'Collected',
        centerValue: shortMoney(d.payments.reduce((sum, row) => sum + (Number(row.amount) || 0), 0)),
        ariaLabel: 'Payment method share',
        emptyMessage: 'No payments in this period.'
      });
    }

    function renderOrderTypes(d) {
      const wrap = $('order-type-container');
      if (!wrap) return;
      const total = d.orderTypes.reduce((sum, row) => sum + row.count, 0);
      if (!total) {
        wrap.innerHTML = empty('No completed bills in this period.');
        return;
      }
      wrap.innerHTML = donutChart(d.orderTypes.map((row) => ({
        label: row.label,
        value: row.amount,
        display: money(row.amount),
        note: row.count + ' bill(s)'
      })), {
        centerLabel: 'Bills · ' + total,
        centerValue: shortMoney(d.sales),
        ariaLabel: 'Dine-in versus takeaway share'
      });
    }

    function renderProducts(d) {
      const wrap = $('top-products-container');
      if (wrap) {
        wrap.innerHTML = barList(d.products.slice(0, 8).map((row) => ({
          label: row.name, value: row.revenue, note: row.qty + ' sold'
        })), { emptyMessage: 'No item sales in this period.' });
      }
      const category = $('category-container');
      if (category) {
        category.innerHTML = columnChart(d.categories.slice(0, 10).map((row) => ({
          label: row.name, value: row.revenue
        })), { emptyMessage: 'No category sales in this period.', ariaLabel: 'Sales by category bar chart' });
      }
    }

    function renderOrders(d) {
      const wrap = $('orders-summary-container');
      if (!wrap) return;
      const statusBar = stackedBar([
        { label: 'New', value: d.kots.new },
        { label: 'Preparing', value: d.kots.preparing },
        { label: 'Ready', value: d.kots.ready }
      ], { emptyMessage: 'No open kitchen tickets.' });
      wrap.innerHTML = '<div class="split-summary">' +
        '<div class="split-row"><span>Orders created</span><strong>' + d.orders.total + '</strong></div>' +
        '<div class="split-row"><span>Finalized with a bill</span><strong>' + d.orders.billed + '</strong></div>' +
        '<div class="split-row"><span>Held / saved (not revenue)</span><strong>' + d.orders.open + '</strong></div>' +
        '<div class="split-row"><span>Value of unbilled orders</span><strong>' + money(d.orders.openValue) + '</strong></div>' +
        '<div class="split-row"><span>Kitchen tickets (KOT)</span><strong>' + d.kots.total + '</strong></div>' +
        '<div class="split-row"><span>Items sent to kitchen</span><strong>' + d.kots.items + '</strong></div>' +
        '</div>' +
        '<h3 class="chart-subtitle">Kitchen ticket status</h3>' + statusBar;
    }

    function renderVoids(d) {
      const wrap = $('voids-container');
      if (!wrap) return;
      const voided = d.voided;
      if (!voided.length) {
        wrap.innerHTML = empty('No cancelled bills in this period.');
        return;
      }
      const refunds = voided.reduce((sum, bill) => sum + (Number(bill.refund_amount) || 0), 0);
      wrap.innerHTML = '<p class="text-muted">' + voided.length + ' cancelled bill(s) · ' +
        money(voided.reduce((sum, bill) => sum + (Number(bill.total_amount) || 0), 0)) +
        ' removed from revenue · ' + money(refunds) + ' refunded.</p>' +
        table(['Bill', 'Cancelled', 'Amount', 'Refund', 'Reason'], voided.slice(0, 30).map((bill) =>
          '<tr><td><strong>#' + esc(bill.bill_no || '') + '</strong></td>' +
          '<td>' + dateTime(bill.voided_at) + '</td>' +
          '<td>' + money(bill.total_amount) + '</td>' +
          '<td>' + money(bill.refund_amount) + '</td>' +
          '<td>' + esc(bill.void_reason || 'No reason recorded') + '</td></tr>'));
    }

    function renderPeakHours(d) {
      const wrap = $('peak-hours-container');
      if (!wrap) return;
      const extras = state.extras || {};
      const hours = Array.isArray(extras.peak_hours) && extras.peak_hours.length
        ? extras.peak_hours
        : null;
      const slots = [];
      const hourTotals = {};
      if (hours) {
        hours.forEach((row) => {
          const hour = Number(row.hour) || 0;
          if (!hourTotals[hour]) hourTotals[hour] = { orders: 0, sales: 0 };
          hourTotals[hour].orders += Number(row.orders) || 0;
          hourTotals[hour].sales += Number(row.sales) || 0;
        });
      } else {
        d.bills.forEach((bill) => {
          const hour = new Date(bill.created_at).getHours();
          if (!hourTotals[hour]) hourTotals[hour] = { orders: 0, sales: 0 };
          hourTotals[hour].orders += 1;
          hourTotals[hour].sales += Number(bill.total_amount) || 0;
        });
      }
      for (let h = 0; h < 24; h += 2) {
        const a = hourTotals[h] || { orders: 0, sales: 0 };
        const b = hourTotals[h + 1] || { orders: 0, sales: 0 };
        slots.push({ hour: h, orders: a.orders + b.orders, sales: a.sales + b.sales });
      }
      if (!slots.some((slot) => slot.orders)) {
        wrap.innerHTML = empty('No completed bills in this period.');
        return;
      }
      const max = Math.max.apply(null, slots.map((slot) => slot.orders).concat([1]));
      const label = (h) => {
        const text = (value) => {
          const v = value % 24;
          const suffix = v >= 12 ? 'PM' : 'AM';
          return (v % 12 || 12) + suffix;
        };
        return text(h) + '–' + text(h + 2);
      };
      const best = slots.slice().sort((a, b) => b.orders - a.orders)[0];
      wrap.innerHTML = '<div class="peak-chart">' + slots.map((slot) => {
        const height = slot.orders ? Math.max(6, Math.round((slot.orders / max) * 130)) : 2;
        return '<div class="peak-col" title="' + esc(label(slot.hour) + ': ' + slot.orders + ' bill(s), ' + money(slot.sales)) + '">' +
          '<strong>' + (slot.orders || '') + '</strong>' +
          '<div class="peak-bar" style="height:' + height + 'px"></div>' +
          '<span>' + esc(label(slot.hour).replace('AM', '').replace('PM', '')) + '</span></div>';
      }).join('') + '</div>' +
        '<p class="text-muted mt-2">Busiest: <strong>' + esc(label(best.hour)) +
        '</strong> with ' + best.orders + ' bill(s).</p>';
    }

    function renderAov(d) {
      const wrap = $('aov-container');
      if (!wrap) return;
      const extras = state.extras || {};
      const orders = Number(extras.orders != null ? extras.orders : d.billCount) || 0;
      const sales = Number(extras.net_sales != null ? extras.net_sales : d.sales) || 0;
      const aov = orders ? sales / orders : 0;
      wrap.innerHTML = '<div class="split-summary">' +
        '<div class="split-row"><span>Net finalized sales</span><strong>' + money(sales) + '</strong></div>' +
        '<div class="split-row"><span>Eligible finalized orders</span><strong>' + orders + '</strong></div>' +
        '<div class="split-total"><span>Average order value</span><span>' + money(aov) + '</span></div>' +
        '</div><p class="text-muted mt-2">Cancelled bills and unbilled orders are excluded. Split payments count once per order.</p>';
    }

    function renderLeastProducts(d) {
      const wrap = $('least-products-container');
      if (!wrap) return;
      const extras = state.extras || {};
      let rows = Array.isArray(extras.least_products) ? extras.least_products : null;
      if (!rows) {
        const map = {};
        (d.items || []).forEach((item) => {
          const key = item.product_id || item.product_name || 'unknown';
          if (!map[key]) map[key] = { name: item.product_name || 'Item', qty: 0, revenue: 0 };
          map[key].qty += Number(item.quantity) || 0;
          map[key].revenue += Number(item.total) || 0;
        });
        (d.products || []).forEach((product) => {
          if (!map[product.id]) map[product.id] = { name: product.name, qty: 0, revenue: 0 };
        });
        rows = Object.values(map).sort((a, b) => a.qty - b.qty || a.revenue - b.revenue);
      }
      if (!rows.length) {
        wrap.innerHTML = empty('No product sales in this period.');
        return;
      }
      wrap.innerHTML = '<table class="least-table"><thead><tr><th>Product</th><th>Qty sold</th><th>Sales</th></tr></thead><tbody>' +
        rows.slice(0, 12).map((row) => '<tr' + (Number(row.qty) === 0 ? ' class="zero"' : '') + '>' +
          '<td>' + esc(row.name) + '</td>' +
          '<td>' + (Number(row.qty) || 0) + (Number(row.qty) === 0 ? ' <span class="badge">no sales</span>' : '') + '</td>' +
          '<td>' + money(row.revenue) + '</td></tr>').join('') +
        '</tbody></table>';
    }

    async function load() {
      if (state.loading) return;
      const range = presetRange(state.preset);
      state.range = range;
      state.loading = true;
      formError('analytics-error', '');
      const label = $('analytics-range-label');
      if (label) label.textContent = rangeLabel(range);
      ['analytics-stats', 'sales-trend-container', 'payment-container', 'order-type-container',
        'top-products-container', 'category-container', 'orders-summary-container', 'voids-container',
        'peak-hours-container', 'aov-container', 'least-products-container']
        .forEach((id) => {
          const el = $(id);
          if (el) el.innerHTML = empty('Loading…');
        });

      try {
        const bills = await window.db.getBillsForRange(range.start.toISOString(), range.end.toISOString());
        state.bills = bills;
        const active = bills.filter((bill) => !bill.voided_at);
        const ids = active.map((bill) => bill.id);

        const [payments, items, orders, kots, products, categories] = await Promise.all([
          window.db.getPaymentsForBills(ids).catch(() => []),
          window.db.getBillItemsForBills(ids).catch(() => []),
          window.db.getOrdersForRange(range.start.toISOString(), range.end.toISOString()).catch(() => []),
          window.db.getKotsForRange(range.start.toISOString(), range.end.toISOString()).catch(() => []),
          window.db.getProducts(true).catch(() => []),
          window.db.getCategories().catch(() => [])
        ]);

        // Server-side aggregates: peak hours, least sellers and AOV without
        // downloading every item row into the browser. Supabase builders are
        // thenables, not Promises, so they must be awaited inside try/catch.
        let extrasResult = { data: null };
        try {
          extrasResult = await client().rpc('analytics_extras', {
            p_start: range.start.toISOString(),
            p_end: range.end.toISOString()
          });
        } catch (_) {}
        state.extras = extrasResult && extrasResult.data ? extrasResult.data : null;

        const categoryById = {};
        categories.forEach((category) => { categoryById[category.id] = category.name; });
        const productById = {};
        products.forEach((product) => { productById[product.id] = product; });

        const sales = active.reduce((sum, bill) => sum + (Number(bill.total_amount) || 0), 0);
        const tax = active.reduce((sum, bill) => sum + (Number(bill.tax_amount) || 0), 0);
        const discount = active.reduce((sum, bill) => sum + (Number(bill.discount_amount) || 0), 0);
        const itemCount = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

        // Payments are the source of truth for method allocation. A split bill
        // writes one row per method, so methods always add up to the bill total
        // and are never double-counted.
        const methodTotals = {};
        payments.forEach((payment) => {
          const method = payment.method || 'other';
          if (!methodTotals[method]) methodTotals[method] = { method, amount: 0, count: 0 };
          methodTotals[method].amount += Number(payment.amount) || 0;
          methodTotals[method].count += 1;
        });

        const orderTypeMap = { dine_in: { label: 'Dine-in', count: 0, amount: 0 }, takeaway: { label: 'Takeaway', count: 0, amount: 0 } };
        active.forEach((bill) => {
          const key = bill.order_type === 'takeaway' ? 'takeaway' : 'dine_in';
          orderTypeMap[key].count += 1;
          orderTypeMap[key].amount += Number(bill.total_amount) || 0;
        });

        const productMap = {};
        const categoryMap = {};
        items.forEach((item) => {
          const key = item.product_id || item.product_name || 'unknown';
          if (!productMap[key]) productMap[key] = { name: item.product_name || 'Item', qty: 0, revenue: 0 };
          productMap[key].qty += Number(item.quantity) || 0;
          productMap[key].revenue += Number(item.total) || 0;

          const product = item.product_id ? productById[item.product_id] : null;
          const categoryName = (product && categoryById[product.category_id]) || 'Uncategorised';
          if (!categoryMap[categoryName]) categoryMap[categoryName] = { name: categoryName, qty: 0, revenue: 0 };
          categoryMap[categoryName].qty += Number(item.quantity) || 0;
          categoryMap[categoryName].revenue += Number(item.total) || 0;
        });

        const openOrders = orders.filter((order) => !order.bill_id && order.status !== 'billed');
        const voided = bills.filter((bill) => bill.voided_at);
        const kotItemCount = kots.reduce((sum, kot) => sum + (kot.items || [])
          .reduce((inner, item) => inner + (Number(item.quantity || item.qty) || 0), 0), 0);

        state.data = {
          range,
          bills: active,
          billCount: active.length,
          sales: round2(sales),
          tax: round2(tax),
          discount: round2(discount),
          average: active.length ? round2(sales / active.length) : 0,
          itemCount,
          items,
          products,
          refund: round2(voided.reduce((sum, bill) => sum + (Number(bill.refund_amount) || 0), 0)),
          voidCount: voided.length,
          voided,
          unbilledCount: openOrders.length,
          unbilledValue: round2(openOrders.reduce((sum, order) => sum + (Number(order.total_amount) || 0), 0)),
          payments: Object.values(methodTotals).sort((a, b) => b.amount - a.amount),
          orderTypes: Object.values(orderTypeMap),
          products: Object.values(productMap).sort((a, b) => b.revenue - a.revenue),
          categories: Object.values(categoryMap).sort((a, b) => b.revenue - a.revenue),
          orders: {
            total: orders.length,
            billed: orders.length - openOrders.length,
            open: openOrders.length,
            openValue: openOrders.reduce((sum, order) => sum + (Number(order.total_amount) || 0), 0)
          },
          kots: {
            total: kots.length,
            items: kotItemCount,
            new: kots.filter((k) => k.status === 'new').length,
            preparing: kots.filter((k) => k.status === 'preparing').length,
            ready: kots.filter((k) => k.status === 'ready').length
          }
        };

        renderStats(state.data);
        renderTrend(state.data);
        renderPayments(state.data);
        renderOrderTypes(state.data);
        renderProducts(state.data);
        renderOrders(state.data);
        renderVoids(state.data);
        renderPeakHours(state.data);
        renderAov(state.data);
        renderLeastProducts(state.data);
      } catch (error) {
        formError('analytics-error', 'Could not load analytics: ' + (error.message || 'unknown error'));
      } finally {
        state.loading = false;
      }
    }

    function exportCsv() {
      if (!state.data) return;
      const header = ['Bill No', 'Date', 'Customer', 'Phone', 'Order type', 'Table', 'Subtotal', 'Tax', 'Discount', 'Total', 'Payment', 'Status', 'Void reason'];
      const lines = state.bills.map((bill) => [
        bill.bill_no,
        dateTime(bill.created_at),
        bill.customer_name || 'Walk-in',
        bill.customer_phone || '',
        orderTypeText(bill.order_type),
        bill.table_no || '',
        bill.subtotal,
        bill.tax_amount,
        bill.discount_amount,
        bill.total_amount,
        paymentLabel(bill.payment_method),
        bill.voided_at ? 'Cancelled' : 'Active',
        bill.void_reason || ''
      ]);
      const csv = [header].concat(lines).map((row) => row.map((value) => {
        const text = String(value == null ? '' : value);
        return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      }).join(',')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'narius-sales-' + isoDate(state.range.start) + '-to-' + isoDate(new Date(state.range.end - 1)) + '.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    }

    function exportXlsx() {
      if (!state.data) return;
      const range = state.range;
      const base = 'narius-sales-' + isoDate(range.start) + '-to-' + isoDate(new Date(range.end - 1));
      const salesRows = [['Bill No', 'Date', 'Customer', 'Phone', 'Order type', 'Table', 'Subtotal', 'Tax', 'Discount', 'Total', 'Payment', 'Status', 'Void reason']];
      state.bills.forEach((bill) => {
        salesRows.push([
          bill.bill_no, dateTime(bill.created_at), bill.customer_name || 'Walk-in', bill.customer_phone || '',
          orderTypeText(bill.order_type), bill.table_no || '', Number(bill.subtotal) || 0,
          Number(bill.tax_amount) || 0, Number(bill.discount_amount) || 0, Number(bill.total_amount) || 0,
          paymentLabel(bill.payment_method), bill.voided_at ? 'Cancelled' : 'Active', bill.void_reason || ''
        ]);
      });
      const paymentRows = [['Method', 'Amount', 'Payments']];
      state.data.payments.forEach((row) => paymentRows.push([paymentLabel(row.method), Number(row.amount) || 0, row.count || 0]));
      const productRows = [['Product', 'Quantity sold', 'Sales']];
      state.data.products.forEach((row) => productRows.push([row.name, Number(row.qty) || 0, Number(row.revenue) || 0]));
      const leastRows = [['Product', 'Quantity sold', 'Sales', 'Zero sales']];
      ((state.extras && state.extras.least_products) || []).forEach((row) =>
        leastRows.push([row.name, Number(row.qty) || 0, Number(row.revenue) || 0, Number(row.qty) === 0 ? 'Yes' : 'No']));
      const peakRows = [['Hour', 'Bills', 'Sales']];
      ((state.extras && state.extras.peak_hours) || []).forEach((row) =>
        peakRows.push([String(row.hour).padStart(2, '0') + ':00', Number(row.orders) || 0, Number(row.sales) || 0]));
      try {
        const kind = window.NariusExport.downloadXlsx(base, [
          { name: 'Sales', rows: salesRows, widths: [9, 20, 22, 14, 12, 8, 11, 10, 11, 12, 12, 11, 24] },
          { name: 'Payments', rows: paymentRows, widths: [14, 12, 10] },
          { name: 'Products', rows: productRows, widths: [30, 14, 12] },
          { name: 'Peak hours', rows: peakRows, widths: [10, 9, 12] },
          { name: 'Least sellers', rows: leastRows, widths: [30, 14, 12, 10] }
        ]);
        toast(kind === 'csv' ? 'Excel library unavailable - CSV downloaded instead.' : 'Excel workbook downloaded.', 'success');
      } catch (error) {
        toast('Export failed: ' + error.message, 'error');
      }
    }

    document.querySelectorAll('#preset-row [data-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        state.preset = button.dataset.preset;
        if (state.preset === 'custom') {
          const start = $('analytics-start');
          const end = $('analytics-end');
          if (start && !start.value) start.value = isoDate(startOfMonth(today));
          if (end && !end.value) end.value = isoDate(today);
        }
        setPresetChips();
        load();
      });
    });

    $('month-select')?.addEventListener('change', (event) => {
      const value = event.target.value;
      if (!value) return;
      const parts = value.split('-');
      const start = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
      const end = addMonths(start, 1);
      state.preset = 'custom';
      if ($('analytics-start')) $('analytics-start').value = isoDate(start);
      if ($('analytics-end')) $('analytics-end').value = isoDate(new Date(end - 86400000));
      setPresetChips();
      load();
    });

    $('analytics-apply')?.addEventListener('click', () => {
      if (state.preset === 'custom') {
        const start = $('analytics-start')?.value;
        const end = $('analytics-end')?.value;
        if (!start || !end) return formError('analytics-error', 'Choose both a start and end date.');
        if (new Date(start) > new Date(end)) return formError('analytics-error', 'The start date must be before the end date.');
      }
      load();
    });

    $('analytics-export')?.addEventListener('click', exportCsv);
    $('analytics-export-xlsx')?.addEventListener('click', exportXlsx);

    populateMonths();
    if ($('analytics-start')) $('analytics-start').value = isoDate(startOfMonth(today));
    if ($('analytics-end')) $('analytics-end').value = isoDate(today);
    setPresetChips();
    await load();
  }

  // ----------------------------------------------------------------- backup

  async function collectBackup() {
    const [bills, customers, products, expenses, payments, profile, categories, variants, addons, addonOptions, productAddons, orders, kots, audits, billSequences, orderSequences, kotSequences, tokenSequences] = await Promise.all([
      window.db.getBills(),
      window.db.getCustomers(),
      window.db.getProducts(true),
      window.db.getExpenses(),
      fetchAll('payments'),
      window.db.getBusinessProfile().catch(() => null),
      window.db.getCategories().catch(() => []),
      fetchAll('product_variants').catch(() => []),
      window.db.getAddons().catch(() => []),
      fetchAll('addon_options').catch(() => []),
      fetchAll('product_addons').catch(() => []),
      fetchAll('orders').catch(() => []),
      fetchAll('kots').catch(() => []),
      fetchAll('bill_audits').catch(() => []),
      fetchAll('bill_sequences').catch(() => []),
      fetchAll('order_sequences').catch(() => []),
      fetchAll('kot_sequences').catch(() => []),
      fetchAll('token_sequences').catch(() => [])
    ]);
    const [items, itemAddons] = await Promise.all([
      fetchAll('bill_items'),
      fetchAll('bill_item_addons').catch(() => [])
    ]);
    return {
      schema_version: 2,
      exported_at: new Date().toISOString(),
      profile, bills, items, item_addons: itemAddons, payments, customers, products, categories,
      variants, addons, addon_options: addonOptions, product_addons: productAddons, expenses,
      orders, kots, audits, sequences: {
        bill: billSequences, order: orderSequences, kot: kotSequences, token: tokenSequences
      }
    };
  }

  function downloadJson(data, name) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function backupPage() {
    const counts = $('backup-counts');
    const AUTO_KEY = 'narius_auto_backup';

    const gather = async () => collectBackup();

    function renderCounts(data) {
      if (!counts) return;
      counts.innerHTML =
        '<div class="split-summary">' +
        '<div class="split-row"><span>Bills</span><strong>' + data.bills.length + '</strong></div>' +
        '<div class="split-row"><span>Bill items</span><strong>' + data.items.length + '</strong></div>' +
        '<div class="split-row"><span>Customers</span><strong>' + data.customers.length + '</strong></div>' +
        '<div class="split-row"><span>Products</span><strong>' + data.products.length + '</strong></div>' +
        '<div class="split-row"><span>Payments</span><strong>' + data.payments.length + '</strong></div>' +
        '<div class="split-row"><span>Expenses</span><strong>' + data.expenses.length + '</strong></div>' +
        '<div class="split-row"><span>Orders / KOT</span><strong>' + data.orders.length + ' / ' + data.kots.length + '</strong></div>' +
        '</div>';
    }

    try {
      const data = await gather();
      renderCounts(data);
    } catch (error) {
      if (counts) counts.innerHTML = empty('Could not read data: ' + error.message);
    }

    $('export-data')?.addEventListener('click', async () => {
      try {
        const data = await gather();
        downloadJson(data, 'narius-backup-' + new Date().toISOString().slice(0, 10) + '.json');
        toast('Backup downloaded.', 'success');
      } catch (error) {
        toast('Export failed: ' + error.message, 'error');
      }
    });

    $('export-xlsx-all')?.addEventListener('click', async () => {
      try {
        const data = await gather();
        const sales = [['Bill No', 'Date', 'Customer', 'Phone', 'Order type', 'Table', 'Subtotal', 'Tax', 'Discount', 'Total', 'Payment', 'Status']];
        data.bills.forEach((bill) => sales.push([
          bill.bill_no, dateTime(bill.created_at), bill.customer_name || 'Walk-in', bill.customer_phone || '',
          orderTypeText(bill.order_type), bill.table_no || '', Number(bill.subtotal) || 0,
          Number(bill.tax_amount) || 0, Number(bill.discount_amount) || 0, Number(bill.total_amount) || 0,
          paymentLabel(bill.payment_method), bill.voided_at ? 'Cancelled' : 'Active'
        ]));
        const customers = [['Name', 'Phone', 'Email', 'Address', 'GSTIN', 'Total purchases', 'Outstanding']];
        data.customers.forEach((row) => customers.push([
          row.name || '', row.phone || '', row.email || '', row.address || '', row.gst_number || '',
          Number(row.total_purchases) || 0, Number(row.outstanding_balance) || 0
        ]));
        const categoryNames = {};
        (data.categories || []).forEach((row) => { categoryNames[row.id] = row.name; });
        const products = [['Product', 'Category', 'Price', 'GST %', 'Stock', 'Active']];
        data.products.forEach((row) => products.push([
          row.name || '', categoryNames[row.category_id] || '', Number(row.selling_price) || 0,
          Number(row.gst_rate) || 0, Number(row.stock_quantity) || 0, row.is_active === false ? 'No' : 'Yes'
        ]));
        const expenses = [['Date', 'Category', 'Description', 'Amount']];
        data.expenses.forEach((row) => expenses.push([
          row.expense_date || row.created_at || '', row.category || '', row.description || '', Number(row.amount) || 0
        ]));
        const payments = [['Bill No', 'Method', 'Amount', 'Paid at']];
        const billById = {};
        data.bills.forEach((bill) => { billById[bill.id] = bill; });
        data.payments.forEach((row) => payments.push([
          (billById[row.bill_id] && billById[row.bill_id].bill_no) || '', paymentLabel(row.method),
          Number(row.amount) || 0, row.paid_at || row.created_at || ''
        ]));
        window.NariusExport.downloadXlsx('narius-export-' + window.NariusExport.stamp(), [
          { name: 'Sales', rows: sales, widths: [9, 20, 22, 14, 12, 8, 11, 10, 11, 12, 12, 11] },
          { name: 'Customers', rows: customers, widths: [24, 14, 24, 30, 16, 14, 12] },
          { name: 'Products', rows: products, widths: [30, 18, 12, 9, 10, 8] },
          { name: 'Expenses', rows: expenses, widths: [12, 18, 34, 12] },
          { name: 'Payments', rows: payments, widths: [9, 14, 12, 20] }
        ]);
        toast('Excel workbook downloaded.', 'success');
      } catch (error) {
        toast('Excel export failed: ' + error.message, 'error');
      }
    });

    // ------------------------------------------------- automatic backup
    const readAuto = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem(AUTO_KEY) || '{}');
        return { enabled: parsed.enabled === true, last: Number(parsed.last) || 0 };
      } catch (_) {
        return { enabled: false, last: 0 };
      }
    };
    const writeAuto = (value) => {
      try { localStorage.setItem(AUTO_KEY, JSON.stringify(value)); } catch (_) {}
    };
    const auto = readAuto();
    const autoInput = $('auto-backup-input');
    const autoNote = $('auto-backup-note');
    if (autoInput) autoInput.checked = auto.enabled;
    const noteText = () => {
      if (!autoNote) return;
      autoNote.textContent = auto.enabled
        ? (auto.last ? 'Last automatic backup ' + dateTime(auto.last) : 'Enabled · runs when this page opens')
        : 'Off';
    };
    noteText();
    autoInput?.addEventListener('change', () => {
      auto.enabled = autoInput.checked;
      writeAuto(auto);
      noteText();
      toast(auto.enabled ? 'Automatic daily backup enabled.' : 'Automatic backup disabled.', 'success');
    });
    if (auto.enabled && Date.now() - auto.last > 24 * 60 * 60 * 1000) {
      setTimeout(async () => {
        try {
          const data = await gather();
          downloadJson(data, 'narius-auto-backup-' + new Date().toISOString().slice(0, 10) + '.json');
          auto.last = Date.now();
          writeAuto(auto);
          noteText();
          toast('Automatic daily backup downloaded.', 'success');
        } catch (error) {
          toast('Automatic backup failed: ' + error.message, 'error');
        }
      }, 900);
    }

    // -------------------------------------------------------- restore
    let pendingRestore = null;
    const fileInput = $('restore-file');
    const summary = $('restore-summary');
    const restoreBtn = $('restore-btn');

    const validateBackup = (data) => {
      if (!data || typeof data !== 'object') throw new Error('This file is not a NARIUS backup.');
      const required = ['bills', 'items', 'customers', 'products'];
      required.forEach((key) => {
        if (!Array.isArray(data[key])) throw new Error('The backup is missing the "' + key + '" records.');
      });
      if (!data.exported_at && !data.schema_version) {
        throw new Error('The backup has no export date. Choose a file created by NARIUS.');
      }
      return data;
    };

    // Columns removed from the live schema. Older backups may still contain
    // them, so strip them before upserting instead of failing the restore.
    const removedFields = {
      products: ['category', 'image_url'],
      business_profiles: ['invoice_template', 'primary_color', 'kot_mode'],
      bills: ['offline_id']
    };

    const restoreTable = async (table, rows, conflict) => {
      if (!Array.isArray(rows) || !rows.length) return 0;
      const drop = removedFields[table];
      if (drop) {
        rows = rows.map((row) => {
          const copy = { ...row };
          drop.forEach((key) => delete copy[key]);
          return copy;
        });
      }
      let written = 0;
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        const query = client().from(table).upsert(chunk, conflict ? { onConflict: conflict } : undefined);
        const { error } = await query;
        if (error) throw new Error(table + ': ' + error.message);
        written += chunk.length;
      }
      return written;
    };

    const restoreBackup = async (data) => {
      // Protect current data first.
      const safety = await gather();
      downloadJson(safety, 'narius-pre-restore-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json');

      const results = {};
      const sequences = data.sequences || {};
      const order = [
        ['categories', data.categories, 'id'],
        ['products', data.products, 'id'],
        ['product_variants', data.variants, 'id'],
        ['addons', data.addons, 'id'],
        ['addon_options', data.addon_options, 'id'],
        ['product_addons', data.product_addons, 'id'],
        ['customers', data.customers, 'id'],
        ['orders', data.orders, 'id'],
        ['kots', data.kots, 'id'],
        ['bills', data.bills, 'id'],
        ['bill_items', data.items, 'id'],
        ['bill_item_addons', data.item_addons || data.bill_item_addons, 'id'],
        ['payments', data.payments, 'id'],
        ['expenses', data.expenses, 'id'],
        ['bill_audits', data.audits, 'id'],
        ['bill_sequences', sequences.bill, 'user_id'],
        ['order_sequences', sequences.order, 'user_id'],
        ['kot_sequences', sequences.kot, 'user_id'],
        ['token_sequences', sequences.token, 'user_id,business_date']
      ];
      if (data.profile) order.unshift(['business_profiles', [data.profile], 'id']);

      const errors = [];
      for (const [table, rows, conflict] of order) {
        try {
          results[table] = await restoreTable(table, rows, conflict);
        } catch (error) {
          errors.push(error.message);
        }
      }

      // Re-align numbering after a merge so new bills cannot collide.
      try { await client().rpc('sync_business_sequences'); } catch (_) {}

      return { results, errors };
    };

    fileInput?.addEventListener('change', async () => {
      pendingRestore = null;
      formError('restore-error', '');
      if (restoreBtn) restoreBtn.disabled = true;
      if (summary) summary.textContent = '';
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = validateBackup(JSON.parse(text));
        pendingRestore = data;
        if (summary) {
          summary.textContent = 'Valid backup · ' + data.bills.length + ' bills · ' + data.items.length +
            ' items · ' + data.customers.length + ' customers · ' + data.products.length + ' products' +
            (data.exported_at ? ' · exported ' + dateTime(data.exported_at) : '');
        }
        if (restoreBtn) restoreBtn.disabled = false;
      } catch (error) {
        formError('restore-error', error.message);
      }
    });

    restoreBtn?.addEventListener('click', async () => {
      if (!pendingRestore) return;
      const phrase = await promptAction({
        title: 'Restore backup',
        message: 'This merges the backup into the current database and downloads a safety copy first. Type RESTORE to continue.',
        label: 'Confirmation',
        placeholder: 'RESTORE',
        confirmLabel: 'Restore',
        maxlength: 20
      });
      if (phrase !== 'RESTORE') return toast('Restore cancelled.', 'info');
      restoreBtn.disabled = true;
      restoreBtn.textContent = 'Restoring…';
      try {
        const { results, errors } = await restoreBackup(pendingRestore);
        const written = Object.keys(results).map((key) => results[key] + ' ' + key).join(', ');
        if (errors.length) {
          formError('restore-error', 'Restore finished with issues: ' + errors.join(' · '));
          toast('Restore finished with ' + errors.length + ' issue(s). Check the message.', 'error');
        } else {
          toast('Restore complete: ' + written, 'success');
          formError('restore-error', '');
          if (summary) summary.textContent = 'Restored ' + written + '.';
        }
        const data = await gather();
        renderCounts(data);
      } catch (error) {
        formError('restore-error', 'Restore failed: ' + error.message);
        toast('Restore failed.', 'error');
      } finally {
        restoreBtn.disabled = false;
        restoreBtn.textContent = 'Restore selected backup';
      }
    });

    const pendingEl = $('pending-count');
    if (pendingEl) pendingEl.textContent = String(await window.db.pendingBillCount());

    $('sync-now')?.addEventListener('click', async () => {
      const result = await window.db.syncOfflineData();
      toast(result.synced ? result.synced + ' bill(s) synced.' : 'Nothing to sync.', 'success');
      if (pendingEl) pendingEl.textContent = String(await window.db.pendingBillCount());
    });
  }

  // --------------------------------------------------------------- settings

  function openModal(html, options) {
    const root = $('modal-root');
    if (!root) return;
    root.innerHTML = '<div class="modal-backdrop" data-modal-close></div>' +
      '<div class="modal-card" role="dialog" aria-modal="true">' + html + '</div>';
    root.hidden = false;
    document.body.classList.add('modal-open');
    root.querySelectorAll('[data-modal-close]').forEach((el) => el.addEventListener('click', closeModal));
    if (options && typeof options.after === 'function') options.after(root);
  }

  function closeModal() {
    const root = $('modal-root');
    if (!root) return;
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  // Promise-based confirm/prompt built on the app's own modal. These replace
  // the browser's native dialogs, which look out of place and block the page.
  function confirmAction(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(value);
      };
      openModal(
        '<div class="modal-head"><div><h2>' + esc(opts.title || 'Please confirm') + '</h2>' +
        (opts.message ? '<p>' + esc(opts.message) + '</p>' : '') + '</div></div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" id="confirm-cancel">' +
        esc(opts.cancelLabel || 'Cancel') + '</button>' +
        '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" id="confirm-ok">' +
        esc(opts.confirmLabel || 'Confirm') + '</button></div>',
        {
          after: (root) => {
            root.querySelector('.modal-backdrop')?.addEventListener('click', () => finish(false));
            root.querySelector('#confirm-cancel')?.addEventListener('click', () => finish(false));
            root.querySelector('#confirm-ok')?.addEventListener('click', () => finish(true));
            root.querySelector('#confirm-ok')?.focus();
          }
        }
      );
    });
  }

  function promptAction(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(value);
      };
      openModal(
        '<div class="modal-head"><div><h2>' + esc(opts.title || 'Enter a value') + '</h2>' +
        (opts.message ? '<p>' + esc(opts.message) + '</p>' : '') + '</div></div>' +
        '<div class="field"><label for="prompt-value">' + esc(opts.label || 'Value') + '</label>' +
        '<input type="text" id="prompt-value" maxlength="' + (Number(opts.maxlength) || 120) + '"' +
        ' value="' + esc(opts.value || '') + '" placeholder="' + esc(opts.placeholder || '') + '"></div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" id="prompt-cancel">Cancel</button>' +
        '<button type="button" class="btn btn-primary" id="prompt-ok">' + esc(opts.confirmLabel || 'Save') + '</button></div>',
        {
          after: (root) => {
            const input = root.querySelector('#prompt-value');
            const submit = () => finish(input ? input.value : '');
            root.querySelector('.modal-backdrop')?.addEventListener('click', () => finish(null));
            root.querySelector('#prompt-cancel')?.addEventListener('click', () => finish(null));
            root.querySelector('#prompt-ok')?.addEventListener('click', submit);
            input?.addEventListener('keydown', (event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            });
            input?.focus();
            input?.select();
          }
        }
      );
    });
  }

  async function settingsPage() {
    // ------------------------------------------------------------ sounds
    const soundApi = window.NariusSounds;
    if (soundApi) {
      const sound = soundApi.getSettings();
      if ($('sound-enabled-input')) $('sound-enabled-input').checked = sound.enabled;
      if ($('sound-volume-input')) $('sound-volume-input').value = String(sound.volume);
      if ($('sound-volume-label')) $('sound-volume-label').textContent = Math.round(sound.volume * 100) + '%';
      $('sound-enabled-input')?.addEventListener('change', (event) => {
        soundApi.setEnabled(event.target.checked);
        toast(event.target.checked ? 'POS sounds enabled.' : 'POS sounds muted.', 'success');
      });
      $('sound-volume-input')?.addEventListener('input', (event) => {
        soundApi.setVolume(event.target.value);
        if ($('sound-volume-label')) $('sound-volume-label').textContent = Math.round(Number(event.target.value) * 100) + '%';
      });
      $('test-kot-sound')?.addEventListener('click', () => soundApi.test('kot'));
      $('test-bill-sound')?.addEventListener('click', () => soundApi.test('bill'));
    }

    $('settings-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await window.db.saveBusinessProfile({
          currency: ($('currency-input')?.value || 'INR').trim(),
          tax_name: ($('tax-name-input')?.value || 'GST').trim(),
          default_tax_rate: Number($('tax-rate-input')?.value) || 0,
          tax_mode: $('tax-mode-input')?.value === 'inclusive' ? 'inclusive' : 'exclusive',
          apply_default_tax: Boolean($('apply-default-tax-input')?.checked)
        });
        toast('Settings saved.', 'success');
      } catch (error) {
        toast('Could not save settings: ' + error.message, 'error');
      }
    });

    $('billing-settings-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const menuUrl = ($('cafe-menu-url-input')?.value || '').trim();
        if (menuUrl && !/^https?:\/\//i.test(menuUrl)) {
          return toast('Café URL must start with http:// or https://', 'error');
        }
        await window.db.saveBusinessProfile({
          allow_walkin: $('allow-walkin-input').checked,
          // The secure bill QR is compulsory: the setting can never turn it off.
          show_qr: true,
          receipt_width: $('receipt-width-input').value || '80',
          cafe_menu_url: menuUrl || '',
          qr_caption: ($('qr-caption-input')?.value || '').trim() || 'Scan to view Bill and Menu',
          receipt_printer_label: ($('receipt-printer-input')?.value || '').trim(),
          kot_printer_label: ($('kot-printer-input')?.value || '').trim()
        });
        toast('Billing preferences saved. The new QR caption applies to new bills only.', 'success');
      } catch (error) {
        toast('Could not save preferences: ' + error.message, 'error');
      }
    });

    $('password-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = $('new-password')?.value || '';
      const confirm = $('confirm-password')?.value || '';
      if (password.length < 8) return toast('Use at least 8 characters.', 'error');
      if (password !== confirm) return toast('Passwords do not match.', 'error');

      try {
        const { error } = await client().auth.updateUser({ password });
        if (error) throw error;
        $('password-form').reset();
        toast('Password updated. Use it next time you sign in.', 'success');
      } catch (error) {
        toast('Could not update password: ' + error.message, 'error');
      }
    });

    $('delete-all-btn')?.addEventListener('click', () => {
      openModal(
        '<div class="modal-head"><div><h2>Delete All Business Data</h2><p>This action is permanent.</p></div>' +
        '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
        '<div class="danger-panel">' +
        '<p><strong>The following will be deleted:</strong></p>' +
        '<ul><li>All bills, bill items and payments</li><li>All customers</li><li>All products, categories, variants and add-ons</li><li>All expenses and inventory records</li></ul>' +
        '<p>The admin account, business profile and database structure are kept.</p>' +
        '<p class="danger-strong">This cannot be undone.</p>' +
        '</div>' +
        '<button type="button" class="btn btn-outline btn-block" id="danger-backup">Download a full backup first</button>' +
        '<div class="field mt-2"><label for="delete-confirm-input">Type <strong>DELETE ALL BUSINESS DATA</strong> to confirm</label>' +
        '<input type="text" id="delete-confirm-input" autocomplete="off" spellcheck="false"></div>' +
        '<div class="field"><label for="delete-password">Admin password</label>' +
        '<input type="password" id="delete-password" autocomplete="current-password"></div>' +
        '<p class="form-error" id="delete-error" hidden></p>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>' +
        '<button type="button" class="btn btn-danger" id="delete-confirm-btn">Delete permanently</button></div>',
        {}
      );

      $('danger-backup')?.addEventListener('click', async () => {
        try {
          const data = await collectBackup();
          downloadJson(data, 'narius-backup-before-delete-' + new Date().toISOString().slice(0, 10) + '.json');
          toast('Backup downloaded. Keep it somewhere safe.', 'success');
        } catch (error) {
          toast('Backup failed: ' + error.message, 'error');
        }
      });

      $('delete-confirm-btn')?.addEventListener('click', async () => {
        const phrase = ($('delete-confirm-input')?.value || '').trim();
        const password = $('delete-password')?.value || '';
        formError('delete-error', '');

        if (phrase !== 'DELETE ALL BUSINESS DATA') {
          return formError('delete-error', 'Type the confirmation phrase exactly as shown.');
        }
        if (!password) return formError('delete-error', 'Enter your admin password.');

        const button = $('delete-confirm-btn');
        button.disabled = true;
        button.textContent = 'Deleting…';

        try {
          const { data: userData, error: userError } = await client().auth.getUser();
          if (userError || !userData || !userData.user) throw new Error('Could not verify the signed-in admin.');
          const { error: authError } = await client().auth.signInWithPassword({
            email: userData.user.email,
            password
          });
          if (authError) throw new Error('Password is incorrect.');

          const result = await window.db.deleteAllBusinessData(phrase);
          const deleted = (result && result.deleted) || {};
          closeModal();
          toast('Business data deleted: ' + Object.keys(deleted).map((k) => deleted[k] + ' ' + k).join(', '), 'success');
          setTimeout(() => { location.href = 'dashboard.html'; }, 1600);
        } catch (error) {
          formError('delete-error', error.message || 'Could not delete data.');
          button.disabled = false;
          button.textContent = 'Delete permanently';
        }
      });
    });

    const profile = await window.db.getBusinessProfile().catch(() => null);
    if (!profile) return;
    const fill = (id, value) => {
      const el = $(id);
      if (el && !el.value) el.value = value;
    };
    fill('currency-input', profile.currency || 'INR');
    fill('tax-name-input', profile.tax_name || 'GST');
    fill('tax-rate-input', profile.default_tax_rate ?? 0);
    if ($('tax-mode-input')) $('tax-mode-input').value = profile.tax_mode === 'inclusive' ? 'inclusive' : 'exclusive';
    if ($('apply-default-tax-input')) $('apply-default-tax-input').checked = profile.apply_default_tax === true;
    if ($('receipt-width-input')) $('receipt-width-input').value = String(profile.receipt_width || '80');
    if ($('allow-walkin-input')) $('allow-walkin-input').checked = profile.allow_walkin !== false;
    if ($('show-qr-input')) $('show-qr-input').checked = true;
    fill('cafe-menu-url-input', profile.cafe_menu_url || '');
    fill('qr-caption-input', profile.qr_caption || 'Scan to view Bill and Menu');
    fill('receipt-printer-input', profile.receipt_printer_label || '');
    fill('kot-printer-input', profile.kot_printer_label || '');

    const themeLabel = $('current-theme');
    if (themeLabel) {
      themeLabel.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Dark Mode' : 'Light Mode';
    }
  }

  // -------------------------------------------------------- business profile

  async function businessProfilePage() {
    let profile = null;

    const setLogo = (url) => {
      const preview = $('logo-preview');
      if (!preview) return;
      if (url) {
        preview.innerHTML = '<img src="' + esc(url) + '" alt="Business logo">';
        $('logo-remove').hidden = false;
      } else {
        preview.innerHTML = '<span>No logo</span>';
        $('logo-remove').hidden = true;
      }
    };

    $('logo-input')?.addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const status = $('logo-status');
      try {
        if (status) status.textContent = 'Uploading…';
        const url = await window.db.uploadLogo(file);
        setLogo(url);
        if (profile) profile.business_logo_url = url;
        if (status) status.textContent = 'Logo updated. New bills will use it.';
        toast('Logo uploaded.', 'success');
      } catch (error) {
        if (status) status.textContent = 'PNG, JPG, JPEG or WebP, up to 5 MB.';
        toast('Could not upload logo: ' + error.message, 'error');
      }
    });

    $('logo-remove')?.addEventListener('click', async () => {
      if (!(await confirmAction({
        title: 'Remove business logo?',
        message: 'New bills will print without a logo. Existing bills keep their saved logo.',
        confirmLabel: 'Remove logo',
        danger: true
      }))) return;
      try {
        await window.db.removeLogo();
        setLogo(null);
        if (profile) profile.business_logo_url = null;
        const status = $('logo-status');
        if (status) status.textContent = 'PNG, JPG, JPEG or WebP, up to 5 MB. Used on all new bills.';
        toast('Logo removed.', 'success');
      } catch (error) {
        toast('Could not remove logo: ' + error.message, 'error');
      }
    });

    $('business-profile-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await window.db.saveBusinessProfile({
          business_name: ($('biz-name')?.value || '').trim(),
          business_address: ($('biz-address')?.value || '').trim(),
          business_phone: ($('biz-phone')?.value || '').trim(),
          business_email: ($('biz-email')?.value || '').trim(),
          gst_number: ($('biz-gst')?.value || '').trim(),
          business_city: ($('biz-city')?.value || '').trim(),
          business_state: ($('biz-state')?.value || '').trim(),
          business_pincode: ($('biz-pincode')?.value || '').trim(),
          business_website: ($('biz-website')?.value || '').trim(),
          business_notes: ($('biz-notes')?.value || '').trim(),
          business_timezone: ($('biz-timezone')?.value || 'Asia/Kolkata')
        });
        toast('Business profile saved.', 'success');
      } catch (error) {
        toast('Could not save profile: ' + error.message, 'error');
      }
    });

    profile = await window.db.getBusinessProfile().catch(() => null);
    if (!profile) return;

    const set = (id, value) => {
      const el = $(id);
      if (el) el.value = value || '';
    };
    set('biz-name', profile.business_name);
    set('biz-address', profile.business_address);
    set('biz-phone', profile.business_phone);
    set('biz-email', profile.business_email);
    set('biz-gst', profile.gst_number);
    set('biz-city', profile.business_city);
    set('biz-state', profile.business_state);
    set('biz-pincode', profile.business_pincode);
    set('biz-website', profile.business_website);
    set('biz-notes', profile.business_notes);

    const timezone = $('biz-timezone');
    if (timezone) {
      const value = profile.business_timezone || 'Asia/Kolkata';
      if (!Array.from(timezone.options).some((option) => option.value === value)) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        timezone.appendChild(option);
      }
      timezone.value = value;
    }

    setLogo(profile.business_logo_url);
  }

  // ------------------------------------------------------- customer details

  async function customerDetailsPage() {
    const params = new URLSearchParams(location.search);
    const customerId = params.get('id');
    const heading = $('customer-name-display');
    const container = $('customer-bills-container');

    if (!customerId) {
      if (container) container.innerHTML = empty('No customer selected.');
      return;
    }

    const customer = await window.db.getCustomer(customerId);

    if (!customer) {
      if (heading) heading.textContent = 'Customer not found';
      if (container) container.innerHTML = empty('This customer no longer exists.');
      return;
    }

    if (heading) heading.textContent = customer.name;
    if ($('customer-phone-display')) $('customer-phone-display').textContent = customer.phone || 'No phone';
    if ($('total-purchases')) $('total-purchases').textContent = money(customer.total_purchases);
    if ($('outstanding-balance')) $('outstanding-balance').textContent = money(customer.outstanding_balance);

    let bills = [];
    try {
      bills = await window.db.getBillsByCustomer(customerId, 200);
    } catch (error) {
      if (container) container.innerHTML = empty('Could not load purchase history: ' + error.message);
      return;
    }

    const active = bills.filter((bill) => !bill.voided_at);
    const ids = bills.map((bill) => bill.id).filter(Boolean);
    let items = [];
    try {
      items = ids.length ? await window.db.getBillItemsForBills(ids) : [];
    } catch (_) {
      items = [];
    }
    const itemsByBill = {};
    items.forEach((item) => {
      (itemsByBill[item.bill_id] = itemsByBill[item.bill_id] || []).push(item);
    });

    if ($('customer-bill-count')) $('customer-bill-count').textContent = String(active.length);
    if ($('customer-last-visit')) {
      $('customer-last-visit').textContent = active.length
        ? dateTime(active[0].created_at || active[0].bill_date)
        : 'No visits yet';
    }

    const withFullBill = async (id, callback) => {
      try {
        const bill = await window.db.getBillFull(id);
        if (!bill) throw new Error('Bill not found.');
        await callback(bill);
      } catch (error) {
        toast('Could not load bill: ' + error.message, 'error');
      }
    };

    async function reprint(bill) {
      if (!window.NariusPrint || typeof window.NariusPrint.printReceipt !== 'function') {
        return toast('The print module did not load. Reload the page and try again.', 'error');
      }
      const width = Number(bill.business_snapshot && bill.business_snapshot.receipt_width) || 80;
      try { await window.db.setBillPrintStatus(bill.id, 'requested'); } catch (_) {}
      const started = window.NariusPrint.printReceipt(bill, null, {
        width,
        onPrinted: () => { window.db.setBillPrintStatus(bill.id, 'printed').catch(() => {}); }
      });
      if (!started) toast('Another print is already open. Try again in a moment.', 'info');
      else toast('Receipt sent to the print dialog.', 'success');
    }

    if (!container) return;
    container.innerHTML = bills.length
      ? table(
        ['Bill', 'Token', 'Date', 'Items', 'Amount', 'Payment', 'Status', 'Print', ''],
        bills.map((bill) => {
          const billItems = itemsByBill[bill.id] || [];
          const itemText = billItems.length
            ? billItems.map((item) => esc(item.product_name || 'Item') + ' ×' + (Number(item.quantity) || 1)).join(', ')
            : '<span class="text-muted">No item detail</span>';
          return '<tr class="' + (bill.voided_at ? 'row-voided' : '') + '">' +
            '<td><strong>#' + esc(bill.bill_no != null ? bill.bill_no : bill.bill_number) + '</strong></td>' +
            '<td>' + (bill.token_no != null ? '<span class="token-badge">' + esc(tokenText(bill.token_no)) + '</span>' : '<span class="text-muted">—</span>') + '</td>' +
            '<td>' + dateTime(bill.created_at || bill.bill_date) + '</td>' +
            '<td class="customer-item-cell">' + itemText + '</td>' +
            '<td>' + money(bill.total_amount) + '</td>' +
            '<td>' + esc(paymentLabel(bill.payment_method)) + '</td>' +
            '<td>' + (bill.voided_at ? '<span class="badge badge-danger">Cancelled</span>' : badge(bill.payment_status)) + '</td>' +
            '<td>' + printBadgeLocal(bill.print_status) + '</td>' +
            '<td class="text-right"><div class="row-actions">' +
            (bill.public_token
              ? '<a class="btn btn-outline btn-small" href="bill.html?token=' + encodeURIComponent(bill.public_token) + '" target="_blank" rel="noopener">View</a>'
              : '') +
            '<button class="btn btn-outline btn-small" data-cust-pdf="' + esc(bill.id) + '">PDF</button>' +
            '<button class="btn btn-outline btn-small" data-cust-reprint="' + esc(bill.id) + '">' +
            ((bill.print_status || '') === 'printed' ? 'Reprint' : 'Print') + '</button>' +
            '</div></td></tr>';
        })
      )
      : empty('No bills for this customer yet.');

    container.querySelectorAll('[data-cust-pdf]').forEach((button) => {
      button.addEventListener('click', () => withFullBill(button.dataset.custPdf, async (bill) => {
        if (typeof window.generatePDFInvoice !== 'function') {
          return toast('PDF library did not load. Check your connection and reload.', 'error');
        }
        try {
          await window.generatePDFInvoice(bill, {
            width: Number(bill.business_snapshot && bill.business_snapshot.receipt_width) || 80
          });
        } catch (error) {
          toast('Could not create PDF: ' + error.message, 'error');
        }
      }));
    });

    container.querySelectorAll('[data-cust-reprint]').forEach((button) => {
      button.addEventListener('click', () => withFullBill(button.dataset.custReprint, reprint));
    });
  }

  function printBadgeLocal(status) {
    const value = status || 'unprinted';
    const labels = {
      unprinted: 'Unprinted',
      saved: 'Saved · unprinted',
      requested: 'Print requested',
      printed: 'Printed'
    };
    const cls = value === 'printed' ? 'badge-success'
      : value === 'requested' ? 'badge-warning'
      : value === 'saved' ? 'badge-info'
      : 'badge-completed';
    return '<span class="badge ' + cls + '">' + esc(labels[value] || value) + '</span>';
  }

  // --------------------------------------------------------------- invoice

  function invoicePage() {
    const preview = $('invoice-preview');
    const color = $('primary-color');

    const apply = () => {
      const value = color?.value || '#294538';
      if (preview) {
        preview.style.borderColor = value;
        const title = preview.querySelector('[data-preview-title]');
        if (title) title.style.color = value;
        preview.dataset.width = $('receipt-width')?.value || '80mm';
      }
      try { localStorage.setItem('narius_invoice_color', value); } catch (_) {}
    };

    try {
      const saved = localStorage.getItem('narius_invoice_color');
      if (saved && color) color.value = saved;
    } catch (_) {}

    apply();
    color?.addEventListener('input', apply);
    $('receipt-width')?.addEventListener('change', apply);

    $('invoice-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      toast('Invoice preferences saved on this device.', 'success');
    });
  }

  // ------------------------------------------------------------------ router

  const routes = {
    sales: salesPage,
    customers: customersPage,
    products: productsPage,
    inventory: inventoryPage,
    expenses: expensesPage,
    analytics: analyticsPage,
    backup: backupPage,
    settings: settingsPage,
    'business-profile': businessProfilePage,
    'customer-details': customerDetailsPage,
    invoice: invoicePage
  };

  document.addEventListener('DOMContentLoaded', async () => {
    const page = document.body.dataset.page;
    const user = window.initProtectedPage ? await window.initProtectedPage() : null;
    if (!user) return;

    window.db.updateOfflineStatus();
    window.db.pendingBillCount().then((count) => {
      const el = $('pending-count');
      if (el) el.textContent = String(count);
    }).catch(() => {});

    const handler = routes[page];
    if (!handler) return;

    try {
      await handler(user);
    } catch (error) {
      console.error('Page error (' + page + ')', error);
      toast('Something went wrong: ' + error.message, 'error');
    }
  });
})();
