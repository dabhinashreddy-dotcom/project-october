// ============================================================================
// NARIUS By Abhinash - public bill page
// Reads one bill through a token-protected RPC. No internal IDs are exposed.
// ============================================================================

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const token = params.get('token') || '';
  let data = null;
  let width = 80;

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

  function paymentLabel(method) {
    const map = { cash: 'Cash', upi: 'UPI', card: 'Card', credit: 'Credit', split: 'Split' };
    return map[method] || method || 'Cash';
  }

  function fail(message) {
    const receipt = $('receipt');
    if (receipt) receipt.innerHTML = '<p class="empty-state">' + esc(message) + '</p>';
    const error = $('bill-error');
    if (error) {
      error.hidden = false;
      error.textContent = message;
    }
    document.querySelectorAll('.bill-toolbar-actions .btn').forEach((b) => { b.disabled = true; });
  }

  function render(bill) {
    data = bill;
    const business = bill.business || {};
    width = Number(business.receipt_width) === 58 ? 58 : 80;
    document.title = 'Bill No. ' + bill.bill_no + ' - ' + (business.business_name || 'NARIUS');
    const receipt = $('receipt');
    receipt.dataset.width = String(width);
    document.querySelectorAll('.width-toggle button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.width) === width);
    });

    const items = (bill.items || []).map((item) => {
      const addons = (item.addons || []).map((a) =>
        '<div class="receipt-addon">+ ' + esc(a.option || a.name) + ' ' + money(a.price) + '</div>').join('');
      return '<div class="receipt-item">' +
        '<div class="receipt-item-name">' + esc(item.product_name) +
        (item.variant_name ? ' <em>(' + esc(item.variant_name) + ')</em>' : '') + '</div>' +
        '<div class="receipt-item-line"><span>' + Number(item.quantity) + ' × ' + money(item.unit_price) +
        '</span><span>' + money(item.total) + '</span></div>' + addons + '</div>';
    }).join('');

    const logo = business.business_logo_url
      ? '<img class="receipt-logo" src="' + esc(business.business_logo_url) + '" alt="' + esc(business.business_name || 'Logo') + '">'
      : '';

    const discount = Number(bill.discount_amount) || 0;
    const tax = Number(bill.tax_amount) || 0;

    receipt.innerHTML =
      '<header class="receipt-head">' + logo +
      '<h1>' + esc(business.business_name || 'NARIUS By Abhinash') + '</h1>' +
      (business.business_address ? '<p>' + esc(business.business_address) + '</p>' : '') +
      ([business.business_phone, business.business_email].filter(Boolean).length
        ? '<p>' + esc([business.business_phone, business.business_email].filter(Boolean).join(' | ')) + '</p>' : '') +
      (business.gst_number ? '<p>GSTIN: ' + esc(business.gst_number) + '</p>' : '') +
      '</header>' +
      '<div class="receipt-rule"></div>' +
      '<div class="receipt-meta">' +
      '<div><span>Bill No.</span><strong>' + esc(bill.bill_no) + '</strong></div>' +
      '<div><span>Date</span><span>' + new Date(bill.created_at || bill.bill_date).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      }) + '</span></div>' +
      (bill.customer_name ? '<div><span>Customer</span><span>' + esc(bill.customer_name) + '</span></div>' : '') +
      '</div>' +
      '<div class="receipt-rule"></div>' +
      '<div class="receipt-items">' + (items || '<p class="empty-state">No items.</p>') + '</div>' +
      '<div class="receipt-rule"></div>' +
      '<div class="receipt-totals">' +
      '<div><span>Subtotal</span><span>' + money(bill.subtotal) + '</span></div>' +
      (discount > 0 ? '<div><span>Discount</span><span>-' + money(discount) + '</span></div>' : '') +
      (tax > 0 ? '<div><span>' + esc(business.tax_name || 'Tax') + '</span><span>' + money(tax) + '</span></div>' : '') +
      '<div class="receipt-total"><span>Total</span><span>' + money(bill.total_amount) + '</span></div>' +
      '<div><span>Payment</span><span>' + esc(paymentLabel(bill.payment_method)) +
      (bill.payment_status !== 'paid' ? ' (' + esc(bill.payment_status) + ')' : '') + '</span></div>' +
      '</div>' +
      '<div class="receipt-rule"></div>' +
      '<div class="receipt-qr"><img id="bill-qr" alt="QR code to view this bill"><p>Scan to view bill</p></div>' +
      '<footer class="receipt-footer">' + esc(business.bill_footer || 'Powered via NARIUS By Abhinash') + '</footer>';

    renderQr();
  }

  async function renderQr() {
    const img = $('bill-qr');
    if (!img || !window.NariusQR) return;
    try {
      const url = new URL('bill.html?token=' + encodeURIComponent(token), location.href).href;
      img.src = window.NariusQR.toDataURL(url, {
        margin: 2,
        size: 420,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#FFFFFF' }
      });
    } catch (_) {}
  }

  function pdfBill() {
    return {
      ...data,
      business_snapshot: data.business,
      public_token: token
    };
  }

  function bind() {
    document.querySelectorAll('.width-toggle button').forEach((button) => {
      button.addEventListener('click', () => {
        width = Number(button.dataset.width) === 58 ? 58 : 80;
        $('receipt').dataset.width = String(width);
        document.querySelectorAll('.width-toggle button').forEach((b) => {
          b.classList.toggle('active', b === button);
        });
      });
    });

    $('print-bill')?.addEventListener('click', () => window.print());

    $('download-pdf')?.addEventListener('click', async () => {
      if (!data) return;
      try {
        await window.generatePDFInvoice(pdfBill(), { width });
      } catch (error) {
        fail('Could not create the PDF: ' + error.message);
      }
    });

    $('copy-bill-link')?.addEventListener('click', async () => {
      const url = new URL('bill.html?token=' + encodeURIComponent(token), location.href).href;
      try {
        await navigator.clipboard.writeText(url);
        $('copy-bill-link').textContent = 'Copied';
        setTimeout(() => { $('copy-bill-link').textContent = 'Copy Link'; }, 1800);
      } catch (_) {
        window.prompt('Copy this bill link:', url);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bind();
    if (!token) {
      fail('This bill link is missing its access token.');
      return;
    }
    if (!window.supabaseClient) {
      fail('Could not connect. Check your internet connection and reload.');
      return;
    }
    try {
      const bill = await window.db.getPublicBill(token);
      render(bill);
      if (params.get('print') === '1') {
        setTimeout(() => window.print(), 700);
      }
    } catch (error) {
      fail(error.message || 'This bill could not be loaded.');
    }
  });
})();
