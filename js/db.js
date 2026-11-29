// ============================================================================
// NARIUS By Abhinash - Data layer
// All reads/writes go through Supabase with RLS. Offline bills are queued in
// IndexedDB and replayed when the connection returns.
// ============================================================================

(function () {
  'use strict';

  const DB_NAME = 'NARIUSBillDB';
  const DB_VERSION = 2;
  let dbPromise = null;

  const client = () => window.supabaseClient || window.supabase;

  function uid() {
    const user = window.getCurrentUser ? window.getCurrentUser() : null;
    return user ? user.id : null;
  }

  function requireUser() {
    const id = uid();
    if (!id) throw new Error('Not signed in. Please sign in again.');
    return id;
  }

  function uuid() {
    try {
      if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
    } catch (_) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function isOnline() {
    return typeof navigator === 'undefined' ? true : navigator.onLine;
  }

  // ------------------------------------------------------------- IndexedDB

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
      request.onupgradeneeded = (event) => {
        const database = event.target.result;
        if (!database.objectStoreNames.contains('pending_bills')) {
          database.createObjectStore('pending_bills', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('cache')) {
          database.createObjectStore('cache', { keyPath: 'key' });
        }
      };
    });
    return dbPromise;
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  }

  async function idbPut(store, value) {
    const database = await openDb();
    const tx = database.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    await txDone(tx);
    return value;
  }

  async function idbGetAll(store) {
    const database = await openDb();
    const tx = database.transaction(store, 'readonly');
    const request = tx.objectStore(store).getAll();
    const rows = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    await txDone(tx);
    return rows;
  }

  async function idbDelete(store, key) {
    const database = await openDb();
    const tx = database.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    await txDone(tx);
  }

  // -------------------------------------------------------------- status UI

  function updateOfflineStatus() {
    const el = document.getElementById('offline-status');
    if (!el) return;
    el.classList.toggle('offline', !isOnline());
    el.innerHTML = '<span class="status-dot' + (isOnline() ? '' : ' offline') + '"></span>' +
      (isOnline() ? 'Online' : 'Offline');
  }

  // ------------------------------------------------------------------ bills

  async function getBills() {
    const userId = requireUser();
    let bills = [];

    if (isOnline()) {
      const { data, error } = await client()
        .from('bills')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      bills = data || [];
    }

    const pending = await idbGetAll('pending_bills');
    const offlineBills = pending
      .filter((row) => !row.user_id || row.user_id === userId)
      .map((row) => ({ ...row.bill, _offline: true }));

    return offlineBills.concat(bills);
  }

  async function getBillItems(billId) {
    if (String(billId).startsWith('offline-') || String(billId).length < 30) {
      const pending = await idbGetAll('pending_bills');
      const match = pending.find((row) => row.bill.id === billId);
      if (match) return match.items;
    }
    const { data, error } = await client()
      .from('bill_items')
      .select('*')
      .eq('bill_id', billId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  function nextBillNumber() {
    const now = new Date();
    const pad = (n, len) => String(n).padStart(len, '0');
    const stamp = now.getFullYear() + pad(now.getMonth() + 1, 2) + pad(now.getDate(), 2) +
      pad(now.getHours(), 2) + pad(now.getMinutes(), 2) + pad(now.getSeconds(), 2);
    const suffix = Math.floor(Math.random() * 900 + 100);
    return 'NARIUS-' + stamp + '-' + suffix;
  }

  async function adjustStock(productId, delta) {
    const userId = requireUser();
    const { data: product, error } = await client()
      .from('products')
      .select('id, stock_quantity')
      .eq('id', productId)
      .eq('user_id', userId)
      .single();
    if (error) throw error;

    const current = Number(product.stock_quantity) || 0;
    const next = current + Number(delta);
    if (next < 0) throw new Error('Not enough stock for this product.');

    const { error: updateError } = await client()
      .from('products')
      .update({ stock_quantity: next })
      .eq('id', productId)
      .eq('user_id', userId);
    if (updateError) throw updateError;
    return next;
  }

  async function createBillTransaction(billInput, items, payments) {
    const userId = requireUser();
    const billId = billInput.id || uuid();
    const bill = {
      ...billInput,
      id: billId,
      user_id: userId,
      bill_number: billInput.bill_number || nextBillNumber(),
      bill_date: billInput.bill_date || new Date().toISOString(),
      is_synced: true
    };
    delete bill._offline;

    if (!isOnline()) {
      const queued = { id: billId, bill, items, payments, created_at: new Date().toISOString() };
      await idbPut('pending_bills', queued);
      return { ...bill, is_synced: false, _offline: true };
    }

    const processed = [];
    let customerUpdated = false;
    let customerSnapshot = null;

    try {
      const { data: savedBill, error: billError } = await client()
        .from('bills')
        .insert(bill)
        .select()
        .single();
      if (billError) throw billError;

      const rows = items.map((item) => ({
        bill_id: billId,
        product_id: item.product_id || null,
        product_name: item.product_name,
        hsn_code: item.hsn_code || null,
        quantity: Number(item.quantity) || 1,
        unit: item.unit || 'pcs',
        unit_price: Number(item.unit_price) || 0,
        discount_amount: Number(item.discount_amount) || 0,
        discount_type: item.discount_type || 'fixed',
        tax_rate: Number(item.tax_rate) || 0,
        tax_amount: Number(item.tax_amount) || 0,
        total: Number(item.total) || 0
      }));

      if (rows.length) {
        const { error: itemsError } = await client().from('bill_items').insert(rows);
        if (itemsError) throw itemsError;
      }

      for (const row of rows) {
        if (!row.product_id) continue;
        await adjustStock(row.product_id, -row.quantity);
        processed.push(row);
      }

      if (payments && payments.length) {
        const paymentRows = payments.map((p) => ({
          user_id: userId,
          bill_id: billId,
          amount: Number(p.amount) || 0,
          method: p.method,
          upi_transaction_id: p.upi_transaction_id || null,
          card_last_four: p.card_last_four || null,
          notes: p.notes || null
        }));
        const { error: payError } = await client().from('payments').insert(paymentRows);
        if (payError) throw payError;
      }

      if (bill.customer_id) {
        const { data: customer } = await client()
          .from('customers')
          .select('id, total_purchases, outstanding_balance')
          .eq('id', bill.customer_id)
          .eq('user_id', userId)
          .single();

        if (customer) {
          customerSnapshot = customer;
          const credit = payments
            .filter((p) => p.method === 'credit')
            .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

          const { error: custError } = await client()
            .from('customers')
            .update({
              total_purchases: (Number(customer.total_purchases) || 0) + (Number(bill.total_amount) || 0),
              outstanding_balance: (Number(customer.outstanding_balance) || 0) + credit
            })
            .eq('id', bill.customer_id)
            .eq('user_id', userId);
          if (custError) throw custError;
          customerUpdated = true;
        }
      }

      return savedBill;
    } catch (error) {
      // Roll back everything that already landed.
      try {
        for (const row of processed) await adjustStock(row.product_id, row.quantity);
      } catch (_) {}

      if (customerUpdated && customerSnapshot) {
        try {
          await client()
            .from('customers')
            .update({
              total_purchases: customerSnapshot.total_purchases,
              outstanding_balance: customerSnapshot.outstanding_balance
            })
            .eq('id', customerSnapshot.id)
            .eq('user_id', userId);
        } catch (_) {}
      }

      try {
        await client().from('bills').delete().eq('id', billId).eq('user_id', userId);
      } catch (_) {}

      throw error;
    }
  }

  async function createBill(billData) {
    return createBillTransaction(billData, [], []);
  }

  async function updateBill(id, updates) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('bills')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deleteBill(id) {
    const userId = requireUser();
    const items = await getBillItems(id);
    for (const item of items) {
      if (item.product_id) {
        try { await adjustStock(item.product_id, Number(item.quantity) || 0); } catch (_) {}
      }
    }
    const { error } = await client().from('bills').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  }

  async function createBillItem(itemData) {
    const { data, error } = await client().from('bill_items').insert(itemData).select().single();
    if (error) throw error;
    return data;
  }

  // -------------------------------------------------------------- customers

  async function getCustomers() {
    const userId = requireUser();
    const { data, error } = await client()
      .from('customers')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function searchCustomers(query) {
    const userId = requireUser();
    const term = String(query || '').trim();
    if (!term) return [];
    const safe = term.replace(/[%,()]/g, '');
    const { data, error } = await client()
      .from('customers')
      .select('*')
      .eq('user_id', userId)
      .or('name.ilike.%' + safe + '%,phone.ilike.%' + safe + '%')
      .limit(10);
    if (error) throw error;
    return data || [];
  }

  async function createCustomer(customerData) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('customers')
      .insert({ ...customerData, user_id: userId })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function updateCustomer(id, updates) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('customers')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  // --------------------------------------------------------------- products

  async function getProducts(includeInactive) {
    const userId = requireUser();
    let query = client().from('products').select('*').eq('user_id', userId);
    if (!includeInactive) query = query.eq('is_active', true);
    const { data, error } = await query.order('name', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function searchProducts(query) {
    const userId = requireUser();
    const term = String(query || '').trim();
    if (!term) return [];
    const safe = term.replace(/[%,()]/g, '');
    const { data, error } = await client()
      .from('products')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .or('name.ilike.%' + safe + '%,barcode.ilike.%' + safe + '%,sku.ilike.%' + safe + '%')
      .limit(10);
    if (error) throw error;
    return data || [];
  }

  async function createProduct(productData) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('products')
      .insert({ ...productData, user_id: userId })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function updateProduct(id, updates) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('products')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deleteProduct(id) {
    return updateProduct(id, { is_active: false });
  }

  // --------------------------------------------------------------- payments

  async function getPaymentsForBill(billId) {
    const { data, error } = await client()
      .from('payments')
      .select('*')
      .eq('bill_id', billId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function createPayment(paymentData) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('payments')
      .insert({ ...paymentData, user_id: userId })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  // --------------------------------------------------------------- expenses

  async function getExpenses() {
    const userId = requireUser();
    const { data, error } = await client()
      .from('expenses')
      .select('*')
      .eq('user_id', userId)
      .order('expense_date', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function createExpense(expenseData) {
    const userId = requireUser();
    const { data, error } = await client()
      .from('expenses')
      .insert({ ...expenseData, user_id: userId })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deleteExpense(id) {
    const userId = requireUser();
    const { error } = await client().from('expenses').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  }

  // -------------------------------------------------------- business profile

  async function getBusinessProfile() {
    const userId = requireUser();
    const { data, error } = await client()
      .from('business_profiles')
      .select('*')
      .eq('user_id', userId)
      .limit(1);
    if (error) throw error;
    return (data && data[0]) || null;
  }

  async function saveBusinessProfile(profileData) {
    const userId = requireUser();
    // business_profiles has a unique index on user_id, so this is one atomic
    // statement and cannot create duplicate profiles.
    const { data, error } = await client()
      .from('business_profiles')
      .upsert({ ...profileData, user_id: userId }, { onConflict: 'user_id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  // ---------------------------------------------------------------- offline

  async function syncOfflineData() {
    if (!isOnline()) return { synced: 0 };
    const userId = uid();
    if (!userId) return { synced: 0 };

    const pending = await idbGetAll('pending_bills');
    let synced = 0;

    for (const row of pending) {
      if (row.user_id && row.user_id !== userId) continue;
      try {
        await createBillTransaction(row.bill, row.items, row.payments);
        await idbDelete('pending_bills', row.id);
        synced++;
      } catch (error) {
        console.error('Offline bill sync failed', row.id, error);
      }
    }
    return { synced };
  }

  async function pendingBillCount() {
    try {
      const rows = await idbGetAll('pending_bills');
      return rows.length;
    } catch (_) {
      return 0;
    }
  }

  window.addEventListener('online', () => {
    updateOfflineStatus();
    syncOfflineData();
  });
  window.addEventListener('offline', updateOfflineStatus);

  // ------------------------------------------------------------------ export

  window.db = {
    initOfflineDB: openDb,
    isOnline,
    updateOfflineStatus,
    getCurrentUserId: uid,
    uuid,
    nextBillNumber,
    // bills
    getBills,
    createBill,
    createBillTransaction,
    updateBill,
    deleteBill,
    getBillItems,
    createBillItem,
    // stock / products
    adjustStock,
    updateProductStock: adjustStock,
    getProducts,
    searchProducts,
    createProduct,
    updateProduct,
    deleteProduct,
    // customers
    getCustomers,
    searchCustomers,
    createCustomer,
    updateCustomer,
    // payments
    createPayment,
    getPaymentsForBill,
    // expenses
    getExpenses,
    createExpense,
    deleteExpense,
    // profile
    getBusinessProfile,
    saveBusinessProfile,
    // offline
    syncOfflineData,
    pendingBillCount
  };
})();
