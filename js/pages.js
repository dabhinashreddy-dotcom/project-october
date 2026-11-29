// ============================================================================
// NARIUS By Abhinash - Page controllers
// Each page sets <body data-page="..."> and this file wires that page.
// ============================================================================

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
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

  function toast(message, kind) {
    let el = $('narius-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'narius-toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.className = 'toast'; }, 3400);
  }

  function badge(status) {
    const value = String(status || 'pending');
    const cls = value === 'paid' ? 'badge-success'
      : value === 'partial' ? 'badge-warning'
      : value === 'offline' ? 'badge-info'
      : 'badge-danger';
    return '<span class="badge ' + cls + '">' + esc(value) + '</span>';
  }

  function table(headers, rows) {
    return '<table class="data-table"><thead><tr>' +
      headers.map((h) => '<th>' + esc(h) + '</th>').join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }

  function empty(message) {
    return '<p class="empty-state">' + esc(message) + '</p>';
  }

  function client() {
    return window.supabaseClient;
  }

  async function fetchAll(tableName, orderColumn) {
    let query = client().from(tableName).select('*');
    if (orderColumn) query = query.order(orderColumn, { ascending: false });
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  // ------------------------------------------------------------------ sales

  async function salesPage() {
    const container = $('sales-table-container');
    const search = $('sales-search');
    let bills = await window.db.getBills();

    const render = (filter) => {
      const term = String(filter || '').trim().toLowerCase();
      const rows = bills
        .filter((b) => !term ||
          String(b.bill_number || '').toLowerCase().includes(term) ||
          String(b.customer_name || '').toLowerCase().includes(term) ||
          String(b.customer_phone || '').includes(term))
        .map((bill) =>
          '<tr>' +
          '<td>' + esc(bill.bill_number) + (bill._offline ? ' <span class="badge badge-warning">offline</span>' : '') + '</td>' +
          '<td>' + esc(bill.customer_name || 'Walk-in') + '</td>' +
          '<td>' + new Date(bill.created_at || bill.bill_date || Date.now()).toLocaleDateString() + '</td>' +
          '<td>' + money(bill.total_amount) + '</td>' +
          '<td>' + esc(bill.payment_method || '-') + '</td>' +
          '<td>' + badge(bill.payment_status) + '</td>' +
          '<td class="text-right">' +
          '<button class="btn btn-outline btn-small" data-print="' + esc(bill.id) + '">PDF</button> ' +
          '<button class="btn btn-outline btn-small" data-whatsapp="' + esc(bill.id) + '">WhatsApp</button>' +
          '</td>' +
          '</tr>');

      if (!container) return;
      container.innerHTML = rows.length
        ? table(['Bill #', 'Customer', 'Date', 'Amount', 'Method', 'Status', ''], rows)
        : empty('No sales found.');

      container.querySelectorAll('[data-print]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.print, (bill, items) => {
          if (typeof window.generatePDFInvoice !== 'function') {
            toast('PDF library did not load. Check your connection and reload.', 'error');
            return;
          }
          window.generatePDFInvoice({ ...bill, items });
        }));
      });

      container.querySelectorAll('[data-whatsapp]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.whatsapp, (bill, items) => {
          if (typeof window.shareBillWhatsApp !== 'function') {
            toast('WhatsApp helper did not load. Check your connection and reload.', 'error');
            return;
          }
          window.shareBillWhatsApp(bill.customer_phone, { ...bill, items });
        }));
      });
    };

    const withBill = async (id, callback) => {
      try {
        const bill = bills.find((b) => String(b.id) === String(id));
        if (!bill) return;
        const items = await window.db.getBillItems(id);
        callback(bill, items);
      } catch (error) {
        toast('Could not load bill: ' + error.message, 'error');
      }
    };

    if (search) search.addEventListener('input', (e) => render(e.target.value));
    render('');
  }

  // -------------------------------------------------------------- customers

  async function customersPage() {
    const container = $('customers-table-container');
    const form = $('customer-form');

    const load = async () => {
      const customers = await window.db.getCustomers();
      if (!container) return;
      if (!customers.length) {
        container.innerHTML = empty('No customers yet. Add your first one above.');
        return;
      }
      container.innerHTML = table(
        ['Name', 'Phone', 'Purchases', 'Outstanding', ''],
        customers.map((c) =>
          '<tr>' +
          '<td>' + esc(c.name) + '</td>' +
          '<td>' + esc(c.phone || '-') + '</td>' +
          '<td>' + money(c.total_purchases) + '</td>' +
          '<td>' + money(c.outstanding_balance) + '</td>' +
          '<td class="text-right">' +
          '<a class="btn btn-outline btn-small" href="customer-details.html?id=' + encodeURIComponent(c.id) + '">View</a> ' +
          '<button class="btn btn-danger btn-small" data-delete="' + esc(c.id) + '">Delete</button>' +
          '</td>' +
          '</tr>')
      );

      container.querySelectorAll('[data-delete]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm('Delete this customer? Their bills are kept but unlinked.')) return;
          try {
            await window.db.updateCustomer(button.dataset.delete, { name: '[deleted]', phone: null });
            toast('Customer removed.', 'success');
            load();
          } catch (error) {
            toast('Could not delete customer: ' + error.message, 'error');
          }
        });
      });
    };

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = ($('c-name')?.value || '').trim();
      if (!name) return toast('Customer name is required.', 'error');
      try {
        await window.db.createCustomer({
          name,
          phone: ($('c-phone')?.value || '').trim(),
          address: ($('c-address')?.value || '').trim(),
          gst_number: ($('c-gst')?.value || '').trim()
        });
        form.reset();
        toast('Customer added.', 'success');
        load();
      } catch (error) {
        toast('Could not add customer: ' + error.message, 'error');
      }
    });

    await load();
  }

  // --------------------------------------------------------------- products

  async function productsPage() {
    const container = $('products-table-container');
    const form = $('product-form');

    const load = async () => {
      const products = await window.db.getProducts(true);
      if (!container) return;
      if (!products.length) {
        container.innerHTML = empty('No products yet. Add your first product above.');
        return;
      }
      container.innerHTML = table(
        ['Name', 'SKU', 'Price', 'Stock', 'GST', 'Status', ''],
        products.map((p) =>
          '<tr>' +
          '<td>' + esc(p.name) + '</td>' +
          '<td>' + esc(p.sku || '-') + '</td>' +
          '<td>' + money(p.selling_price) + '</td>' +
          '<td>' + (Number(p.stock_quantity) || 0) + '</td>' +
          '<td>' + (Number(p.gst_rate) || 0) + '%</td>' +
          '<td>' + (p.is_active === false ? '<span class="badge badge-danger">inactive</span>' : '<span class="badge badge-success">active</span>') + '</td>' +
          '<td class="text-right">' +
          '<button class="btn btn-outline btn-small" data-edit="' + esc(p.id) + '">Edit</button> ' +
          (p.is_active === false
            ? '<button class="btn btn-outline btn-small" data-restore="' + esc(p.id) + '">Restore</button>'
            : '<button class="btn btn-danger btn-small" data-remove="' + esc(p.id) + '">Deactivate</button>') +
          '</td>' +
          '</tr>')
      );

      const byId = (id) => products.find((p) => String(p.id) === String(id));

      container.querySelectorAll('[data-edit]').forEach((button) => {
        button.addEventListener('click', () => {
          const product = byId(button.dataset.edit);
          if (!product || !form) return;
          form.dataset.id = product.id;
          $('p-name').value = product.name || '';
          $('p-sku').value = product.sku || '';
          $('p-category').value = product.category || '';
          $('p-purchase').value = product.purchase_price || 0;
          $('p-selling').value = product.selling_price || 0;
          $('p-stock').value = product.stock_quantity || 0;
          $('p-min').value = product.min_stock_level || 0;
          $('p-gst').value = product.gst_rate || 0;
          if ($('product-form-title')) $('product-form-title').textContent = 'Edit product';
          form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });

      container.querySelectorAll('[data-remove]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm('Deactivate this product? Existing bills keep it.')) return;
          try {
            await window.db.deleteProduct(button.dataset.remove);
            toast('Product deactivated.', 'success');
            load();
          } catch (error) {
            toast('Could not deactivate: ' + error.message, 'error');
          }
        });
      });

      container.querySelectorAll('[data-restore]').forEach((button) => {
        button.addEventListener('click', async () => {
          try {
            await window.db.updateProduct(button.dataset.restore, { is_active: true });
            toast('Product restored.', 'success');
            load();
          } catch (error) {
            toast('Could not restore: ' + error.message, 'error');
          }
        });
      });
    };

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const payload = {
        name: ($('p-name')?.value || '').trim(),
        sku: ($('p-sku')?.value || '').trim(),
        category: ($('p-category')?.value || '').trim(),
        purchase_price: Number($('p-purchase')?.value) || 0,
        selling_price: Number($('p-selling')?.value) || 0,
        stock_quantity: Number($('p-stock')?.value) || 0,
        min_stock_level: Number($('p-min')?.value) || 0,
        gst_rate: Number($('p-gst')?.value) || 0
      };
      if (!payload.name) return toast('Product name is required.', 'error');

      try {
        if (form.dataset.id) {
          await window.db.updateProduct(form.dataset.id, payload);
          delete form.dataset.id;
          if ($('product-form-title')) $('product-form-title').textContent = 'Add product';
          toast('Product updated.', 'success');
        } else {
          await window.db.createProduct(payload);
          toast('Product added.', 'success');
        }
        form.reset();
        load();
      } catch (error) {
        toast('Could not save product: ' + error.message, 'error');
      }
    });

    await load();
  }

  // -------------------------------------------------------------- inventory

  async function inventoryPage() {
    const container = $('inventory-table-container');

    const load = async () => {
      const products = await window.db.getProducts(true);
      if (!container) return;
      if (!products.length) {
        container.innerHTML = empty('No products yet.');
        return;
      }

      container.innerHTML = table(
        ['Product', 'SKU', 'Stock', 'Min', 'Status', 'Adjust stock'],
        products.map((p) => {
          const stock = Number(p.stock_quantity) || 0;
          const min = Number(p.min_stock_level) || 0;
          const low = stock <= min;
          return '<tr>' +
            '<td>' + esc(p.name) + '</td>' +
            '<td>' + esc(p.sku || '-') + '</td>' +
            '<td>' + stock + '</td>' +
            '<td>' + min + '</td>' +
            '<td>' + (low ? '<span class="badge badge-danger">LOW</span>' : '<span class="badge badge-success">OK</span>') + '</td>' +
            '<td>' +
            '<input type="number" class="stock-input" data-stock="' + esc(p.id) + '" placeholder="+/-" step="1" style="width:90px;padding:6px 8px;border:1px solid var(--border-strong);border-radius:8px;background:var(--surface);color:var(--text)"> ' +
            '<button class="btn btn-outline btn-small" data-apply="' + esc(p.id) + '">Apply</button>' +
            '</td>' +
            '</tr>';
        })
      );

      container.querySelectorAll('[data-apply]').forEach((button) => {
        button.addEventListener('click', async () => {
          const input = container.querySelector('[data-stock="' + button.dataset.apply + '"]');
          const delta = Number(input?.value) || 0;
          if (!delta) return toast('Enter a positive or negative amount.', 'error');
          try {
            const next = await window.db.adjustStock(button.dataset.apply, delta);
            toast('Stock updated to ' + next + '.', 'success');
            load();
          } catch (error) {
            toast('Could not update stock: ' + error.message, 'error');
          }
        });
      });
    };

    await load();
  }

  // --------------------------------------------------------------- expenses

  async function expensesPage() {
    const container = $('expenses-table-container');
    const form = $('expense-form');

    const load = async () => {
      const expenses = await window.db.getExpenses();
      if (!container) return;
      if (!expenses.length) {
        container.innerHTML = empty('No expenses recorded.');
        return;
      }
      const total = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
      container.innerHTML = table(
        ['Date', 'Category', 'Description', 'Amount', ''],
        expenses.map((e) =>
          '<tr>' +
          '<td>' + new Date(e.expense_date || e.created_at).toLocaleDateString() + '</td>' +
          '<td>' + esc(e.category) + '</td>' +
          '<td>' + esc(e.description || '-') + '</td>' +
          '<td>' + money(e.amount) + '</td>' +
          '<td class="text-right"><button class="btn btn-danger btn-small" data-delete="' + esc(e.id) + '">Delete</button></td>' +
          '</tr>')
      ) + '<p class="mt-2"><strong>Total expenses:</strong> ' + money(total) + '</p>';

      container.querySelectorAll('[data-delete]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm('Delete this expense?')) return;
          try {
            await window.db.deleteExpense(button.dataset.delete);
            toast('Expense deleted.', 'success');
            load();
          } catch (error) {
            toast('Could not delete expense: ' + error.message, 'error');
          }
        });
      });
    };

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const category = ($('e-category')?.value || '').trim();
      const amount = Number($('e-amount')?.value) || 0;
      if (!category) return toast('Category is required.', 'error');
      if (amount <= 0) return toast('Amount must be greater than 0.', 'error');

      try {
        const dateValue = $('e-date')?.value;
        await window.db.createExpense({
          category,
          description: ($('e-description')?.value || '').trim(),
          amount,
          expense_date: dateValue ? new Date(dateValue).toISOString() : new Date().toISOString()
        });
        form.reset();
        toast('Expense added.', 'success');
        load();
      } catch (error) {
        toast('Could not add expense: ' + error.message, 'error');
      }
    });

    if ($('e-date')) $('e-date').value = new Date().toISOString().slice(0, 10);
    await load();
  }

  // -------------------------------------------------------------- analytics

  async function analyticsPage() {
    const summary = $('analytics-container');
    const top = $('top-products-container');
    const monthly = $('monthly-container');

    const [bills, items, expenses] = await Promise.all([
      window.db.getBills(),
      fetchAll('bill_items'),
      window.db.getExpenses()
    ]);

    const totalSales = bills.reduce((sum, b) => sum + (Number(b.total_amount) || 0), 0);
    const totalExpenses = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const avg = bills.length ? totalSales / bills.length : 0;
    const customers = new Set(bills.map((b) => b.customer_phone).filter(Boolean));

    if (summary) {
      summary.innerHTML =
        '<p><strong>Total sales:</strong> ' + money(totalSales) + '</p>' +
        '<p><strong>Total bills:</strong> ' + bills.length + '</p>' +
        '<p><strong>Average bill:</strong> ' + money(avg) + '</p>' +
        '<p><strong>Unique customers:</strong> ' + customers.size + '</p>' +
        '<p><strong>Expenses:</strong> ' + money(totalExpenses) + '</p>' +
        '<p><strong>Net:</strong> ' + money(totalSales - totalExpenses) + '</p>';
    }

    const byProduct = {};
    items.forEach((item) => {
      const key = item.product_name || 'Unknown';
      if (!byProduct[key]) byProduct[key] = { qty: 0, revenue: 0 };
      byProduct[key].qty += Number(item.quantity) || 0;
      byProduct[key].revenue += Number(item.total) || 0;
    });
    const topRows = Object.entries(byProduct)
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 8);

    if (top) {
      top.innerHTML = topRows.length
        ? table(['Product', 'Qty sold', 'Revenue'], topRows.map(([name, value]) =>
            '<tr><td>' + esc(name) + '</td><td>' + value.qty + '</td><td>' + money(value.revenue) + '</td></tr>'))
        : empty('No sales yet.');
    }

    if (monthly) {
      const byMonth = {};
      bills.forEach((bill) => {
        const date = new Date(bill.created_at || bill.bill_date || Date.now());
        const key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
        byMonth[key] = (byMonth[key] || 0) + (Number(bill.total_amount) || 0);
      });
      const keys = Object.keys(byMonth).sort().slice(-6);
      const max = Math.max(1, ...keys.map((k) => byMonth[k]));

      monthly.innerHTML = keys.length
        ? keys.map((key) => {
            const value = byMonth[key];
            const width = Math.round((value / max) * 100);
            return '<div style="margin-bottom:10px">' +
              '<div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">' +
              '<span>' + esc(key) + '</span><span>' + money(value) + '</span></div>' +
              '<div style="height:10px;background:var(--surface-3);border-radius:999px;overflow:hidden">' +
              '<div style="height:100%;width:' + width + '%;background:var(--brand)"></div></div></div>';
          }).join('')
        : empty('No sales yet.');
    }
  }

  // ----------------------------------------------------------------- backup

  async function backupPage() {
    const counts = $('backup-counts');

    const gather = async () => {
      const [bills, customers, products, expenses, payments, profile] = await Promise.all([
        window.db.getBills(),
        window.db.getCustomers(),
        window.db.getProducts(true),
        window.db.getExpenses(),
        fetchAll('payments'),
        window.db.getBusinessProfile().catch(() => null)
      ]);
      const items = await fetchAll('bill_items');
      return { bills, customers, products, expenses, payments, items, profile };
    };

    try {
      const data = await gather();
      if (counts) {
        counts.innerHTML =
          '<p><strong>Bills:</strong> ' + data.bills.length + '</p>' +
          '<p><strong>Bill items:</strong> ' + data.items.length + '</p>' +
          '<p><strong>Customers:</strong> ' + data.customers.length + '</p>' +
          '<p><strong>Products:</strong> ' + data.products.length + '</p>' +
          '<p><strong>Payments:</strong> ' + data.payments.length + '</p>' +
          '<p><strong>Expenses:</strong> ' + data.expenses.length + '</p>';
      }
    } catch (error) {
      if (counts) counts.innerHTML = empty('Could not read data: ' + error.message);
    }

    $('export-data')?.addEventListener('click', async () => {
      try {
        const data = await gather();
        const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), ...data }, null, 2)],
          { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'narius-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        toast('Backup downloaded.', 'success');
      } catch (error) {
        toast('Export failed: ' + error.message, 'error');
      }
    });

    const pendingEl = $('pending-count');
    if (pendingEl) pendingEl.textContent = String(await window.db.pendingBillCount());

    $('sync-now')?.addEventListener('click', async () => {
      const result = await window.db.syncOfflineData();
      toast(result.synced ? result.synced + ' bill(s) synced.' : 'Nothing to sync.', 'success');
      if (pendingEl) pendingEl.textContent = String(await window.db.pendingBillCount());
    });
  }

  // --------------------------------------------------------------- settings

  async function settingsPage() {
    // Bind before the profile loads so an early click is never ignored. Only the
    // three fields below are written, so saving settings cannot overwrite the
    // business name/address.
    $('settings-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await window.db.saveBusinessProfile({
          currency: ($('currency-input')?.value || 'INR').trim(),
          tax_name: ($('tax-name-input')?.value || 'GST').trim(),
          default_tax_rate: Number($('tax-rate-input')?.value) || 0
        });
        toast('Settings saved.', 'success');
      } catch (error) {
        toast('Could not save settings: ' + error.message, 'error');
      }
    });

    $('password-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = $('new-password')?.value || '';
      const confirm = $('confirm-password')?.value || '';
      if (password.length < 8) return toast('Use at least 8 characters.', 'error');
      if (password !== confirm) return toast('Passwords do not match.', 'error');

      try {
        const { error } = await window.supabaseClient.auth.updateUser({ password });
        if (error) throw error;
        $('password-form').reset();
        toast('Password updated. Use it next time you sign in.', 'success');
      } catch (error) {
        toast('Could not update password: ' + error.message, 'error');
      }
    });

    const profile = await window.db.getBusinessProfile().catch(() => null);
    if (!profile) return;
    const fill = (id, value) => {
      const el = $(id);
      if (el && !el.value) el.value = value;
    };
    fill('currency-input', profile.currency || 'INR');
    fill('tax-name-input', profile.tax_name || 'GST');
    fill('tax-rate-input', profile.default_tax_rate ?? 18);
  }

  // -------------------------------------------------------- business profile

  async function businessProfilePage() {
    // Bind first, then populate only fields the user has not already edited.
    $('business-profile-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await window.db.saveBusinessProfile({
          business_name: ($('biz-name')?.value || 'NARIUS By Abhinash').trim(),
          business_address: ($('biz-address')?.value || '').trim(),
          business_phone: ($('biz-phone')?.value || '').trim(),
          business_email: ($('biz-email')?.value || '').trim(),
          gst_number: ($('biz-gst')?.value || '').trim()
        });
        toast('Business profile saved.', 'success');
      } catch (error) {
        toast('Could not save profile: ' + error.message, 'error');
      }
    });

    const profile = await window.db.getBusinessProfile().catch(() => null);
    if (!profile) return;

    const fill = (id, value) => {
      const el = $(id);
      if (el && !el.value) el.value = value || '';
    };
    fill('biz-name', profile.business_name);
    fill('biz-address', profile.business_address);
    fill('biz-phone', profile.business_phone);
    fill('biz-email', profile.business_email);
    fill('biz-gst', profile.gst_number);
  }

  // ------------------------------------------------------- customer details

  async function customerDetailsPage() {
    const params = new URLSearchParams(location.search);
    const customerId = params.get('id');
    const heading = $('customer-name-display');
    const container = $('customer-bills-container');

    if (!customerId) {
      if (container) container.innerHTML = empty('No customer selected.');
      return;
    }

    const customers = await window.db.getCustomers();
    const customer = customers.find((c) => String(c.id) === String(customerId));

    if (!customer) {
      if (heading) heading.textContent = 'Customer not found';
      if (container) container.innerHTML = empty('This customer no longer exists.');
      return;
    }

    if (heading) heading.textContent = customer.name;
    if ($('customer-phone-display')) $('customer-phone-display').textContent = customer.phone || 'No phone';
    if ($('total-purchases')) $('total-purchases').textContent = money(customer.total_purchases);
    if ($('outstanding-balance')) $('outstanding-balance').textContent = money(customer.outstanding_balance);

    const bills = (await window.db.getBills()).filter((b) => String(b.customer_id) === String(customerId));

    if (!container) return;
    container.innerHTML = bills.length
      ? table(['Bill #', 'Date', 'Amount', 'Status'], bills.map((b) =>
          '<tr><td>' + esc(b.bill_number) + '</td><td>' + new Date(b.created_at || b.bill_date).toLocaleDateString() +
          '</td><td>' + money(b.total_amount) + '</td><td>' + badge(b.payment_status) + '</td></tr>'))
      : empty('No bills for this customer yet.');
  }

  // --------------------------------------------------------------- invoice

  function invoicePage() {
    const preview = $('invoice-preview');
    const color = $('primary-color');

    const apply = () => {
      const value = color?.value || '#F5D76E';
      if (preview) {
        preview.style.borderColor = value;
        const title = preview.querySelector('[data-preview-title]');
        if (title) title.style.color = value;
        preview.dataset.width = $('receipt-width')?.value || '80mm';
      }
      try { localStorage.setItem('narius_invoice_color', value); } catch (_) {}
    };

    try {
      const saved = localStorage.getItem('narius_invoice_color');
      if (saved && color) color.value = saved;
    } catch (_) {}

    apply();
    color?.addEventListener('input', apply);
    $('receipt-width')?.addEventListener('change', apply);

    $('invoice-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      toast('Invoice preferences saved on this device.', 'success');
    });
  }

  // ------------------------------------------------------------------ router

  const routes = {
    sales: salesPage,
    customers: customersPage,
    products: productsPage,
    inventory: inventoryPage,
    expenses: expensesPage,
    analytics: analyticsPage,
    backup: backupPage,
    settings: settingsPage,
    'business-profile': businessProfilePage,
    'customer-details': customerDetailsPage,
    invoice: invoicePage
  };

  document.addEventListener('DOMContentLoaded', async () => {
    const page = document.body.dataset.page;
    const user = window.initProtectedPage ? await window.initProtectedPage() : null;
    if (!user) return;

    window.db.updateOfflineStatus();
    window.db.pendingBillCount().then((count) => {
      const el = $('pending-count');
      if (el) el.textContent = String(count);
    }).catch(() => {});

    const handler = routes[page];
    if (!handler) return;

    try {
      await handler(user);
    } catch (error) {
      console.error('Page error (' + page + ')', error);
      toast('Something went wrong: ' + error.message, 'error');
    }
  });
})();
