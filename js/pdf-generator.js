// ============================================================================
// PDF Invoice Generation (jsPDF)
// ============================================================================

window.generatePDFInvoice = async (bill) => {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [80, 200] // 80mm thermal receipt width
  });

  const businessName = 'Waffle Bill POS';
  const billNo = bill.bill_number || 'INV-' + Date.now();
  const date = new Date(bill.created_at || Date.now()).toLocaleString();

  // Header
  doc.setFontSize(16);
  doc.setTextColor(245, 215, 110);
  doc.text(businessName, 40, 10, { align: 'center' });

  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text('Invoice #: ' + billNo, 40, 18, { align: 'center' });
  doc.text(date, 40, 24, { align: 'center' });

  // Customer info
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('Customer: ' + (bill.customer_name || 'Walk-in'), 10, 34);
  doc.text('Phone: ' + (bill.customer_phone || 'N/A'), 10, 40);

  // Items table header
  doc.setFontSize(9);
  doc.text('Item', 10, 50);
  doc.text('Qty', 45, 50);
  doc.text('Price', 60, 50);
  doc.text('Total', 75, 50);

  let y = 56;
  let subtotal = 0;
  let tax = 0;

  (bill.items || []).forEach(item => {
    doc.text(item.product_name, 10, y);
    doc.text(String(item.quantity), 45, y);
    doc.text('₹' + item.unit_price.toFixed(2), 60, y);
    doc.text('₹' + item.total.toFixed(2), 75, y, { align: 'right' });
    subtotal += item.unit_price * item.quantity;
    tax += item.tax_amount || 0;
    y += 6;
  });

  // Totals
  doc.setFontSize(10);
  doc.text('Subtotal: ₹' + subtotal.toFixed(2), 10, y + 5);
  doc.text('Tax: ₹' + tax.toFixed(2), 10, y + 12);
  doc.setFontSize(12);
  doc.setTextColor(245, 215, 110);
  doc.text('Total: ₹' + bill.total_amount.toFixed(2), 10, y + 20);

  // Footer
  doc.setFontSize(8);
  doc.setTextColor(100, 100, 100);
  doc.text('Thank you for your business!', 40, y + 35, { align: 'center' });

  // Save PDF
  doc.save(`bill-${billNo}.pdf`);
};