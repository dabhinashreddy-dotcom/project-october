// ============================================================================
// NARIUS By Abhinash - PDF invoice
// Page height is computed from the real content, so a 58mm or 80mm receipt
// never prints a long empty tail. jsPDF core fonts have no rupee glyph, so the
// PDF uses "Rs." while the on-screen/thermal receipt uses the rupee symbol.
// ============================================================================

(function () {
  'use strict';

  const PT_TO_MM = 0.3528;

  function money(value) {
    const n = Number(value) || 0;
    return (n < 0 ? '-Rs. ' : 'Rs. ') + Math.abs(n).toFixed(2);
  }

  function esc(value) {
    return String(value == null ? '' : value);
  }

  function normalize(bill) {
    const business = bill.business_snapshot || bill.business || {};
    return {
      business,
      bill_no: bill.bill_no != null ? bill.bill_no : bill.bill_number,
      created_at: bill.created_at || bill.bill_date || new Date().toISOString(),
      customer_name: bill.customer_name || 'Walk-in',
      customer_phone: bill.customer_phone || '',
      items: bill.items || [],
      subtotal: Number(bill.subtotal) || 0,
      discount: Number(bill.discount_amount) || 0,
      tax: Number(bill.tax_amount) || 0,
      total: Number(bill.total_amount) || 0,
      payment_method: bill.payment_method || 'cash',
      payment_status: bill.payment_status || 'paid',
      payments: bill.payments || [],
      token: bill.public_token || '',
      notes: bill.notes || ''
    };
  }

  function paymentLabel(method) {
    const map = { cash: 'Cash', upi: 'UPI', card: 'Card', credit: 'Credit', split: 'Split payment' };
    return map[method] || method || 'Cash';
  }

  async function toDataUrl(url) {
    if (!url) return null;
    try {
      const response = await fetch(url, { mode: 'cors' });
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (_) {
      return null;
    }
  }

  function publicBillUrl(token) {
    if (!token) return '';
    return new URL('bill.html?token=' + encodeURIComponent(token), location.href).href;
  }

  async function qrDataUrl(token) {
    if (!token || !window.NariusQR || typeof window.NariusQR.toDataURL !== 'function') return null;
    try {
      return await window.NariusQR.toDataURL(publicBillUrl(token), {
        margin: 2,
        size: 480,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#FFFFFF' }
      });
    } catch (_) {
      return null;
    }
  }

  async function build(bill, options) {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF library not loaded.');
    const data = normalize(bill);
    const width = Number(options && options.width) || Number(data.business.receipt_width) || 80;
    const W = width <= 60 ? 58 : 80;
    const margin = W === 58 ? 3.5 : 5;
    const contentWidth = W - margin * 2;

    const [logo, qr] = await Promise.all([
      toDataUrl(data.business.business_logo_url),
      qrDataUrl(data.token)
    ]);

    const measure = new window.jspdf.jsPDF({ unit: 'mm', format: [80, 400] });
    function wrap(text, size, style) {
      measure.setFont('helvetica', style || 'normal');
      measure.setFontSize(size);
      return measure.splitTextToSize(esc(text), contentWidth);
    }

    // Draws (or only measures) the receipt and returns the final height.
    function layout(doc) {
      let y = margin;
      const lineHeight = (size) => size * PT_TO_MM * 1.22;

      function text(value, opts) {
        const o = opts || {};
        const size = o.size || 8;
        const style = o.style || 'normal';
        const align = o.align || 'left';
        const color = o.color || [20, 20, 20];
        const lines = wrap(value, size, style);
        lines.forEach((line) => {
          const h = lineHeight(size);
          if (doc) {
            doc.setFont('helvetica', style);
            doc.setFontSize(size);
            doc.setTextColor(color[0], color[1], color[2]);
            const x = align === 'center' ? W / 2 : align === 'right' ? W - margin : margin;
            doc.text(line, x, y + h * 0.78, { align });
          }
          y += h;
        });
        y += o.gap != null ? o.gap : 0.8;
      }

      function row(left, right, opts) {
        const o = opts || {};
        const size = o.size || 8;
        const h = lineHeight(size);
        if (doc) {
          doc.setFont('helvetica', o.style || 'normal');
          doc.setFontSize(size);
          doc.setTextColor(20, 20, 20);
          doc.text(esc(left), margin, y + h * 0.78);
          doc.setFont('helvetica', o.rightStyle || o.style || 'normal');
          doc.text(esc(right), W - margin, y + h * 0.78, { align: 'right' });
        }
        y += h + (o.gap != null ? o.gap : 0.6);
      }

      function divider(gap) {
        if (doc) {
          doc.setDrawColor(180, 180, 180);
          doc.setLineWidth(0.15);
          doc.line(margin, y, W - margin, y);
        }
        y += 1.6 + (gap || 0);
      }

      // Logo
      if (logo) {
        const logoH = W === 58 ? 13 : 16;
        const logoW = Math.min(contentWidth * 0.55, logoH * 2.4);
        if (doc) {
          try { doc.addImage(logo, (W - logoW) / 2, y, logoW, logoH, undefined, 'FAST'); } catch (_) {}
        }
        y += logoH + 2;
      }

      const business = data.business;
      text(business.business_name || 'NARIUS By Abhinash', { size: W === 58 ? 10 : 11.5, style: 'bold', align: 'center', gap: 0.5 });
      if (business.business_address) {
        text(business.business_address, { size: W === 58 ? 6.6 : 7.2, align: 'center', color: [70, 70, 70], gap: 0.3 });
      }
      const contact = [business.business_phone, business.business_email].filter(Boolean).join('  |  ');
      if (contact) text(contact, { size: 6.8, align: 'center', color: [70, 70, 70], gap: 0.3 });
      if (business.gst_number) text('GSTIN: ' + business.gst_number, { size: 6.8, align: 'center', color: [70, 70, 70], gap: 0.5 });

      divider(0.4);

      row('Bill No. ' + esc(data.bill_no), new Date(data.created_at).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      }), { size: 7.4, style: 'bold', rightStyle: 'normal', gap: 0.4 });

      if (data.customer_name && data.customer_name !== 'Walk-in') {
        text('Customer: ' + data.customer_name, { size: 7.2, gap: 0.2 });
      }
      if (data.customer_phone) text('Phone: ' + data.customer_phone, { size: 7.2, gap: 0.3 });

      divider(0.6);

      // Items
      data.items.forEach((item) => {
        const name = esc(item.product_name) + (item.variant_name ? ' (' + esc(item.variant_name) + ')' : '');
        text(name, { size: W === 58 ? 7.4 : 8, style: 'bold', gap: 0.15 });
        const qty = Number(item.quantity) || 0;
        const unit = Number(item.unit_price) || 0;
        row(qty + ' x ' + money(unit), money(item.total), { size: 7.2, gap: 0.2 });
        (item.addons || []).forEach((addon) => {
          text('+ ' + esc(addon.option || addon.name) + '  ' + money(addon.price),
            { size: 6.4, color: [95, 95, 95], gap: 0.1 });
        });
        y += 0.9;
      });

      divider(0.5);

      row('Subtotal', money(data.subtotal), { size: 7.6, gap: 0.3 });
      if (data.discount > 0) row('Discount', '-' + money(data.discount), { size: 7.6, gap: 0.3 });
      if (data.tax > 0) {
        row((business.tax_name || 'Tax'), money(data.tax), { size: 7.6, gap: 0.3 });
      }
      divider(0.3);
      row('TOTAL', money(data.total), { size: W === 58 ? 9.2 : 10, style: 'bold', gap: 0.5 });

      const payLabel = paymentLabel(data.payment_method);
      row('Payment', payLabel + (data.payment_status !== 'paid' ? ' (' + data.payment_status + ')' : ''),
        { size: 7.2, gap: 0.2 });
      if (data.payments && data.payments.length > 1) {
        data.payments.forEach((p) => {
          row('  ' + paymentLabel(p.method), money(p.amount), { size: 6.6, gap: 0.1 });
        });
      }
      if (data.notes) text('Note: ' + data.notes, { size: 6.6, color: [90, 90, 90], gap: 0.3 });

      divider(0.6);

      if (qr) {
        const size = W === 58 ? 19 : 23;
        if (doc) {
          try { doc.addImage(qr, (W - size) / 2, y, size, size, undefined, 'FAST'); } catch (_) {}
        }
        y += size + 1;
        text('Scan to view bill', { size: 6.6, align: 'center', color: [70, 70, 70], gap: 0.2 });
      }

      text(business.bill_footer || 'Powered via NARIUS By Abhinash', {
        size: 6.2, align: 'center', color: [125, 125, 125], gap: 0
      });

      return y + margin;
    }

    const height = Math.max(layout(null), 90);
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: [W, height], orientation: 'portrait' });
    layout(doc);

    const businessName = String(data.business.business_name || 'NARIUS').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
    return { doc, filename: (businessName || 'NARIUS') + '-Bill-' + data.bill_no + '.pdf' };
  }

  window.generatePDFInvoice = async function (bill, options) {
    const { doc, filename } = await build(bill, options);
    doc.save(filename);
    return doc;
  };

  window.buildBillPdf = build;

  window.billPdfBlob = async function (bill, options) {
    const { doc } = await build(bill, options);
    return doc.output('blob');
  };

  window.billPublicUrl = publicBillUrl;
})();
