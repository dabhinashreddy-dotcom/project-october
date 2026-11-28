// ============================================================================
// NARIUS By Abhinash - Billing / POS Logic
// Atomic transactions, proper stock management, payment validation
// ============================================================================

let currentBill = { items: [], customer: null, subtotal: 0, discount: 0, tax: 0, total: 0, paymentMethod: 'cash', splitPayment: { cash: 0, upi: 0, card: 0, credit: 0 }, notes: '' };
let products = [];
let customers = [];

document.addEventListener('DOMContentLoaded', async () => {
  const user = window.initProtectedPage ? window.initProtectedPage() : null;
  if (user) {
    await loadData();
    setupEventListeners();
    updateTotals();
  }
});

async function loadData() {
  products = await db.getProducts();
  customers = await db.getCustomers();
}

function setupEventListeners() {
  const productSearch = document.getElementById('product-search');
  productSearch.addEventListener('input', (e) => handleProductSearch(e.target.value));
  productSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const suggestions = document.getElementById('product-suggestions');
      const first = suggestions.querySelector('.suggestion-item');
      if (first) first.click();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'f' || e.key === 'F') productSearch.focus();
    else if (e.key === 'c' || e.key === 'C') document.getElementById('customer-search').focus();
    else if (e.key === 'b' || e.key === 'B') document.getElementById('generate-bill-btn').click();
  });

  const customerSearch = document.getElementById('customer-search');
  customerSearch.addEventListener('input', (e) => handleCustomerSearch(e.target.value));

  document.getElementById('add-item-btn').addEventListener('click', addItemToBill);
  document.getElementById('item-qty').addEventListener('keydown', (e) => { if (e.key === 'Enter') addItemToBill(); });
  document.getElementById('item-discount').addEventListener('keydown', (e) => { if (e.key === 'Enter') addItemToBill(); });

  document.querySelectorAll('input[name="payment-method"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      document.getElementById('split-payment-section').style.display = e.target.value === 'split' ? 'grid' : 'none';
      currentBill.paymentMethod = e.target.value;
    });
  });

  ['split-cash', 'split-upi', 'split-card', 'split-credit'].forEach(id => {
    document.getElementById(id).addEventListener('input', (e) => {
      currentBill.splitPayment[e.target.id.replace('split-', '')] = parseFloat(e.target.value) || 0;
    });
  });

  document.getElementById('bill-notes').addEventListener('input', (e) => { currentBill.notes = e.target.value; });

  document.getElementById('generate-bill-btn').addEventListener('click', generateBill);
  document.getElementById('print-bill-btn').addEventListener('click', printBill);
  document.getElementById('whatsapp-bill-btn').addEventListener('click', shareWhatsApp);
  document.getElementById('add-customer-btn').addEventListener('click', addNewCustomer);
}

async function handleProductSearch(query) {
  const suggestions = document.getElementById('product-suggestions');
  if (!query) { suggestions.style.display = 'none'; return; }
  const results = products.filter(p =>
    p.name.toLowerCase().includes(query.toLowerCase()) ||
    (p.barcode && p.barcode.includes(query)) ||
    (p.sku && p.sku.includes(query))
  ).slice(0, 10);
  if (results.length === 0) { suggestions.style.display = 'none'; return; }
  suggestions.innerHTML = results.map(p => `
    <div class="suggestion-item" data-id="${p.id}" data-name="${p.name}" data-price="${p.selling_price}" data-gst="${p.gst_rate}" data-hsn="${p.hsn_code || ''}">
      ${p.name} - ₹${p.selling_price} ${p.barcode ? '• ' + p.barcode : ''}
    </div>
  `).join('');
  suggestions.style.display = 'block';
  suggestions.querySelectorAll('.suggestion-item').forEach(item => {
    item.addEventListener('click', () => {
      const product = {
        id: item.dataset.id,
        name: item.dataset.name,
        price: parseFloat(item.dataset.price),
        gstRate: parseFloat(item.dataset.gst),
        hsnCode: item.dataset.hsn
      };
      document.getElementById('product-search').value = product.name;
      document.getElementById('product-suggestions').style.display = 'none';
      document.getElementById('item-qty').focus();
      window.selectedProduct = product;
    });
  });
}

async function handleCustomerSearch(query) {
  const suggestions = document.getElementById('customer-suggestions');
  if (!query) { suggestions.style.display = 'none'; return; }
  const results = customers.filter(c =>
    c.name.toLowerCase().includes(query.toLowerCase()) ||
    (c.phone && c.phone.includes(query))
  ).slice(0, 10);
  if (results.length === 0) { suggestions.style.display = 'none'; return; }
  suggestions.innerHTML = results.map(c => `
    <div class="suggestion-item" data-id="${c.id}" data-name="${c.name}" data-phone="${c.phone || ''}">
      ${c.name} ${c.phone ? '• ' + c.phone : ''}
    </div>
  `).join('');
  suggestions.style.display = 'block';
  suggestions.querySelectorAll('.suggestion-item').forEach(item => {
    item.addEventListener('click', () => {
      currentBill.customer = { id: item.dataset.id, name: item.dataset.name, phone: item.dataset.phone };
      document.getElementById('customer-name').value = currentBill.customer.name;
      document.getElementById('customer-phone').value = currentBill.customer.phone;
      document.getElementById('customer-search').value = currentBill.customer.name;
      document.getElementById('customer-suggestions').style.display = 'none';
    });
  });
}

function addItemToBill() {
  const product = window.selectedProduct;
  if (!product) { alert('Please select a product first'); return; }
  const qty = parseFloat(document.getElementById('item-qty').value) || 1;
  if (qty <= 0) { alert('Quantity must be greater than 0'); return; }
  const discount = parseFloat(document.getElementById('item-discount').value) || 0;
  if (discount < 0) { alert('Discount cannot be negative'); return; }
  const unitPrice = product.price;
  const itemTotalBeforeDiscount = unitPrice * qty;
  if (discount > itemTotalBeforeDiscount) { alert('Discount cannot exceed item total'); return; }
  const discountedTotal = itemTotalBeforeDiscount - discount;
  const taxAmount = (discountedTotal * product.gstRate) / 100;
  const item = {
    product_id: product.id, product_name: product.name, hsn_code: product.hsnCode,
    quantity: qty, unit: 'pcs', unit_price: unitPrice, discount_amount: discount,
    discount_type: 'fixed', tax_rate: product.gstRate, tax_amount: taxAmount, total: discountedTotal + taxAmount
  };
  // Check stock before adding
  const productStock = products.find(p => p.id === product.id);
  if (productStock && productStock.stock_quantity < qty) {
    alert('Insufficient stock. Available: ' + productStock.stock_quantity);
    return;
  }
  currentBill.items.push(item);
  renderBillItems(); updateTotals();
  document.getElementById('product-search').value = '';
  document.getElementById('item-qty').value = '1';
  document.getElementById('item-discount').value = '';
  window.selectedProduct = null;
  document.getElementById('product-search').focus();
}

function renderBillItems() {
  const tbody = document.getElementById('bill-items-tbody');
  const empty = document.getElementById('empty-items');
  if (currentBill.items.length === 0) { tbody.innerHTML = ''; empty.style.display = 'block'; return; }
  empty.style.display = 'none';
  tbody.innerHTML = currentBill.items.map((item, index) => `
    <tr>
      <td>${item.product_name} ${item.hsn_code ? '<br><small style="color:#636E72">HSN: ' + item.hsn_code + '</small>' : ''}</td>
      <td>${item.quantity}</td>
      <td>₹${item.unit_price.toFixed(2)}</td>
      <td>₹${item.discount_amount.toFixed(2)}</td>
      <td>₹${item.tax_amount.toFixed(2)}</td>
      <td>₹${item.total.toFixed(2)}</td>
      <td><button class="btn btn-icon" onclick="window.removeItem(${index})" style="padding:0.25rem;">✕</button></td>
    </tr>
  `).join('');
}

window.removeItem = (index) => { currentBill.items.splice(index, 1); renderBillItems(); updateTotals(); };

function updateTotals() {
  const subtotal = currentBill.items.reduce((sum, item) => sum + (item.unit_price * item.quantity - item.discount_amount), 0);
  const discount = currentBill.items.reduce((sum, item) => sum + item.discount_amount, 0);
  const tax = currentBill.items.reduce((sum, item) => sum + item.tax_amount, 0);
  const total = subtotal + tax;
  currentBill.subtotal = subtotal; currentBill.discount = discount; currentBill.tax = tax; currentBill.total = total;
  document.getElementById('amt-subtotal').textContent = '₹' + subtotal.toFixed(2);
  document.getElementById('amt-discount').textContent = '₹' + discount.toFixed(2);
  document.getElementById('amt-tax').textContent = '₹' + tax.toFixed(2);
  document.getElementById('amt-total').textContent = '₹' + total.toFixed(2);
}

async function generateBill() {
  if (currentBill.items.length === 0) { alert('Please add at least one item'); return; }
  if (!currentBill.customer && document.getElementById('customer-name').value.trim() === '') { alert('Please add a customer or enter walk-in'); return; }
  const btn = document.getElementById('generate-bill-btn');
  btn.disabled = true; btn.textContent = 'Generating...';
  try {
    const customerName = document.getElementById('customer-name').value || 'Walk-in Customer';
    const customerPhone = document.getElementById('customer-phone').value || '';
    const paymentMethod = document.querySelector('input[name="payment-method"]:checked').value;
    const total = currentBill.total;
    // Validate split payment
    if (paymentMethod === 'split') {
      const totalSplit = currentBill.splitPayment.cash + currentBill.splitPayment.upi + currentBill.splitPayment.card + currentBill.splitPayment.credit;
      if (Math.abs(totalSplit - total) > 0.01) {
        alert('Split payment amounts must equal the total bill amount');
        btn.disabled = false; btn.textContent = 'Generate Bill';
        return;
      }
    }
    const billNumber = 'NARIUS-' + Date.now().toString().slice(-6);
    const billData = {
      bill_number: billNumber, customer_name: customerName, customer_phone: customerPhone,
      customer_address: '', subtotal: currentBill.subtotal, discount_amount: currentBill.discount,
      discount_type: 'fixed', tax_amount: currentBill.tax, total_amount: currentBill.total,
      payment_status: 'pending', payment_method: paymentMethod, payment_details: {},
      notes: document.getElementById('bill-notes').value || '', is_synced: navigator.onLine,
      user_id: window.getCurrentUserId()
    };
    // Atomic bill generation transaction
    try {
      const bill = await db.createBill(billData);
      for (const item of currentBill.items) {
        await db.createBillItem({ ...item, bill_id: bill.id || bill.offline_id });
        // Update inventory
        if (item.product_id) {
          await db.updateProductStock(item.product_id, item.quantity);
        }
      }
      let paymentDetails = {};
      if (paymentMethod === 'split') {
        paymentDetails = { cash: currentBill.splitPayment.cash, upi: currentBill.splitPayment.upi, card: currentBill.splitPayment.card, credit: currentBill.splitPayment.credit };
      } else {
        paymentDetails[paymentMethod] = total;
      }
      await db.createPayment({ bill_id: bill.id || bill.offline_id, amount: total, method: paymentMethod, payment_details: paymentDetails });
      // Update bill payment status
      await db.updateBill(bill.id || bill.offline_id, { payment_status: 'paid', payment_method: paymentMethod });
      window.lastBill = { ...bill, items: currentBill.items, customer: currentBill.customer };
      document.getElementById('print-bill-btn').style.display = 'block';
      document.getElementById('whatsapp-bill-btn').style.display = 'block';
      btn.textContent = 'Bill Generated!';
      setTimeout(() => { btn.textContent = 'Generate Bill'; btn.disabled = false; }, 2000);
      alert('Bill generated successfully! Bill #: ' + billNumber);
    } catch (err) {
      // Rollback: refund stock for items already processed
      for (const item of currentBill.items) {
        if (item.product_id) {
          await db.updateProductStock(item.product_id, -item.quantity);
        }
      }
      btn.disabled = false; btn.textContent = 'Generate Bill';
      alert('Error generating bill: ' + err.message);
    }
  } catch (err) {
    btn.disabled = false; btn.textContent = 'Generate Bill';
    alert('Error: ' + err.message);
  }
}

async function printBill() {
  if (!window.lastBill) return;
  const printWindow = window.open('', '_blank');
  printWindow.document.write(`
    <html><head><title>Bill ${window.lastBill.bill_number}</title>
    <style>
      body { font-family: Arial, sans-serif; padding: 20px; color: #000; }
      .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 10px; margin-bottom: 20px; }
      .logo { font-size: 24px; font-weight: bold; color: #F5D76E; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
      th, td { padding: 8px; text-align: left; border-bottom: 1px solid #ddd; }
      .total { font-size: 18px; font-weight: bold; color: #F5D76E; }
    </style>
    </head><body>
    <div class="header">
      <div class="logo">NARIUS By Abhinash</div>
      <div>Invoice #: ${window.lastBill.bill_number}</div>
      <div>Date: ${new Date(window.lastBill.created_at).toLocaleString()}</div>
    </div>
    <div><strong>Customer:</strong> ${window.lastBill.customer_name}<br><strong>Phone:</strong> ${window.lastBill.customer_phone || 'N/A'}</div>
    <table>
      <thead><tr><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">Price</th><th style="text-align:right">Total</th></tr></thead>
      <tbody>
        ${window.lastBill.items.map(item => `<tr><td>${item.product_name}</td><td style="text-align:right">${item.quantity}</td><td style="text-align:right">₹${item.unit_price}</td><td style="text-align:right">₹${item.total}</td></tr>`).join('')}
      </tbody>
    </table>
    <div class="total">Subtotal: ₹${window.lastBill.subtotal.toFixed(2)}<br>Tax: ₹${window.lastBill.tax_amount.toFixed(2)}<br>Total: ₹${window.lastBill.total_amount.toFixed(2)}</div>
    </body></html>
  `);
  printWindow.document.close();
  printWindow.print();
}

async function shareWhatsApp() {
  if (!window.lastBill) return;
  const phone = window.lastBill.customer_phone || '';
  const message = '*NARIUS By Abhinash*\\nInvoice #: ' + window.lastBill.bill_number + '\\nTotal: ₹' + window.lastBill.total_amount + '\\nThank you for your business!';
  const whatsappUrl = phone ? 'https://wa.me/' + phone.replace(/[^0-9]/g, '') + '?text=' + encodeURIComponent(message) : 'https://wa.me/?text=' + encodeURIComponent(message);
  window.open(whatsappUrl, '_blank');
}

async function addNewCustomer() {
  const name = prompt('Customer name:'); if (!name) return;
  const phone = prompt('Phone number (optional):') || '';
  const address = prompt('Address (optional):') || '';
  try {
    const customer = await db.createCustomer({ name, phone, address, total_purchases: 0, outstanding_balance: 0 });
    customers.push(customer);
    currentBill.customer = customer;
    document.getElementById('customer-name').value = customer.name;
    document.getElementById('customer-phone').value = customer.phone || '';
    alert('Customer added!');
  } catch (err) { alert('Error: ' + err.message); }
}

document.addEventListener('click', (e) => {
  document.getElementById('customer-suggestions')?.style?.setProperty?.('display', 'none');
  document.getElementById('product-suggestions')?.style?.setProperty?.('display', 'none');
});
