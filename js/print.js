// ============================================================================
// NARIUS By Abhinash - thermal print helpers
//
// Browsers cannot silently choose a physical printer. The reliable method is
// the browser print dialog with "Save as PDF" or an installed 58/80mm driver.
// This helper prints a kitchen ticket through a hidden same-origin iframe, so
// no popup blocker interferes and the main page is never printed by accident.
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

  function orderTypeLabel(type) {
    if (type === 'dine_in') return 'DINE-IN';
    if (type === 'takeaway') return 'TAKEAWAY';
    return '';
  }

  function kotHtml(kot, profile, options) {
    const opts = options || {};
    const width = Number(opts.width) === 58 ? 58 : 80;
    const items = kot.items || [];
    const reprint = !!opts.reprint || Number(kot.print_count) > 0;
    const additional = Number(kot.batch_no) > 1;
    const rows = items.map((item) => {
      const qty = Number(item.quantity != null ? item.quantity : item.qty) || 0;
      const variant = item.variant_name ? '<span class="variant">' + esc(item.variant_name) + '</span>' : '';
      const addons = (item.addons || []).map((a) =>
        '<div class="addon">+ ' + esc(a.option || a.name) + '</div>').join('');
      const note = item.note ? '<div class="item-note">' + esc(item.note) + '</div>' : '';
      return '<div class="item">' +
        '<div class="item-row"><span class="qty">' + qty + '×</span><span class="name">' +
        esc(item.product_name || item.name) + variant + '</span></div>' +
        addons + note + '</div>';
    }).join('');

    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<title>KOT ' + esc(kot.kot_no) + '</title>' +
      '<style>' +
      '@page{size:' + width + 'mm auto;margin:0}' +
      '*{box-sizing:border-box}' +
      'html,body{margin:0;padding:0;background:#fff;color:#000;font-family:"Segoe UI",Arial,sans-serif}' +
      'body{width:' + width + 'mm;padding:' + (width === 58 ? '4mm' : '5mm') + '}' +
      '.head{text-align:center;border-bottom:2px solid #000;padding-bottom:2.4mm;margin-bottom:2.4mm}' +
      '.brand{font-size:12px;letter-spacing:1.2px;text-transform:uppercase}' +
      '.title{font-size:22px;font-weight:800;letter-spacing:0.6px;margin:1mm 0}' +
      '.flags{display:flex;gap:2mm;justify-content:center;flex-wrap:wrap;margin-top:1mm}' +
      '.flag{border:1.6px solid #000;padding:0.8mm 2mm;font-size:11px;font-weight:800;letter-spacing:0.5px}' +
      '.meta{display:flex;justify-content:space-between;gap:3mm;font-size:12px;margin:1mm 0}' +
      '.meta strong{font-size:13px}' +
      '.type{margin:2.4mm 0;border:2px solid #000;padding:2mm;text-align:center;font-size:19px;font-weight:800;letter-spacing:1px}' +
      '.type small{display:block;font-size:12px;font-weight:600;letter-spacing:0;margin-top:0.6mm}' +
      '.items{border-top:2px solid #000;border-bottom:2px solid #000;padding:2mm 0;margin:2mm 0}' +
      '.item{padding:1.6mm 0;border-bottom:1px dashed #999}' +
      '.item:last-child{border-bottom:0}' +
      '.item-row{display:flex;gap:2.5mm;align-items:baseline}' +
      '.qty{font-size:18px;font-weight:800;min-width:10mm}' +
      '.name{font-size:15px;font-weight:700;line-height:1.25;flex:1}' +
      '.variant{display:inline-block;border:1px solid #000;padding:0 1.4mm;margin-left:1.4mm;font-size:11px;font-weight:700;vertical-align:middle}' +
      '.addon{font-size:12.5px;margin-left:12.5mm;margin-top:0.4mm}' +
      '.item-note{font-size:12.5px;margin-left:12.5mm;margin-top:0.8mm;border-left:2px solid #000;padding-left:1.6mm;font-weight:700}' +
      '.note{border:1.6px solid #000;padding:1.8mm;font-size:12.5px;margin:2mm 0;line-height:1.35}' +
      '.note strong{display:block;font-size:11px;letter-spacing:0.6px;text-transform:uppercase;margin-bottom:0.6mm}' +
      '.foot{text-align:center;font-size:10px;color:#333;margin-top:2.4mm;line-height:1.4}' +
      '.reprint{color:#000;font-weight:800}' +
      '</style></head><body>' +
      '<div class="head"><div class="brand">' + esc((profile && profile.business_name) || 'NARIUS By Abhinash') + '</div>' +
      '<div class="title">KITCHEN ORDER TICKET</div>' +
      '<div class="flags">' + (reprint ? '<span class="flag reprint">REPRINT</span>' : '') +
      (additional ? '<span class="flag">ADDITIONAL ITEMS</span>' : '') + '</div></div>' +
      '<div class="meta"><span>KOT <strong>#' + esc(kot.kot_no) + '</strong></span><span>' +
      new Date(kot.created_at || Date.now()).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
      }) + '</span></div>' +
      (kot.order_no ? '<div class="meta"><span>Order <strong>#' + esc(kot.order_no) + '</strong></span>' +
        (Number(kot.batch_no) > 1 ? '<span>Batch ' + Number(kot.batch_no) + '</span>' : '') + '</div>' : '') +
      (orderTypeLabel(kot.order_type)
        ? '<div class="type">' + orderTypeLabel(kot.order_type) +
          (kot.table_no ? '<small>TABLE ' + esc(kot.table_no) + '</small>' : '') + '</div>'
        : '') +
      (kot.customer_name ? '<div class="meta"><span>Customer</span><span><strong>' + esc(kot.customer_name) + '</strong></span></div>' : '') +
      '<div class="items">' + (rows || '<div class="item"><span class="name">No items</span></div>') + '</div>' +
      (kot.notes ? '<div class="note"><strong>Kitchen note</strong>' + esc(kot.notes) + '</div>' : '') +
      '<div class="foot">' + (reprint ? 'REPRINT · ' : '') + 'KOT #' + esc(kot.kot_no) +
      ' · ' + esc(kot.status || 'new').toUpperCase() + '</div>' +
      '</body></html>';
  }

  function printThroughIframe(html, key) {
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

    const cleanup = () => {
      setTimeout(() => { try { frame.remove(); } catch (_) {} }, 1200);
    };

    const fire = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch (_) {}
      cleanup();
    };

    // Give the layout and system fonts a moment to settle before printing.
    setTimeout(() => {
      const ready = frame.contentWindow.document.fonts && frame.contentWindow.document.fonts.ready;
      if (ready && typeof ready.then === 'function') ready.then(() => setTimeout(fire, 120));
      else setTimeout(fire, 160);
    }, 120);

    return true;
  }

  function printKot(kot, profile, options) {
    const opts = options || {};
    const html = kotHtml(kot, profile, { width: opts.width || 80, reprint: opts.reprint });
    return printThroughIframe(html, 'kot-' + (kot.id || kot.kot_no));
  }

  window.NariusPrint = { kotHtml, printKot };
})();
