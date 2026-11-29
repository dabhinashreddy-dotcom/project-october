// ============================================================================
// NARIUS By Abhinash - WhatsApp sharing
// ============================================================================

(function () {
  'use strict';

  const money = (value) => {
    const n = Number(value) || 0;
    return (n < 0 ? '-₹' : '₹') + Math.abs(n).toFixed(2);
  };

  window.buildBillMessage = function (bill) {
    const lines = [
      '*NARIUS By Abhinash*',
      'Invoice #: ' + (bill.bill_number || '-'),
      'Date: ' + new Date(bill.created_at || Date.now()).toLocaleDateString(),
      ''
    ];

    (bill.items || []).forEach((item) => {
      lines.push('• ' + item.product_name + ' x' + item.quantity + ' — ' + money(item.total));
    });

    lines.push('');
    lines.push('*Total: ' + money(bill.total_amount) + '*');
    if (bill.payment_status && bill.payment_status !== 'paid') {
      lines.push('Status: ' + bill.payment_status.toUpperCase());
    }
    lines.push('');
    lines.push('Thank you for your business!');
    return lines.join('\n');
  };

  window.shareBillWhatsApp = function (phone, bill) {
    const message = window.buildBillMessage(bill);
    const clean = String(phone || '').replace(/[^0-9]/g, '');

    // Indian numbers typed as 10 digits need the 91 country code for wa.me.
    const withCountry = clean.length === 10 ? '91' + clean : clean;

    const url = withCountry
      ? 'https://wa.me/' + withCountry + '?text=' + encodeURIComponent(message)
      : 'https://wa.me/?text=' + encodeURIComponent(message);

    const opened = window.open(url, '_blank', 'noopener');
    if (!opened) window.location.href = url;
  };
})();
