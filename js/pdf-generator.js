// ============================================================================
// NARIUS By Abhinash - PDF invoice (jsPDF)
// jsPDF's built-in fonts do not include the rupee glyph, so receipts use "Rs."
// ============================================================================

(function () {
  'use strict';

  const money = (value) => 'Rs. ' + (Number(value) || 0).toFixed(2);

  function truncate(text, max) {
    const value = String(text == null ? '' : text);
    return value.length > max ? value.slice(0, max - 1) + '…' : value;
  }

  window.generatePDFInvoice = function (bill) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      throw new Error('PDF library not loaded');
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, 297] });
    const pageWidth = 80;
    const left = 6;
    const right = pageWidth - 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('NARIUS By Abhinash', pageWidth / 2, 12, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(90, 90, 90);
    doc.text('Invoice #: ' + (bill.bill_number || '-'), pageWidth / 2, 18, { align: 'center' });
    doc.text(new Date(bill.created_at || Date.now()).toLocaleString(), pageWidth / 2, 22, { align: 'center' });

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(9);
    doc.text('Customer: ' + truncate(bill.customer_name || 'Walk-in', 32), left, 30);
    doc.text('Phone: ' + truncate(bill.customer_phone || 'N/A', 32), left, 35);

    let y = 44;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('Item', left, y);
    doc.text('Qty', 44, y, { align: 'right' });
    doc.text('Rate', 56, y, { align: 'right' });
    doc.text('Total', right, y, { align: 'right' });
    doc.setDrawColor(200, 200, 200);
    doc.line(left, y + 1.5, right, y + 1.5);
    y += 6;

    doc.setFont('helvetica', 'normal');
    const items = bill.items || [];
    for (const item of items) {
      if (y > 250) {
        doc.addPage();
        y = 16;
      }
      const name = truncate(item.product_name, 22);
      doc.text(name, left, y);
      doc.text(String(item.quantity), 44, y, { align: 'right' });
      doc.text(money(item.unit_price), 56, y, { align: 'right' });
      doc.text(money(item.total), right, y, { align: 'right' });
      y += 5;
    }

    y += 2;
    doc.line(left, y, right, y);
    y += 6;

    const subtotal = Number(bill.subtotal) || 0;
    const discount = Number(bill.discount_amount) || 0;
    const tax = Number(bill.tax_amount) || 0;
    const total = Number(bill.total_amount) || 0;

    doc.text('Subtotal', left, y);
    doc.text(money(subtotal), right, y, { align: 'right' });
    y += 5;
    doc.text('Discount', left, y);
    doc.text(money(discount), right, y, { align: 'right' });
    y += 5;
    doc.text('Tax', left, y);
    doc.text(money(tax), right, y, { align: 'right' });
    y += 7;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Total', left, y);
    doc.text(money(total), right, y, { align: 'right' });
    y += 8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(90, 90, 90);
    doc.text('Payment: ' + (bill.payment_method || '-') + ' (' + (bill.payment_status || '-') + ')', left, y);
    if (bill.notes) {
      y += 5;
      doc.text(doc.splitTextToSize('Note: ' + bill.notes, right - left), left, y);
    }

    doc.setTextColor(120, 120, 120);
    doc.text('Thank you for your business!', pageWidth / 2, 285, { align: 'center' });

    doc.save('narius-bill-' + (bill.bill_number || Date.now()) + '.pdf');
  };
})();
