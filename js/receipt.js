// ============================================================================
// NARIUS By Abhinash - shared receipt markup
// One renderer feeds the public QR page and the admin print view, so the
// on-screen bill and the physical bill can never drift apart.
//
// The layout is a 1:1 reproduction of the approved 80mm reference artwork:
// logo, token box, bill number, meta grid, item table, subtotal/total block,
// payment line, QR and footer. Positions are fixed in the print CSS; this
// markup only supplies the dynamic values in the reference's order.
// ============================================================================

(function () {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(value) {
    const n = Number(value) || 0;
    return (n < 0 ? '-₹' : '₹') + Math.abs(n).toFixed(2);
  }

  function paymentLabel(method) {
    const map = {
      cash: 'Cash', upi: 'Bank / UPI', card: 'Card', credit: 'Credit / Udhar',
      split: 'Split payment', other: 'Other'
    };
    return map[method] || (method ? method.charAt(0).toUpperCase() + method.slice(1) : 'Cash');
  }

  function orderTypeLabel(type) {
    if (type === 'dine_in') return 'Dine-in';
    if (type === 'takeaway') return 'Takeaway';
    return '';
  }

  function formatToken(value) {
    if (value == null || value === '') return '';
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return String(n).padStart(3, '0');
  }

  // "07 Dec 2026, 09:04 pm" - matches the printed reference exactly.
  function dateTime(value) {
    const d = new Date(value || Date.now());
    if (isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const month = d.toLocaleString('en-IN', { month: 'short' });
    const hours = d.getHours();
    const hour12 = String(hours % 12 || 12).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return day + ' ' + month + ' ' + d.getFullYear() + ', ' + hour12 + ':' + minutes +
      ' ' + (hours >= 12 ? 'pm' : 'am');
  }

  function taxBuckets(items) {
    const buckets = {};
    (items || []).forEach((item) => {
      const rate = Number(item.tax_rate) || 0;
      const amount = Number(item.tax_amount) || 0;
      if (amount > 0) buckets[rate] = (buckets[rate] || 0) + amount;
    });
    return buckets;
  }

  // ----------------------------------------------------------- design settings
  // Everything the receipt designer can change. Defaults are the approved
  // reference artwork, so a bill with no saved design prints exactly as before.
  const DESIGN_ORDER = ['logo', 'head', 'meta', 'items', 'totals', 'total', 'payment', 'qr', 'footer'];
  const DESIGN_OFFSET_LIMIT = 10; // millimetres, each direction
  const DESIGN_SIZE_MIN = 0.8;
  const DESIGN_SIZE_MAX = 1.3;
  const DESIGN_SPACE_MIN = 0.75;
  const DESIGN_SPACE_MAX = 1.35;

  const DESIGN_DEFAULTS = {
    version: 1,
    type_scale: 1,
    space_scale: 1,
    logo_align: 'center',
    meta_align: 'left',
    payment_align: 'left',
    qr_align: 'center',
    footer_align: 'center',
    order: DESIGN_ORDER.slice(),
    offsets: {},
    sizes: {},
    spacing: {},
    show: {
      logo: true,
      date: true,
      customer: true,
      order: true,
      phone: true,
      item_head: true,
      subtotal: true,
      payment: true,
      footer: true
    },
    labels: {
      token: 'TOKEN',
      bill_no: 'BILL NO.',
      date: 'Date',
      customer: 'Customer',
      order: 'Order',
      phone: 'Phone',
      item: 'Item',
      qty: 'Qty',
      price: 'Price',
      subtotal: 'Subtotal',
      total: 'Total',
      payment: 'Payment',
      qr_caption: 'Scan to view Bill and Menu',
      footer: 'Powered via NARIUS By Abhinash'
    }
  };

  function designChoice(value, allowed, fallback) {
    const clean = String(value == null ? '' : value).trim();
    return allowed.indexOf(clean) === -1 ? fallback : clean;
  }

  function designLabel(value, fallback) {
    const clean = String(value == null ? '' : value).trim();
    return clean || fallback;
  }

  function designOffset(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    const clamped = Math.min(DESIGN_OFFSET_LIMIT, Math.max(-DESIGN_OFFSET_LIMIT, n));
    return Math.round(clamped * 10) / 10;
  }

  function designSize(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    const clamped = Math.min(DESIGN_SIZE_MAX, Math.max(DESIGN_SIZE_MIN, n));
    return Math.round(clamped * 100) / 100;
  }

  function designSpacing(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    const clamped = Math.min(DESIGN_SPACE_MAX, Math.max(DESIGN_SPACE_MIN, n));
    return Math.round(clamped * 100) / 100;
  }

  function normalizeDesign(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const show = source.show && typeof source.show === 'object' ? source.show : {};
    const labels = source.labels && typeof source.labels === 'object' ? source.labels : {};
    const type = Number(source.type_scale);
    const space = Number(source.space_scale);
    const defaults = DESIGN_DEFAULTS;

    const rawOrder = Array.isArray(source.order) ? source.order : [];
    const order = [];
    rawOrder.forEach((key) => {
      const clean = String(key == null ? '' : key);
      if (DESIGN_ORDER.indexOf(clean) !== -1 && order.indexOf(clean) === -1) order.push(clean);
    });
    DESIGN_ORDER.forEach((key) => {
      if (order.indexOf(key) === -1) order.push(key);
    });

    const rawOffsets = source.offsets && typeof source.offsets === 'object' ? source.offsets : {};
    const offsets = {};
    DESIGN_ORDER.forEach((key) => {
      const entry = rawOffsets[key] && typeof rawOffsets[key] === 'object' ? rawOffsets[key] : {};
      offsets[key] = { x: designOffset(entry.x), y: designOffset(entry.y) };
    });

    const rawSizes = source.sizes && typeof source.sizes === 'object' ? source.sizes : {};
    const sizes = {};
    DESIGN_ORDER.forEach((key) => {
      sizes[key] = designSize(rawSizes[key]);
    });

    const rawSpacing = source.spacing && typeof source.spacing === 'object' ? source.spacing : {};
    const spacing = {};
    DESIGN_ORDER.forEach((key) => {
      spacing[key] = designSpacing(rawSpacing[key]);
    });

    return {
      version: 1,
      type_scale: Number.isFinite(type) ? Math.min(1.15, Math.max(0.88, type)) : defaults.type_scale,
      space_scale: Number.isFinite(space) ? Math.min(1.35, Math.max(0.75, space)) : defaults.space_scale,
      logo_align: designChoice(source.logo_align, ['left', 'center', 'right'], defaults.logo_align),
      meta_align: designChoice(source.meta_align, ['left', 'center', 'right'], defaults.meta_align),
      payment_align: designChoice(source.payment_align, ['left', 'center', 'right'], defaults.payment_align),
      qr_align: designChoice(source.qr_align, ['left', 'center', 'right'], defaults.qr_align),
      footer_align: designChoice(source.footer_align, ['left', 'center', 'right'], defaults.footer_align),
      order,
      offsets,
      sizes,
      spacing,
      show: {
        logo: show.logo !== false,
        date: show.date !== false,
        customer: show.customer !== false,
        order: show.order !== false,
        phone: show.phone !== false,
        item_head: show.item_head !== false,
        subtotal: show.subtotal !== false,
        payment: show.payment !== false,
        footer: show.footer !== false
      },
      labels: {
        token: designLabel(labels.token, defaults.labels.token),
        bill_no: designLabel(labels.bill_no, defaults.labels.bill_no),
        date: designLabel(labels.date, defaults.labels.date),
        customer: designLabel(labels.customer, defaults.labels.customer),
        order: designLabel(labels.order, defaults.labels.order),
        phone: designLabel(labels.phone, defaults.labels.phone),
        item: designLabel(labels.item, defaults.labels.item),
        qty: designLabel(labels.qty, defaults.labels.qty),
        price: designLabel(labels.price, defaults.labels.price),
        subtotal: designLabel(labels.subtotal, defaults.labels.subtotal),
        total: designLabel(labels.total, defaults.labels.total),
        payment: designLabel(labels.payment, defaults.labels.payment),
        qr_caption: designLabel(labels.qr_caption, defaults.labels.qr_caption),
        footer: designLabel(labels.footer, defaults.labels.footer)
      }
    };
  }

  function html(bill, options) {
    const opts = options || {};
    const business = Object.assign({}, bill.business || bill.business_snapshot || {}, opts.business || {});
    const design = normalizeDesign(business.receipt_design);
    const labels = design.labels;
    const show = design.show;
    const items = bill.items || [];
    const width = Number(opts.width || business.receipt_width || 80) === 58 ? 58 : 80;
    // The short kitchen token is the only thing shown in the box. The public
    // QR token is a 32-character secret and must never leak into this slot.
    const token = formatToken(bill.token_no != null ? bill.token_no : (opts.token_no != null ? opts.token_no : ''));
    const showQr = opts.showQr !== false;
    const orderType = orderTypeLabel(bill.order_type);
    const payments = bill.payments || [];
    const paid = payments.filter((p) => p.method !== 'credit')
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const total = Number(bill.total_amount) || 0;
    const balance = Math.max(0, total - paid);
    const discount = Number(bill.discount_amount) || 0;
    const tax = Number(bill.tax_amount) || 0;
    const logoUrl = String(business.business_logo_url || '').trim();
    const businessName = String(business.business_name || '').trim();
    const billNo = bill.bill_no != null ? bill.bill_no : bill.bill_number;
    const dateText = dateTime(bill.created_at || bill.bill_date || Date.now());
    const customer = String(bill.customer_name || '').trim();
    const phone = String(bill.customer_phone || '').trim();

    // Product rows follow the printed reference: name / qty / price share one
    // line, each add-on sits directly beneath its product and its price stays
    // in the same right-hand column.
    let running = 0;
    const itemRows = items.map((item) => {
      const qty = Number(item.quantity) || 0;
      const addons = Array.isArray(item.addons) ? item.addons : [];
      const addonRows = addons.map((addon) => {
        const addonQty = Number(addon.quantity) || 1;
        const amount = (Number(addon.price) || 0) * addonQty * (qty || 1);
        return { name: addon.option || addon.name || 'Add-on', amount };
      });
      const addonSum = addonRows.reduce((sum, addon) => sum + addon.amount, 0);
      const lineBase = Math.max(0, (Number(item.total) || 0) - addonSum);
      running += lineBase + addonSum;
      const variant = item.variant_name ? ' (' + item.variant_name + ')' : '';
      const addonHtml = addonRows.map((addon) =>
        '<div class="rc-addon"><span class="rc-addon-name">+ ' + esc(addon.name) + '</span>' +
        '<span class="rc-addon-price">' + money(addon.amount) + '</span></div>').join('');
      const note = item.note ? '<div class="rc-item-note">' + esc(item.note) + '</div>' : '';
      return '<div class="rc-item">' +
        '<div class="rc-main">' +
        '<span class="rc-name">' + esc((item.product_name || 'Item') + variant) + '</span>' +
        '<span class="rc-qty">' + qty + '</span>' +
        '<span class="rc-price">' + money(lineBase) + '</span>' +
        '</div>' + addonHtml + note + '</div>';
    }).join('');

    const buckets = taxBuckets(items);
    const bucketKeys = Object.keys(buckets).sort((a, b) => Number(a) - Number(b));
    const taxRows = bucketKeys.length
      ? bucketKeys.map((rate) => '<div class="rc-adjust"><span>' + esc(business.tax_name || 'GST') + ' ' +
          Number(rate).toFixed(Number(rate) % 1 ? 2 : 0) + '%</span><span>' + money(buckets[rate]) + '</span></div>').join('')
      : (tax > 0
        ? '<div class="rc-adjust"><span>' + esc(business.tax_name || 'GST') + '</span><span>' + money(tax) + '</span></div>'
        : '');

    const methodNames = Array.from(new Set(payments.map((p) => paymentLabel(p.method))));
    const paymentText = methodNames.length > 1
      ? methodNames.join(' + ')
      : paymentLabel(bill.payment_method);
    const statusText = bill.payment_status && bill.payment_status !== 'paid'
      ? ' (' + bill.payment_status.charAt(0).toUpperCase() + bill.payment_status.slice(1) + ')'
      : '';
    const payLines = payments.length > 1
      ? payments.map((p) => '<div class="rc-payline"><span>' + esc(paymentLabel(p.method)) +
          (p.method === 'credit' ? ' (credit)' : '') + '</span><span>' + money(p.amount) + '</span></div>').join('')
      : '';

    const metaCol = (rows) => rows.map((row) =>
      '<div class="rc-line"><span class="rc-key"' + (row[2] ? ' data-label-key="' + row[2] + '"' : '') + '>' +
      esc(row[0]) + ':</span>' +
      '<span class="rc-val">' + esc(row[1]) + '</span></div>').join('');

    const leftLines = [];
    if (show.date && dateText) leftLines.push([labels.date, dateText, 'date']);
    if (show.customer && customer && customer.toLowerCase() !== 'walk-in') leftLines.push([labels.customer, customer, 'customer']);
    const rightLines = [];
    if (show.order && orderType) rightLines.push([labels.order, orderType, 'order']);
    if (show.phone && phone) rightLines.push([labels.phone, phone, 'phone']);
    let metaHtml = '';
    if (leftLines.length && rightLines.length) {
      metaHtml = '<div class="rc-meta">' +
        '<div class="rc-meta-col">' + metaCol(leftLines) + '</div>' +
        '<div class="rc-meta-col rc-meta-right">' + metaCol(rightLines) + '</div>' +
        '</div>';
    } else if (leftLines.length || rightLines.length) {
      metaHtml = '<div class="rc-meta rc-meta-single">' +
        '<div class="rc-meta-col">' + metaCol(leftLines.concat(rightLines)) + '</div>' +
        '</div>';
    }

    const subtotal = bill.subtotal != null ? (Number(bill.subtotal) || 0) : running;
    const voidBanner = bill.voided_at ? '<div class="rc-void">CANCELLED BILL</div>' : '';

    const alignAttrs = ' data-logo-align="' + design.logo_align + '"' +
      ' data-meta-align="' + design.meta_align + '"' +
      ' data-payment-align="' + design.payment_align + '"' +
      ' data-qr-align="' + design.qr_align + '"' +
      ' data-footer-align="' + design.footer_align + '"';

    // Each visible block is wrapped so the designer can select, move, resize
    // and space it. With no offset or size change the wrapper uses
    // display:contents, which leaves the approved reference layout
    // byte-for-byte identical. A resized block uses zoom so the paper reflows
    // instead of overlapping its neighbours; the offset is divided by the
    // zoom because CSS zoom scales the transform as well. Line spacing is a
    // CSS variable read by the vertical rhythm in the print stylesheet, so it
    // affects only the selected block.
    const blockStyle = (key) => {
      const offset = design.offsets[key];
      const size = design.sizes[key] || 1;
      const spacing = design.spacing[key] || 1;
      const moved = offset && (offset.x || offset.y);
      const styles = [];
      if (spacing !== 1) styles.push('--rc-space:' + spacing);
      if (size !== 1) {
        styles.push('zoom:' + size);
        if (moved) {
          styles.push('transform:translate(' + (offset.x / size).toFixed(3) + 'mm,' +
            (offset.y / size).toFixed(3) + 'mm)');
        }
      } else if (moved) {
        styles.push('transform:translate(' + offset.x + 'mm,' + offset.y + 'mm)');
      }
      if (!moved && size === 1) styles.push('display:contents');
      return ' style="' + styles.join(';') + '"';
    };
    const block = (key, content) => {
      if (!content) return '';
      const size = design.sizes[key] || 1;
      const sizeAttr = size !== 1 ? ' data-size="' + size + '"' : '';
      // A large bill-details block squashes its fixed two-column grid until
      // the right column is unreadably narrow. Stack it instead, exactly like
      // the overall-type rule does, so labels and values keep their width.
      const stackClass = key === 'meta' && size > 1.1 ? ' rc-block-stacked' : '';
      return '<div class="rc-block' + stackClass + '" data-block="' + key + '"' + sizeAttr + blockStyle(key) + '>' +
        content + '</div>';
    };

    const blocks = {
      logo: show.logo && logoUrl
        ? '<img class="rc-logo" src="' + esc(logoUrl) + '" alt="' + esc(businessName || 'Business logo') + '">'
        : '',
      head: '<div class="rc-head">' +
        '<div class="rc-token-box"><span class="rc-token">' +
        '<span data-label-key="token">' + esc(labels.token) + '</span> ' + esc(token || '—') +
        '</span></div>' +
        '<div class="rc-billno"><span data-label-key="bill_no">' + esc(labels.bill_no) + '</span> #' +
        esc(billNo != null ? billNo : '') + '</div>' +
        '</div>',
      meta: metaHtml,
      items: '<div class="rc-items">' +
        (show.item_head
          ? '<div class="rc-item-head"><span data-label-key="item">' + esc(labels.item) + '</span>' +
            '<span data-label-key="qty">' + esc(labels.qty) + '</span>' +
            '<span data-label-key="price">' + esc(labels.price) + '</span></div>'
          : '') +
        (itemRows || '<div class="rc-empty">No items.</div>') +
        '</div>',
      totals: (show.subtotal
        ? '<div class="rc-subtotal"><span data-label-key="subtotal">' + esc(labels.subtotal) + '</span>' +
          '<span>' + money(subtotal) + '</span></div>'
        : '') +
        taxRows +
        (discount > 0 ? '<div class="rc-adjust"><span>Discount</span><span>-' + money(discount) + '</span></div>' : ''),
      total: '<div class="rc-total"><span data-label-key="total">' + esc(labels.total) + '</span>' +
        '<span>' + money(total) + '</span></div>',
      payment: (show.payment
        ? '<div class="rc-payment"><span data-label-key="payment">' + esc(labels.payment) + '</span>: ' +
          esc(paymentText) + esc(statusText) + '</div>' + payLines
        : '') +
        (balance > 0.009
          ? '<div class="rc-payline rc-balance"><span>Balance</span><span>' + money(balance) + '</span></div>'
          : ''),
      qr: showQr && bill.public_token
        ? '<div class="rc-qr"><img data-bill-qr alt="QR code to view this bill">' +
          '<div class="rc-qr-caption" data-label-key="qr_caption">' + esc(labels.qr_caption) + '</div></div>'
        : '',
      footer: show.footer
        ? '<div class="rc-footer"><a href="https://www.instagram.com/manikanta_257/" target="_blank" rel="noopener noreferrer" data-label-key="footer">' +
          esc(labels.footer) + '</a></div>'
        : ''
    };

    return '<div class="receipt" data-width="' + width + '"' + alignAttrs + '>' +
      voidBanner +
      design.order.map((key) => block(key, blocks[key])).join('') +
      '</div>';
  }

  function paintQr(container, token) {
    if (!container || !token || !window.NariusQR) return;
    const img = container.querySelector('[data-bill-qr]');
    if (!img) return;
    try {
      const url = new URL('bill.html?token=' + encodeURIComponent(token), location.href).href;
      img.src = window.NariusQR.toDataURL(url, {
        margin: 1,
        size: 560,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#FFFFFF' }
      });
    } catch (_) {}
  }

  window.NariusReceipt = {
    html,
    paintQr,
    money,
    paymentLabel,
    orderTypeLabel,
    formatToken,
    normalizeDesign,
    designDefaults: DESIGN_DEFAULTS,
    designOrder: DESIGN_ORDER
  };
})();
