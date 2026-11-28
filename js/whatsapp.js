// ============================================================================
// NARIUS By Abhinash - WhatsApp Bill Sharing
// ============================================================================

window.shareBillWhatsApp = (phone, bill) => {
  const message = '*NARIUS By Abhinash*\\n*Invoice #:* ' + bill.bill_number + '\\n*Date:* ' + new Date(bill.created_at).toLocaleDateString() + '\\n*Total:* ₹' + bill.total_amount + '\\nThank you for your business!';
  const cleanPhone = phone ? phone.replace(/[^0-9]/g, '') : '';
  const url = cleanPhone ? 'https://wa.me/' + cleanPhone + '?text=' + encodeURIComponent(message) : 'https://wa.me/?text=' + encodeURIComponent(message);
  window.open(url, '_blank');
};
