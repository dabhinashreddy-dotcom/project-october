// ============================================================================
// NARIUS By Abhinash - Page controllers
// Each page sets <body data-page="..."> and this file wires that page.
// ============================================================================

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const client = () => window.supabaseClient;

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
      : value === 'credit' ? 'badge-warning'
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

  function formError(id, message) {
    const el = $(id);
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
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
          String(b.bill_no || b.bill_number || '').toLowerCase().includes(term) ||
          String(b.customer_name || '').toLowerCase().includes(term) ||
          String(b.customer_phone || '').includes(term))
        .map((bill) =>
          '<tr>' +
          '<td><strong>' + esc(bill.bill_no != null ? bill.bill_no : bill.bill_number) + '</strong></td>' +
          '<td>' + esc(bill.customer_name || 'Walk-in') + '</td>' +
          '<td>' + new Date(bill.created_at || bill.bill_date || Date.now()).toLocaleDateString('en-IN') + '</td>' +
          '<td>' + money(bill.total_amount) + '</td>' +
          '<td>' + esc(bill.payment_method || '-') + '</td>' +
          '<td>' + badge(bill.payment_status) + '</td>' +
          '<td class="text-right">' +
          (bill.public_token
            ? '<a class="btn btn-outline btn-small" href="bill.html?token=' + encodeURIComponent(bill.public_token) + '" target="_blank" rel="noopener">View</a> '
            : '') +
          '<button class="btn btn-outline btn-small" data-print="' + esc(bill.id) + '">PDF</button> ' +
          '<button class="btn btn-outline btn-small" data-whatsapp="' + esc(bill.id) + '">WhatsApp</button>' +
          '</td>' +
          '</tr>');

      if (!container) return;
      container.innerHTML = rows.length
        ? table(['Bill No.', 'Customer', 'Date', 'Amount', 'Method', 'Status', ''], rows)
        : empty('No sales found.');

      container.querySelectorAll('[data-print]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.print, async (bill) => {
          if (typeof window.generatePDFInvoice !== 'function') {
            toast('PDF library did not load. Check your connection and reload.', 'error');
            return;
          }
          try {
            await window.generatePDFInvoice(bill, {
              width: Number(bill.business_snapshot && bill.business_snapshot.receipt_width) || 80
            });
          } catch (error) {
            toast('Could not create PDF: ' + error.message, 'error');
          }
        }));
      });

      container.querySelectorAll('[data-whatsapp]').forEach((button) => {
        button.addEventListener('click', () => withBill(button.dataset.whatsapp, (bill) => {
          if (typeof window.shareBillWhatsApp !== 'function') {
            toast('WhatsApp helper did not load. Check your connection and reload.', 'error');
            return;
          }
          try {
            window.shareBillWhatsApp(bill.customer_phone, bill);
          } catch (error) {
            toast(error.message, 'error');
          }
        }));
      });
    };

    const withBill = async (id, callback) => {
      try {
        const bill = await window.db.getBillFull(id);
        if (!bill) throw new Error('Bill not found.');
        await callback(bill);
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
        toast('Customer saved.', 'success');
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
    if (!form) return;

    let products = [];
    let categories = [];
    let editingId = null;
    let imageFile = null;
    let imageRemoved = false;
    let currentImageUrl = null;

    function fillCategorySelect(selectedId) {
      const select = $('p-category');
      if (!select) return;
      select.innerHTML = '<option value="">Select category</option>' +
        categories.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('') +
        '<option value="__new">+ New category</option>';
      if (selectedId) select.value = selectedId;
    }

    function setPreview(url) {
      const preview = $('image-preview');
      if (!preview) return;
      if (url) {
        preview.innerHTML = '<img src="' + esc(url) + '" alt="Product preview">';
        $('p-image-remove').hidden = false;
      } else {
        preview.innerHTML = '<span>No image</span>';
        $('p-image-remove').hidden = true;
      }
    }

    function addVariantRow(name, price) {
      const wrap = $('p-variants');
      if (!wrap) return;
      const row = document.createElement('div');
      row.className = 'variant-row';
      row.innerHTML =
        '<input type="text" class="variant-name" placeholder="Size name" maxlength="40" value="' + esc(name || '') + '">' +
        '<input type="number" class="variant-price" placeholder="Price ₹" min="0" step="0.01" inputmode="decimal" value="' + (price != null ? Number(price) : '') + '">' +
        '<button type="button" class="icon-btn danger" data-remove-variant aria-label="Remove variant">' + window.nariusIcon('trash', 15) + '</button>';
      row.querySelector('[data-remove-variant]').addEventListener('click', () => row.remove());
      wrap.appendChild(row);
    }

    function resetForm() {
      form.reset();
      editingId = null;
      imageFile = null;
      imageRemoved = false;
      currentImageUrl = null;
      form.dataset.id = '';
      $('p-variants').innerHTML = '';
      $('p-variants-wrap').hidden = true;
      $('p-has-variants').checked = false;
      $('p-gst').value = '0';
      $('p-purchase').value = '0';
      $('p-stock').value = '0';
      $('p-min').value = '0';
      $('p-track').checked = false;
      $('product-form-title').textContent = 'Add product';
      $('product-form-note').textContent = 'Available for billing immediately.';
      $('product-submit').textContent = 'Save Product';
      $('product-cancel').hidden = true;
      formError('product-form-error', '');
      setPreview(null);
      fillCategorySelect();
    }

    async function load() {
      try {
        [products, categories] = await Promise.all([
          window.db.getProducts(true),
          window.db.getCategories()
        ]);
      } catch (error) {
        if (container) container.innerHTML = empty('Could not load products: ' + error.message);
        return;
      }
      fillCategorySelect();
      if ($('products-summary')) {
        $('products-summary').textContent = products.filter((p) => p.is_active !== false).length +
          ' active · ' + products.length + ' total';
      }
      if (!container) return;
      if (!products.length) {
        container.innerHTML = empty('No products yet. Add your first product above.');
        return;
      }
      const categoryName = (p) => {
        const match = categories.find((c) => c.id === p.category_id);
        return (match && match.name) || p.category || 'Uncategorised';
      };
      container.innerHTML = table(
        ['Product', 'Category', 'Price', 'Variants', 'Status', ''],
        products.map((p) => {
          const thumb = p.image_url
            ? '<img src="' + esc(p.image_url) + '" alt="" loading="lazy">'
            : '<span>' + esc((p.name || '?').slice(0, 1).toUpperCase()) + '</span>';
          return '<tr>' +
            '<td><div class="table-product"><span class="table-thumb">' + thumb + '</span>' +
            '<div><strong>' + esc(p.name) + '</strong>' +
            (p.description ? '<small>' + esc(p.description) + '</small>' : '') + '</div></div></td>' +
            '<td>' + esc(categoryName(p)) + '</td>' +
            '<td>' + money(p.selling_price) + '</td>' +
            '<td>' + (p.has_variants ? '<span class="badge badge-info">sizes</span>' : '-') + '</td>' +
            '<td>' + (p.is_active === false ? '<span class="badge badge-danger">inactive</span>' : '<span class="badge badge-success">active</span>') + '</td>' +
            '<td class="text-right">' +
            '<button class="btn btn-outline btn-small" data-edit="' + esc(p.id) + '">Edit</button> ' +
            (p.is_active === false
              ? '<button class="btn btn-outline btn-small" data-restore="' + esc(p.id) + '">Restore</button>'
              : '<button class="btn btn-danger btn-small" data-remove="' + esc(p.id) + '">Deactivate</button>') +
            '</td>' +
            '</tr>';
        })
      );

      const byId = (id) => products.find((p) => String(p.id) === String(id));

      container.querySelectorAll('[data-edit]').forEach((button) => {
        button.addEventListener('click', async () => {
          const product = byId(button.dataset.edit);
          if (!product) return;
          editingId = product.id;
          imageFile = null;
          imageRemoved = false;
          currentImageUrl = product.image_url || null;
          $('p-name').value = product.name || '';
          $('p-selling').value = product.selling_price || 0;
          $('p-description').value = product.description || '';
          $('p-gst').value = product.gst_rate || 0;
          $('p-sku').value = product.sku || '';
          $('p-purchase').value = product.purchase_price || 0;
          $('p-stock').value = product.stock_quantity || 0;
          $('p-min').value = product.min_stock_level || 0;
          $('p-track').checked = product.track_inventory === true;
          fillCategorySelect(product.category_id);
          if (!product.category_id && product.category) {
            const match = categories.find((c) => c.name.toLowerCase() === String(product.category).toLowerCase());
            if (match) $('p-category').value = match.id;
          }
          setPreview(currentImageUrl);
          $('p-has-variants').checked = Boolean(product.has_variants);
          $('p-variants-wrap').hidden = !product.has_variants;
          $('p-variants').innerHTML = '';
          if (product.has_variants) {
            try {
              const variants = await window.db.getVariants(product.id);
              variants.forEach((v) => addVariantRow(v.name, v.price));
            } catch (_) {}
          }
          $('product-form-title').textContent = 'Edit product';
          $('product-form-note').textContent = 'Changes apply to new bills.';
          $('product-submit').textContent = 'Update Product';
          $('product-cancel').hidden = false;
          form.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    }

    $('p-category')?.addEventListener('change', async (event) => {
      if (event.target.value !== '__new') return;
      const name = window.prompt('New category name');
      if (!name || !name.trim()) {
        fillCategorySelect();
        return;
      }
      try {
        const category = await window.db.createCategory(name.trim(), categories.length + 1);
        categories.push(category);
        fillCategorySelect(category.id);
        toast('Category added.', 'success');
      } catch (error) {
        toast('Could not add category: ' + error.message, 'error');
        fillCategorySelect();
      }
    });

    $('p-image')?.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
        toast('Use a PNG, JPG or WebP image.', 'error');
        return;
      }
      imageFile = file;
      imageRemoved = false;
      setPreview(URL.createObjectURL(file));
    });

    $('p-image-remove')?.addEventListener('click', () => {
      imageFile = null;
      imageRemoved = true;
      currentImageUrl = null;
      $('p-image').value = '';
      setPreview(null);
    });

    $('p-has-variants')?.addEventListener('change', (event) => {
      $('p-variants-wrap').hidden = !event.target.checked;
      if (event.target.checked && !$('p-variants').children.length) {
        addVariantRow('Single', $('p-selling').value || '');
        addVariantRow('Double', '');
      }
    });

    $('add-variant-row')?.addEventListener('click', () => addVariantRow('', ''));

    $('product-cancel')?.addEventListener('click', resetForm);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      formError('product-form-error', '');

      const name = ($('p-name').value || '').trim();
      const price = Number($('p-selling').value);
      let categoryId = $('p-category').value;
      const hasVariants = $('p-has-variants').checked;

      if (!name) return formError('product-form-error', 'Product name is required.');
      if (!Number.isFinite(price) || price < 0) return formError('product-form-error', 'Enter a valid selling price.');
      if (!categoryId) return formError('product-form-error', 'Choose a category.');

      let variantRows = [];
      if (hasVariants) {
        variantRows = Array.from($('p-variants').querySelectorAll('.variant-row')).map((row) => ({
          name: row.querySelector('.variant-name').value.trim(),
          price: Number(row.querySelector('.variant-price').value)
        })).filter((v) => v.name);
        if (!variantRows.length) return formError('product-form-error', 'Add at least one size with a price.');
        if (variantRows.some((v) => !Number.isFinite(v.price) || v.price < 0)) {
          return formError('product-form-error', 'Every size needs a valid price.');
        }
      }

      const category = categories.find((c) => String(c.id) === String(categoryId));
      const submit = $('product-submit');
      submit.disabled = true;
      submit.textContent = 'Saving…';

      try {
        let imageUrl = imageRemoved ? null : currentImageUrl;
        if (imageFile) imageUrl = await window.db.uploadImage(imageFile, 'products');

        const payload = {
          name,
          selling_price: price,
          category_id: category ? category.id : null,
          category: category ? category.name : '',
          description: ($('p-description').value || '').trim(),
          gst_rate: Number($('p-gst').value) || 0,
          image_url: imageUrl,
          sku: ($('p-sku').value || '').trim(),
          purchase_price: Number($('p-purchase').value) || 0,
          stock_quantity: Number($('p-stock').value) || 0,
          min_stock_level: Number($('p-min').value) || 0,
          track_inventory: $('p-track').checked,
          has_variants: hasVariants,
          is_active: true
        };

        let saved;
        if (editingId) saved = await window.db.updateProduct(editingId, payload);
        else saved = await window.db.createProduct(payload);

        if (hasVariants) await window.db.saveVariants(saved.id, variantRows);
        else if (editingId) await window.db.saveVariants(saved.id, []);

        toast(editingId ? 'Product updated.' : 'Product added and ready for billing.', 'success');
        resetForm();
        load();
      } catch (error) {
        formError('product-form-error', 'Could not save product: ' + error.message);
      } finally {
        submit.disabled = false;
        submit.textContent = editingId ? 'Update Product' : 'Save Product';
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
        ['Product', 'Tracking', 'Stock', 'Min', 'Status', 'Adjust stock'],
        products.map((p) => {
          const tracked = p.track_inventory === true;
          const stock = Number(p.stock_quantity) || 0;
          const min = Number(p.min_stock_level) || 0;
          const low = tracked && stock <= min;
          return '<tr>' +
            '<td>' + esc(p.name) + '</td>' +
            '<td>' + (tracked
              ? '<span class="badge badge-success">tracked</span>'
              : '<span class="badge badge-info">not tracked</span>') + '</td>' +
            '<td>' + (tracked ? stock : '-') + '</td>' +
            '<td>' + (tracked ? min : '-') + '</td>' +
            '<td>' + (!tracked ? '<span class="text-muted">Not tracked</span>'
              : (low ? '<span class="badge badge-danger">LOW</span>' : '<span class="badge badge-success">OK</span>')) + '</td>' +
            '<td>' +
            (tracked
              ? '<input type="number" class="stock-input" data-stock="' + esc(p.id) + '" placeholder="+/-" step="1" inputmode="numeric"> ' +
                '<button class="btn btn-outline btn-small" data-apply="' + esc(p.id) + '">Apply</button> ' +
                '<button class="btn btn-ghost btn-small" data-untrack="' + esc(p.id) + '">Stop</button>'
              : '<button class="btn btn-outline btn-small" data-track="' + esc(p.id) + '">Track stock</button>') +
            '</td>' +
            '</tr>';
        })
      );

      container.querySelectorAll('[data-apply]').forEach((button) => {
        button.addEventListener('click', async () => {
          const input = container.querySelector('[data-stock="' + CSS.escape(button.dataset.apply) + '"]');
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

      container.querySelectorAll('[data-track]').forEach((button) => {
        button.addEventListener('click', async () => {
          try {
            await window.db.updateProduct(button.dataset.track, { track_inventory: true });
            toast('Stock tracking enabled.', 'success');
            load();
          } catch (error) {
            toast('Could not enable tracking: ' + error.message, 'error');
          }
        });
      });

      container.querySelectorAll('[data-untrack]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm('Stop tracking stock for this product?')) return;
          try {
            await window.db.updateProduct(button.dataset.untrack, { track_inventory: false });
            toast('Stock tracking disabled.', 'success');
            load();
          } catch (error) {
            toast('Could not disable tracking: ' + error.message, 'error');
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
          '<td>' + new Date(e.expense_date || e.created_at).toLocaleDateString('en-IN') + '</td>' +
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

  async function collectBackup() {
    const [bills, customers, products, expenses, payments, profile, categories, variants, addons] = await Promise.all([
      window.db.getBills(),
      window.db.getCustomers(),
      window.db.getProducts(true),
      window.db.getExpenses(),
      fetchAll('payments'),
      window.db.getBusinessProfile().catch(() => null),
      window.db.getCategories().catch(() => []),
      fetchAll('product_variants').catch(() => []),
      window.db.getAddons().catch(() => [])
    ]);
    const items = await fetchAll('bill_items');
    return {
      exported_at: new Date().toISOString(),
      profile, bills, items, payments, customers, products, categories, variants, addons, expenses
    };
  }

  function downloadJson(data, name) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function backupPage() {
    const counts = $('backup-counts');

    const gather = async () => {
      const data = await collectBackup();
      return { ...data, bills: data.bills, items: data.items };
    };

    try {
      const data = await gather();
      if (counts) {
        counts.innerHTML =
          '<p><strong>Bills:</strong> ' + data.bills.length + '</p>' +
          '<p><strong>Bill items:</strong> ' + data.items.length + '</p>' +
          '<p><strong>Customers:</strong> ' + data.customers.length + '</p>' +
          '<p><strong>Products:</strong> ' + data.products.length + '</p>' +
          '<p><strong>Categories:</strong> ' + data.categories.length + '</p>' +
          '<p><strong>Payments:</strong> ' + data.payments.length + '</p>' +
          '<p><strong>Expenses:</strong> ' + data.expenses.length + '</p>';
      }
    } catch (error) {
      if (counts) counts.innerHTML = empty('Could not read data: ' + error.message);
    }

    $('export-data')?.addEventListener('click', async () => {
      try {
        const data = await gather();
        downloadJson(data, 'narius-backup-' + new Date().toISOString().slice(0, 10) + '.json');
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

  function openModal(html) {
    const root = $('modal-root');
    if (!root) return;
    root.innerHTML = '<div class="modal-backdrop" data-modal-close></div>' +
      '<div class="modal-card" role="dialog" aria-modal="true">' + html + '</div>';
    root.hidden = false;
    document.body.classList.add('modal-open');
    root.querySelectorAll('[data-modal-close]').forEach((el) => el.addEventListener('click', closeModal));
  }

  function closeModal() {
    const root = $('modal-root');
    if (!root) return;
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  async function settingsPage() {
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

    $('billing-settings-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await window.db.saveBusinessProfile({
          allow_walkin: $('allow-walkin-input').checked,
          show_qr: $('show-qr-input').checked,
          receipt_width: $('receipt-width-input').value || '80',
          bill_footer: ($('bill-footer-input')?.value || 'Powered via NARIUS By Abhinash').trim()
        });
        toast('Billing preferences saved.', 'success');
      } catch (error) {
        toast('Could not save preferences: ' + error.message, 'error');
      }
    });

    $('password-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = $('new-password')?.value || '';
      const confirm = $('confirm-password')?.value || '';
      if (password.length < 8) return toast('Use at least 8 characters.', 'error');
      if (password !== confirm) return toast('Passwords do not match.', 'error');

      try {
        const { error } = await client().auth.updateUser({ password });
        if (error) throw error;
        $('password-form').reset();
        toast('Password updated. Use it next time you sign in.', 'success');
      } catch (error) {
        toast('Could not update password: ' + error.message, 'error');
      }
    });

    $('delete-all-btn')?.addEventListener('click', () => {
      openModal(
        '<div class="modal-head"><div><h2>Delete All Business Data</h2><p>This action is permanent.</p></div>' +
        '<button type="button" class="icon-btn" data-modal-close aria-label="Close">' + window.nariusIcon('close', 18) + '</button></div>' +
        '<div class="danger-panel">' +
        '<p><strong>The following will be deleted:</strong></p>' +
        '<ul><li>All bills, bill items and payments</li><li>All customers</li><li>All products, categories, variants and add-ons</li><li>All expenses and inventory records</li></ul>' +
        '<p>The admin account, business profile and database structure are kept.</p>' +
        '<p class="danger-strong">This cannot be undone.</p>' +
        '</div>' +
        '<button type="button" class="btn btn-outline btn-block" id="danger-backup">Download a full backup first</button>' +
        '<div class="field mt-2"><label for="delete-confirm-input">Type <strong>DELETE ALL BUSINESS DATA</strong> to confirm</label>' +
        '<input type="text" id="delete-confirm-input" autocomplete="off" spellcheck="false"></div>' +
        '<div class="field"><label for="delete-password">Admin password</label>' +
        '<input type="password" id="delete-password" autocomplete="current-password"></div>' +
        '<p class="form-error" id="delete-error" hidden></p>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>Cancel</button>' +
        '<button type="button" class="btn btn-danger" id="delete-confirm-btn">Delete permanently</button></div>',
        {}
      );

      $('danger-backup')?.addEventListener('click', async () => {
        try {
          const data = await collectBackup();
          downloadJson(data, 'narius-backup-before-delete-' + new Date().toISOString().slice(0, 10) + '.json');
          toast('Backup downloaded. Keep it somewhere safe.', 'success');
        } catch (error) {
          toast('Backup failed: ' + error.message, 'error');
        }
      });

      $('delete-confirm-btn')?.addEventListener('click', async () => {
        const phrase = ($('delete-confirm-input')?.value || '').trim();
        const password = $('delete-password')?.value || '';
        formError('delete-error', '');

        if (phrase !== 'DELETE ALL BUSINESS DATA') {
          return formError('delete-error', 'Type the confirmation phrase exactly as shown.');
        }
        if (!password) return formError('delete-error', 'Enter your admin password.');

        const button = $('delete-confirm-btn');
        button.disabled = true;
        button.textContent = 'Deleting…';

        try {
          const { data: userData, error: userError } = await client().auth.getUser();
          if (userError || !userData || !userData.user) throw new Error('Could not verify the signed-in admin.');
          const { error: authError } = await client().auth.signInWithPassword({
            email: userData.user.email,
            password
          });
          if (authError) throw new Error('Password is incorrect.');

          const result = await window.db.deleteAllBusinessData(phrase);
          const deleted = (result && result.deleted) || {};
          closeModal();
          toast('Business data deleted: ' + Object.keys(deleted).map((k) => deleted[k] + ' ' + k).join(', '), 'success');
          setTimeout(() => { location.href = 'dashboard.html'; }, 1600);
        } catch (error) {
          formError('delete-error', error.message || 'Could not delete data.');
          button.disabled = false;
          button.textContent = 'Delete permanently';
        }
      });
    });

    const profile = await window.db.getBusinessProfile().catch(() => null);
    if (!profile) return;
    const fill = (id, value) => {
      const el = $(id);
      if (el && !el.value) el.value = value;
    };
    fill('currency-input', profile.currency || 'INR');
    fill('tax-name-input', profile.tax_name || 'GST');
    fill('tax-rate-input', profile.default_tax_rate ?? 0);
    fill('bill-footer-input', profile.bill_footer || 'Powered via NARIUS By Abhinash');
    if ($('receipt-width-input')) $('receipt-width-input').value = String(profile.receipt_width || '80');
    if ($('allow-walkin-input')) $('allow-walkin-input').checked = profile.allow_walkin !== false;
    if ($('show-qr-input')) $('show-qr-input').checked = profile.show_qr !== false;

    const themeLabel = $('current-theme');
    if (themeLabel) {
      themeLabel.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Dark Mode' : 'Light Mode';
    }
  }

  // -------------------------------------------------------- business profile

  async function businessProfilePage() {
    let profile = null;

    const setLogo = (url) => {
      const preview = $('logo-preview');
      if (!preview) return;
      if (url) {
        preview.innerHTML = '<img src="' + esc(url) + '" alt="Business logo">';
        $('logo-remove').hidden = false;
      } else {
        preview.innerHTML = '<span>No logo</span>';
        $('logo-remove').hidden = true;
      }
    };

    $('logo-input')?.addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const status = $('logo-status');
      try {
        if (status) status.textContent = 'Uploading…';
        const url = await window.db.uploadLogo(file);
        setLogo(url);
        if (profile) profile.business_logo_url = url;
        if (status) status.textContent = 'Logo updated. New bills will use it.';
        toast('Logo uploaded.', 'success');
      } catch (error) {
        if (status) status.textContent = 'PNG, JPG, JPEG or WebP, up to 5 MB.';
        toast('Could not upload logo: ' + error.message, 'error');
      }
    });

    $('logo-remove')?.addEventListener('click', async () => {
      if (!window.confirm('Remove the business logo?')) return;
      try {
        await window.db.removeLogo();
        setLogo(null);
        if (profile) profile.business_logo_url = null;
        const status = $('logo-status');
        if (status) status.textContent = 'PNG, JPG, JPEG or WebP, up to 5 MB. Used on all new bills.';
        toast('Logo removed.', 'success');
      } catch (error) {
        toast('Could not remove logo: ' + error.message, 'error');
      }
    });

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

    profile = await window.db.getBusinessProfile().catch(() => null);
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
    setLogo(profile.business_logo_url);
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
      ? table(['Bill No.', 'Date', 'Amount', 'Status', ''], bills.map((b) =>
          '<tr><td>' + esc(b.bill_no != null ? b.bill_no : b.bill_number) + '</td><td>' +
          new Date(b.created_at || b.bill_date).toLocaleDateString('en-IN') +
          '</td><td>' + money(b.total_amount) + '</td><td>' + badge(b.payment_status) + '</td>' +
          '<td class="text-right">' + (b.public_token
            ? '<a class="btn btn-outline btn-small" href="bill.html?token=' + encodeURIComponent(b.public_token) + '" target="_blank" rel="noopener">View</a>'
            : '') + '</td></tr>'))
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
