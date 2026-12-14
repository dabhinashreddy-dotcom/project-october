// ============================================================================
// NARIUS By Abhinash - thermal print helpers
//
// Browsers cannot silently choose a physical printer. The reliable method is
// the browser print dialog with "Save as PDF" or an installed 58/80mm driver.
// Every ticket is printed through a hidden same-origin iframe, so no popup
// blocker interferes and the main page is never printed by accident.
//
// KOT rules: kitchen only. No business name, logo, prices, tax, discount,
// payment or NARIUS credit. Compact header, one large token, no metadata
// footer. A reprint marker appears only when the ticket is actually a reprint.
// Bill rules: customer receipt, optional business identity, mandatory footer.
//
// Paper safety: every sheet keeps at least 3mm of blank paper on each side,
// long words wrap instead of widening the page, and the amount column never
// shrinks, so a right-aligned price can never be clipped by the print head.
// ============================================================================

(function () {
  'use strict';

  const locks = new Set();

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

  function formatToken(value) {
    if (value == null || value === '') return '';
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return String(n).padStart(3, '0');
  }

  function orderTypeLabel(type) {
    if (type === 'dine_in') return 'DINE-IN';
    if (type === 'takeaway') return 'TAKEAWAY';
    return '';
  }

  function dateTime(value) {
    return new Date(value || Date.now()).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function shortDateTime(value) {
    return new Date(value || Date.now()).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    });
  }

  // ------------------------------------------------------------------- KOT

  function kotHtml(kot, profile, options) {
    const opts = options || {};
    const width = Number(opts.width) === 58 ? 58 : 80;
    const items = kot.items || [];
    const reprint = !!opts.reprint || Number(kot.print_count) > 0;
    const additional = Number(kot.batch_no) > 1;
    const token = formatToken(kot.token_no);
    const type = orderTypeLabel(kot.order_type);
    const table = kot.table_no ? 'TABLE ' + esc(kot.table_no) : '';

    const rows = items.map((item) => {
      const qty = Number(item.quantity != null ? item.quantity : item.qty) || 0;
      const variant = item.variant_name
        ? '<span class="kot-variant">' + esc(item.variant_name) + '</span>'
        : '';
      const addons = (item.addons || []).map((a) =>
        '<div class="kot-addon">+ ' + esc(a.option || a.name) + '</div>').join('');
      const note = item.note
        ? '<div class="kot-note">' + esc(item.note) + '</div>'
        : '';
      return '<div class="kot-item">' +
        '<div class="kot-qty">' + qty + '×</div>' +
        '<div class="kot-name">' + esc(item.product_name || item.name) + variant + '</div>' +
        addons + note + '</div>';
    }).join('');

    const typeLine = type
      ? '<div class="kot-type">' + type + (table ? ' · <small>' + table + '</small>' : '') + '</div>'
      : (table ? '<div class="kot-type"><small>' + table + '</small></div>' : '');

    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<title>KOT ' + esc(kot.kot_no) + '</title>' +
      '<style>' + kotCss(width) + '</style></head><body>' +
      '<div class="kot">' +
      '<div class="kot-top"><div class="kot-heading">' +
      '<div class="kot-title"><span>KOT</span>#' + esc(kot.kot_no) + '</div>' +
      ((reprint || additional)
        ? '<div class="kot-flags">' + (reprint ? '<span class="kot-flag">REPRINT</span>' : '') +
          (additional ? '<span class="kot-flag">ADDITIONAL</span>' : '') + '</div>'
        : '') +
      '</div><div class="kot-time">' + shortDateTime(kot.created_at) +
      (additional ? '<br>Batch ' + Number(kot.batch_no) : '') + '</div></div>' +
      (token ? '<div class="kot-token"><span class="kot-token-label">Token</span>' +
        '<span class="kot-token-value">' + esc(token) + '</span></div>' : '') +
      typeLine +
      (kot.customer_name
        ? '<div class="kot-customer">' + esc(kot.customer_name) + '</div>'
        : '') +
      '<div class="kot-items">' + (rows || '<div class="kot-item"><div class="kot-name">No items</div></div>') + '</div>' +
      (kot.notes ? '<div class="kot-notes"><strong>Kitchen note</strong>' + esc(kot.notes) + '</div>' : '') +
      '</div></body></html>';
  }

  function kotCss(width) {
    const is58 = width === 58;
    const pad = is58 ? '2.6mm 3mm 3mm' : '3mm 3.5mm 4mm';
    return openSauceFaces() +
      '@page{size:' + width + 'mm auto;margin:0}' +
      '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      'html,body{margin:0;padding:0;background:#fff;color:#000}' +
      'body{width:' + width + 'mm;font-family:"Open Sauce Sans","Open Sans","Segoe UI",Arial,sans-serif}' +
      '.kot{width:' + width + 'mm;padding:' + pad + ';font-family:inherit;font-size:' + (is58 ? '10.5px' : '12px') + ';line-height:1.28;overflow-wrap:anywhere}' +
      '.kot-top{display:flex;justify-content:space-between;align-items:flex-start;gap:3mm;border-bottom:2px solid #000;padding-bottom:1.4mm}' +
      '.kot-heading{min-width:0}' +
      '.kot-title{font-size:' + (is58 ? '15px' : '18px') + ';font-weight:800;line-height:1.1;letter-spacing:.3px;white-space:nowrap}' +
      '.kot-title span{font-size:' + (is58 ? '9px' : '10.5px') + ';letter-spacing:1.2px;margin-right:1mm}' +
      '.kot-flags{display:flex;flex-wrap:wrap;gap:1.2mm;margin-top:.8mm}' +
      '.kot-flag{border:1.4px solid #000;font-size:' + (is58 ? '8px' : '8.5px') + ';font-weight:800;letter-spacing:.6px;padding:.4mm 1.4mm}' +
      '.kot-time{font-size:' + (is58 ? '8.8px' : '9.5px') + ';text-align:right;line-height:1.35;white-space:nowrap}' +
      '.kot-token{display:flex;align-items:baseline;justify-content:space-between;gap:3mm;border:2px solid #000;margin:1.8mm 0 1.4mm;padding:1mm 2mm}' +
      '.kot-token-label{font-size:' + (is58 ? '8px' : '9px') + ';letter-spacing:1.6px;text-transform:uppercase;font-weight:700}' +
      '.kot-token-value{font-size:' + (is58 ? '23px' : '28px') + ';font-weight:800;line-height:1;letter-spacing:1px;font-variant-numeric:tabular-nums}' +
      '.kot-type{font-size:' + (is58 ? '12px' : '14px') + ';font-weight:800;letter-spacing:.6px;margin:0 0 1.2mm;line-height:1.2}' +
      '.kot-type small{font-size:' + (is58 ? '10px' : '11px') + ';font-weight:700;letter-spacing:.3px}' +
      '.kot-customer{font-size:' + (is58 ? '9.5px' : '10.5px') + ';margin:0 0 1.2mm;font-weight:600}' +
      '.kot-items{border-top:2px solid #000;border-bottom:2px solid #000;margin:0 0 2mm}' +
      '.kot-item{display:grid;grid-template-columns:' + (is58 ? '9mm' : '11mm') + ' minmax(0,1fr);column-gap:' +
      (is58 ? '2mm' : '2.5mm') + ';padding:' + (is58 ? '1.3mm' : '1.6mm') + ' 0;border-bottom:1px dashed #999;break-inside:avoid}' +
      '.kot-item:last-child{border-bottom:0}' +
      '.kot-qty{font-size:' + (is58 ? '17px' : '20px') + ';font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums}' +
      '.kot-name{font-size:' + (is58 ? '12px' : '14px') + ';font-weight:800;line-height:1.25;overflow-wrap:anywhere}' +
      '.kot-variant{display:inline-block;border:1.2px solid #000;padding:0 1mm;margin-left:1mm;font-size:' + (is58 ? '8.5px' : '9px') + ';font-weight:700;vertical-align:1px}' +
      '.kot-addon{grid-column:2;font-size:' + (is58 ? '10px' : '11px') + ';font-weight:600;line-height:1.3;margin-top:.3mm}' +
      '.kot-note{grid-column:2;font-size:' + (is58 ? '10px' : '11px') + ';font-weight:800;line-height:1.3;border-left:2px solid #000;padding-left:1.5mm;margin-top:.6mm}' +
      '.kot-notes{border:1.5px solid #000;padding:1.4mm;font-size:' + (is58 ? '9.5px' : '10.5px') + ';line-height:1.35;margin-top:1.5mm}' +
      '.kot-notes strong{display:block;font-size:8.5px;letter-spacing:.8px;text-transform:uppercase;margin-bottom:.4mm}' +
      '@media print{body{width:' + width + 'mm}.kot{width:' + width + 'mm}}';
  }

  // ---------------------------------------------------------------- receipt

  // The receipt CSS is shared by the 80mm and 58mm tickets. Only the sizes and
  // the two column widths change; the order of every block is fixed by the
  // markup in js/receipt.js. Black on white only - thermal printers dither
  // colour to mud.
  function openSauceFaces() {
    const fontBase = new URL('assets/fonts/', location.href).href;
    const face = (file, weight) =>
      '@font-face{font-family:"Open Sauce Sans";src:url("' + fontBase + file +
      '") format("woff");font-weight:' + weight + ';font-style:normal;font-display:block}';
    return face('OpenSauceSans-Regular.woff', 400) +
      face('OpenSauceSans-SemiBold.woff', 600) +
      face('OpenSauceSans-Bold.woff', 700) +
      face('OpenSauceSans-ExtraBold.woff', 800);
  }

  function receiptCss(width, design) {
    // The reference ticket is a fixed 1240px-wide artwork for an 80mm roll.
    // Every dimension below is expressed in that artwork's pixels and scaled
    // only by the physical paper width, so 58mm is the same design at 72.5%.
    // The designer can stretch type and vertical rhythm without moving the
    // paper edges; all defaults keep the approved reference exactly.
    const unit = 0.2438404877 * (width / 80);
    const settings = design || {};
    const type = Math.min(1.15, Math.max(0.88, Number(settings.type_scale) || 1));
    const space = Math.min(1.35, Math.max(0.75, Number(settings.space_scale) || 1));
    const u = (n) => (n * unit).toFixed(3) + 'px';
    const f = (n) => (n * unit * type).toFixed(3) + 'px';
    // Vertical rhythm is multiplied by the selected block's --rc-space when
    // the designer changes that element's line spacing. The fallback keeps
    // every block at the approved reference spacing.
    const v = (n) => 'calc(' + (n * unit * space).toFixed(3) + 'px * var(--rc-space,1))';
    const stackMeta = type > 1.05;
    return openSauceFaces() +
      '@page{size:' + width + 'mm auto;margin:0}' +
      '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      'html,body{margin:0;padding:0;background:#fff;color:#000}' +
      'body{width:' + width + 'mm;font-family:"Open Sauce Sans","Open Sans","Segoe UI",Arial,sans-serif}' +
      'img{max-width:100%}' +
      '.receipt{width:' + width + 'mm;padding:' + v(54) + ' ' + u(114) + ' ' + v(45) + ' ' + u(80) + ';' +
      'background:#fff;color:#000;font-family:inherit;font-weight:700;' +
      'font-size:' + f(40) + ';line-height:1.2;text-align:left;overflow-wrap:break-word}' +
      '.rc-logo{display:block;width:' + u(301) + ';height:' + u(287) + ';object-fit:contain;' +
      'margin:0 0 ' + v(46) + ' calc(50% - ' + u(138) + ');filter:grayscale(1)}' +
      '.rc-head{display:flex;align-items:flex-end;justify-content:space-between;margin:0}' +
      '.rc-token-box{display:flex;align-items:center;flex:0 0 auto;width:' + f(431) + ';height:' + f(88) + ';' +
      'border:' + u(3.5) + ' solid #000;border-radius:' + u(6) + ';padding-left:' + f(39) + '}' +
      '.rc-token{font-size:' + f(60) + ';font-weight:800;line-height:1;letter-spacing:0;' +
      'white-space:nowrap;font-variant-numeric:tabular-nums}' +
      '.rc-billno{font-size:' + f(45) + ';font-weight:800;line-height:1;margin-right:' + u(126) + ';' +
      'letter-spacing:' + f(0.33) + ';white-space:nowrap;font-variant-numeric:tabular-nums}' +
      '.rc-meta{display:grid;grid-template-columns:' + u(617) + ' minmax(0,1fr);' +
      'margin:' + v(20) + ' 0 0 ' + u(-3) + ';font-size:' + f(40) + ';font-weight:700;line-height:' + f(52) + ';' +
      'letter-spacing:' + f(0.56) + '}' +
      '.rc-meta-col{min-width:0}' +
      '.rc-meta-right{text-align:left}' +
      '.rc-meta-single{grid-template-columns:minmax(0,1fr)}' +
      '.rc-block-stacked .rc-meta{grid-template-columns:minmax(0,1fr)}' +
      '.rc-block-stacked .rc-meta-right{text-align:left}' +
      '.rc-block[data-size] .rc-line{white-space:normal;flex-wrap:wrap}' +
      '.rc-block[data-size] .rc-key,.rc-block[data-size] .rc-val{white-space:normal}' +
      '.rc-line{display:flex;gap:' + u(8) + ';align-items:baseline;white-space:nowrap}' +
      '.rc-key{white-space:nowrap}' +
      '.rc-val{min-width:0;font-weight:700;overflow-wrap:anywhere}' +
      '.rc-items{display:block;margin-top:' + v(40) + '}' +
      '.rc-item-head{position:relative;display:grid;grid-template-columns:minmax(0,1fr) ' + u(80) + ' ' + u(281) + ';' +
      'padding:' + v(11.5) + ' 0 ' + v(11.1) + ';font-size:' + f(37) + ';font-weight:700;line-height:1.2;' +
      'letter-spacing:' + f(0.81) + '}' +
      '.rc-item-head::before,.rc-item-head::after{content:"";position:absolute;left:' + u(2) + ';right:' + u(1) + ';' +
      'height:' + u(3.5) + ';background:#000}' +
      '.rc-item-head::before{top:0}' +
      '.rc-item-head::after{bottom:0}' +
      '.rc-item-head span:first-child{margin-left:' + u(-3) + '}' +
      '.rc-item-head span:nth-child(2){text-align:center;transform:translateX(' + f(13.5) + ')}' +
      '.rc-item-head span:nth-child(3){text-align:right;padding-right:' + u(28) + '}' +
      '.rc-item{padding:' + v(20) + ' 0 ' + v(6) + ';break-inside:avoid}' +
      '.rc-main{display:grid;grid-template-columns:minmax(0,1fr) ' + u(80) + ' ' + u(281) + ';align-items:baseline}' +
      '.rc-name{margin-left:' + u(-6) + ';font-size:' + f(51) + ';font-weight:800;line-height:' + f(53) + ';' +
      'letter-spacing:' + f(0.61) + ';overflow-wrap:anywhere}' +
      '.rc-qty{font-size:' + f(51) + ';font-weight:800;line-height:' + f(53) + ';text-align:center;' +
      'transform:translateX(' + f(1) + ');font-variant-numeric:tabular-nums}' +
      '.rc-price{font-size:' + f(51) + ';font-weight:800;line-height:' + f(53) + ';text-align:right;' +
      'white-space:nowrap;padding-right:' + u(10) + ';font-variant-numeric:tabular-nums}' +
      '.rc-addon{display:grid;grid-template-columns:minmax(0,1fr) ' + u(281) + ';padding-left:' + u(36) + ';' +
      'margin-top:' + v(10) + ';font-size:' + f(43) + ';font-weight:700;line-height:' + f(45) + ';' +
      'letter-spacing:' + f(0.34) + '}' +
      '.rc-addon-name{min-width:0;overflow-wrap:anywhere}' +
      '.rc-addon-price{text-align:right;white-space:nowrap;padding-right:' + u(11) + ';font-variant-numeric:tabular-nums}' +
      '.rc-item:nth-child(3) .rc-addon{margin-top:' + v(13) + '}' +
      '.rc-item:nth-child(4){margin-top:' + v(4) + '}' +
      '.rc-item:nth-child(4) .rc-addon{margin-top:' + v(18) + '}' +
      '.rc-item-note{padding-left:' + u(36) + ';margin-top:' + v(10) + ';font-size:' + f(40) + ';font-weight:600;line-height:1.22;overflow-wrap:anywhere}' +
      '.rc-subtotal{display:flex;justify-content:space-between;border-top:' + u(3.5) + ' solid #000;' +
      'margin-top:' + v(18) + ';padding:' + v(7) + ' ' + u(9) + ' 0 0;font-size:' + f(38) + ';font-weight:700;line-height:1.2}' +
      '.rc-subtotal span:first-child{margin-left:' + u(-6) + ';letter-spacing:' + f(0.5) + '}' +
      '.rc-subtotal span:last-child,.rc-adjust span:last-child{text-align:right;white-space:nowrap;' +
      'font-variant-numeric:tabular-nums}' +
      '.rc-adjust{display:flex;justify-content:space-between;margin-top:' + v(8) + ';padding-right:' + u(12) + ';' +
      'font-size:' + f(38) + ';font-weight:700;line-height:1.2}' +
      '.rc-total{display:flex;align-items:baseline;justify-content:space-between;margin:' + v(7) + ' 0 0;' +
      'font-size:' + f(80) + ';font-weight:800;line-height:1;font-variant-numeric:tabular-nums}' +
      '.rc-total span:first-child{font-size:' + f(80) + ';letter-spacing:' + f(3.9) + ';margin-left:' + u(-4) + '}' +
      '.rc-total span:last-child{white-space:nowrap;padding-right:' + u(3) + '}' +
      '.rc-payment{font-size:' + f(35) + ';font-weight:700;margin:' + v(6) + ' 0 0 ' + u(-3) + ';line-height:1.2;' +
      'letter-spacing:' + f(0.36) + '}' +
      '.rc-payline{display:flex;justify-content:space-between;padding-left:' + u(36) + ';' +
      'margin-top:' + v(6) + ';font-size:' + f(35) + ';font-weight:700;line-height:1.2}' +
      '.rc-payline span:last-child{white-space:nowrap;font-variant-numeric:tabular-nums}' +
      '.rc-balance{font-weight:800}' +
      '.rc-note{border:' + u(3.5) + ' solid #000;padding:' + v(14) + ';margin-top:' + v(22) + ';' +
      'font-size:' + f(34) + ';font-weight:700;line-height:1.25}' +
      '.rc-void{border:' + u(3.5) + ' solid #000;text-align:center;font-weight:800;letter-spacing:' + f(6) + ';' +
      'padding:' + v(12) + ';margin:0 0 ' + v(24) + ';font-size:' + f(44) + '}' +
      '.rc-qr{text-align:center;margin-top:' + v(19) + ';break-inside:avoid}' +
      '.rc-qr img{display:block;width:' + u(244) + ';height:' + u(246) + ';margin:0 auto;' +
      'transform:translateX(' + u(-2) + ');image-rendering:pixelated}' +
      '.rc-qr-caption{margin-top:' + v(22) + ';font-size:' + f(33) + ';font-weight:700;line-height:1.2;' +
      'letter-spacing:' + f(0.14) + '}' +
      '.rc-footer{margin-top:' + v(11) + ';text-align:center;font-size:' + f(31) + ';font-weight:700;line-height:1.2;' +
      'letter-spacing:' + f(0.55) + '}' +
      '.rc-footer a{color:#000;text-decoration:none}' +
      '.rc-empty{padding:' + v(20) + ' 0;font-size:' + f(38) + '}' +
      (stackMeta ? '.rc-meta{grid-template-columns:minmax(0,1fr)}.rc-meta-right{text-align:left}' : '') +
      '.receipt[data-logo-align="left"] .rc-logo{margin-left:0}' +
      '.receipt[data-logo-align="right"] .rc-logo{margin-left:auto;margin-right:0}' +
      '.receipt[data-meta-align="center"] .rc-meta-col{text-align:center}' +
      '.receipt[data-meta-align="center"] .rc-line{justify-content:center}' +
      '.receipt[data-meta-align="right"] .rc-meta-col{text-align:right}' +
      '.receipt[data-meta-align="right"] .rc-line{justify-content:flex-end}' +
      '.receipt[data-payment-align="center"] .rc-payment{text-align:center}' +
      '.receipt[data-payment-align="right"] .rc-payment{text-align:right}' +
      '.receipt[data-qr-align="left"] .rc-qr{text-align:left}' +
      '.receipt[data-qr-align="left"] .rc-qr img{margin-left:0}' +
      '.receipt[data-qr-align="right"] .rc-qr{text-align:right}' +
      '.receipt[data-qr-align="right"] .rc-qr img{margin-right:0}' +
      '.receipt[data-footer-align="left"] .rc-footer{text-align:left}' +
      '.receipt[data-footer-align="right"] .rc-footer{text-align:right}' +
      '@media print{body{width:' + width + 'mm}.receipt{width:' + width + 'mm;box-shadow:none}}';
  }

  function cachedDesign() {
    // Old bills were saved before the designer existed, so they carry no
    // design in their snapshot. Use the last saved design from this device.
    try {
      const raw = localStorage.getItem('narius_receipt_design');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function resolveDesign(profile, business) {
    const base = window.NariusReceipt && typeof window.NariusReceipt.normalizeDesign === 'function'
      ? window.NariusReceipt.normalizeDesign
      : (value) => value || {};
    if (profile && profile.receipt_design) return base(profile.receipt_design);
    if (business && business.receipt_design) return base(business.receipt_design);
    const cached = cachedDesign();
    return cached ? base(cached) : base(null);
  }

  function receiptHtml(bill, profile, options) {
    const opts = options || {};
    if (!window.NariusReceipt || typeof window.NariusReceipt.html !== 'function') return '';
    const business = Object.assign({}, bill.business_snapshot || bill.business || {});
    const width = Number(opts.width || (profile && profile.receipt_width) || business.receipt_width || 80) === 58 ? 58 : 80;
    if (profile) {
      if (profile.business_name) business.business_name = profile.business_name;
      if (profile.business_address) business.business_address = profile.business_address;
      if (profile.business_phone) business.business_phone = profile.business_phone;
      if (profile.business_email) business.business_email = profile.business_email;
      if (profile.gst_number) business.gst_number = profile.gst_number;
      if (profile.business_logo_url) business.business_logo_url = profile.business_logo_url;
      if (profile.tax_name) business.tax_name = profile.tax_name;
      if (profile.qr_caption) business.qr_caption = profile.qr_caption;
      if (profile.receipt_width) business.receipt_width = profile.receipt_width;
      // The secure bill QR is compulsory and cannot be disabled by a profile.
      business.show_qr = true;
    }
    const design = resolveDesign(profile, business);
    business.receipt_design = design;
    const body = window.NariusReceipt.html(
      Object.assign({}, bill, { business }),
      { width, business }
    );
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<title>Bill ' + esc(bill.bill_no) + '</title>' +
      '<style>' + receiptCss(width, design) + '</style></head><body>' + body + '</body></html>';
  }

  // A standalone receipt document with the bill QR already inlined, so a
  // preview never shows the blank placeholder while the image loads.
  function receiptHtmlWithQr(bill, profile, options) {
    let html = receiptHtml(bill, profile, options);
    if (!html || !bill || !bill.public_token || !window.NariusQR) return html;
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
    return html;
  }

  function printReceipt(bill, profile, options) {
    if (!bill) return false;
    const html = receiptHtml(bill, profile, options);
    if (!html) return false;
    return printThroughIframe(html, 'bill-' + (bill.id || bill.bill_no), (doc) => {
      // Paint the QR inside the iframe before printing.
      const token = bill.public_token;
      if (token && window.NariusReceipt && window.NariusReceipt.paintQr) {
        try { window.NariusReceipt.paintQr(doc.querySelector('.receipt'), token); } catch (_) {}
      }
    }, options && typeof options.onPrinted === 'function' ? options.onPrinted : null);
  }

  // ---------------------------------------------------------------- iframe

  function printThroughIframe(html, key, beforePrint, onPrinted) {
    const lockKey = String(key || 'print');
    if (locks.has(lockKey)) return false;
    locks.add(lockKey);
    setTimeout(() => locks.delete(lockKey), 2500);

    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);

    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    if (typeof beforePrint === 'function') {
      try { beforePrint(doc); } catch (_) {}
    }

    const cleanup = () => {
      setTimeout(() => { try { frame.remove(); } catch (_) {} }, 1400);
    };

    const fire = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch (_) {}
      cleanup();
      if (typeof onPrinted === 'function') {
        try { onPrinted(); } catch (_) {}
      }
    };

    // Wait for fonts and images (logo + QR) so a printed bill never loses
    // either of them.
    const images = Array.from(doc.images || []);
    const imagesReady = Promise.all(images.map((img) => {
      if (img.complete && img.naturalWidth) return Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
        setTimeout(resolve, 3500);
      });
    }));

    const fontsReady = (doc.fonts && doc.fonts.ready) ? doc.fonts.ready.catch(() => {}) : Promise.resolve();
    Promise.all([fontsReady, imagesReady]).then(() => setTimeout(fire, 140));
    return true;
  }

  function printKot(kot, profile, options) {
    const opts = options || {};
    const html = kotHtml(kot, profile, { width: opts.width || 80, reprint: opts.reprint });
    return printThroughIframe(html, 'kot-' + (kot.id || kot.kot_no));
  }

  window.NariusPrint = {
    kotHtml,
    printKot,
    receiptHtml,
    receiptHtmlWithQr,
    receiptCss,
    printReceipt,
    formatToken,
    money
  };
})();
