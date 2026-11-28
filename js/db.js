// ============================================================================
// Database Operations with Offline Support
// ============================================================================

const DB_NAME = 'WaffleBillDB';
const DB_VERSION = 1;
let db = null;

function initOfflineDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { db = request.result; resolve(db); };
    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      const stores = ['bills', 'bill_items', 'customers', 'products', 'payments', 'expenses', 'sync_queue'];
      stores.forEach(store => {
        if (!database.objectStoreNames.contains(store)) {
          const os = database.createObjectStore(store, { keyPath: 'id', autoIncrement: true });
          os.createIndex('user_id', 'user_id', { unique: false });
          os.createIndex('synced', 'synced', { unique: false });
        }
      });
    };
  });
}

function isOnline() { return navigator.onLine; }

function updateOfflineStatus() {
  const statusBtn = document.getElementById('offline-status');
  const dot = statusBtn?.querySelector('.status-dot');
  if (statusBtn) {
    if (isOnline()) {
      statusBtn.textContent = 'Online';
      statusBtn.insertAdjacentHTML('afterbegin', '<span class="status-dot"></span>');
      statusBtn.classList.remove('offline');
    } else {
      statusBtn.textContent = 'Offline';
      statusBtn.insertAdjacentHTML('afterbegin', '<span class="status-dot offline"></span>');
      statusBtn.classList.add('offline');
    }
  }
}

window.addEventListener('online', () => { updateOfflineStatus(); syncOfflineData(); });
async function supabaseCall(fn) {
  try {
    const result = await fn();
    if (result.error) throw result.error;
    return result.data;
  } catch (err) {
    if (!isOnline()) {
      throw new Error('Offline - changes will sync when connection returns');
    }
    throw err;
  }
}

async function getBills() {
  const { data, error } = await supabase.from('bills').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

async function createBill(billData) {
  const offlineId = 'offline_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  const billToInsert = { ...billData, offline_id: offlineId, is_synced: isOnline() };

  if (!isOnline()) {
    await saveOffline('bills', billToInsert);
    await addToSyncQueue('insert', 'bills', billToInsert, offlineId);
    return { ...billToInsert, id: offlineId };
  }

  const { data, error } = await supabase.from('bills').insert(billToInsert).select().single();
  if (error) throw error;
  return data;
}

async function updateBill(id, updates) {
  if (!isOnline()) {
    await saveOffline('bills', { ...updates, id, offline_id: id });
    await addToSyncQueue('update', 'bills', { ...updates, id }, id);
    return { ...updates, id };
  }

  const { data, error } = await supabase.from('bills').update(updates).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

async function getBillItems(billId) {
  const { data, error } = await supabase.from('bill_items').select('*').eq('bill_id', billId);
  if (error) throw error;
  return data || [];
}

async function createBillItem(itemData) {
  if (!isOnline()) {
    await saveOffline('bill_items', itemData);
    await addToSyncQueue('insert', 'bill_items', itemData, itemData.offline_id || 'offline_' + Date.now());
    return itemData;
  }

  const { data, error } = await supabase.from('bill_items').insert(itemData).select().single();
  if (error) throw error;
  return data;
}
async function getCustomers() {
  const { data, error } = await supabase.from('customers').select('*').order('name');
  if (error) throw error;
  return data || [];
}

async function searchCustomers(query, userId) {
  if (!query) return [];
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('user_id', userId)
    .or(`name.ilike.%${query}%,phone.ilike.%${query}%`)
    .limit(10);
  if (error) throw error;
  return data || [];
}

async function createCustomer(customerData) {
  if (!isOnline()) {
    await saveOffline('customers', customerData);
    await addToSyncQueue('insert', 'customers', customerData, customerData.offline_id || 'offline_' + Date.now());
    return customerData;
  }

  const { data, error } = await supabase.from('customers').insert(customerData).select().single();
  if (error) throw error;
  return data;
}

async function getProducts() {
  const { data, error } = await supabase.from('products').select('*').eq('is_active', true).order('name');
  if (error) throw error;
  return data || [];
}

async function searchProducts(query, userId) {
  if (!query) return [];
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('user_id', userId)
    .eq('is_active', true)
    .or(`name.ilike.%${query}%,barcode.ilike.%${query}%,sku.ilike.%${query}%`)
    .limit(10);
  if (error) throw error;
  return data || [];
}

async function createProduct(productData) {
  if (!isOnline()) {
    await saveOffline('products', productData);
    await addToSyncQueue('insert', 'products', productData, productData.offline_id || 'offline_' + Date.now());
    return productData;
  }

  const { data, error } = await supabase.from('products').insert(productData).select().single();
  if (error) throw error;
  return data;
}

async function createPayment(paymentData) {
  if (!isOnline()) {
    await saveOffline('payments', paymentData);
    await addToSyncQueue('insert', 'payments', paymentData, paymentData.offline_id || 'offline_' + Date.now());
    return paymentData;
  }

  const { data, error } = await supabase.from('payments').insert(paymentData).select().single();
  if (error) throw error;
  return data;
}

async function getPaymentsForBill(billId) {
  const { data, error } = await supabase.from('payments').select('*').eq('bill_id', billId);
  if (error) throw error;
  return data || [];
}
async function getExpenses() {
  const { data, error } = await supabase.from('expenses').select('*').order('expense_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

async function createExpense(expenseData) {
  if (!isOnline()) {
    await saveOffline('expenses', expenseData);
    await addToSyncQueue('insert', 'expenses', expenseData, expenseData.offline_id || 'offline_' + Date.now());
    return expenseData;
  }

  const { data, error } = await supabase.from('expenses').insert(expenseData).select().single();
  if (error) throw error;
  return data;
}

async function getBusinessProfile(userId) {
  const { data, error } = await supabase.from('business_profiles').select('*').eq('user_id', userId).single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

async function saveBusinessProfile(profileData) {
  const { data, error } = await supabase.from('business_profiles').upsert(profileData).select().single();
  if (error) throw error;
  return data;
}

async function saveOffline(storeName, data) {
  if (!db) await initOfflineDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).add({ ...data, synced: false, created_at: new Date().toISOString() });
  return tx.complete;
}

async function addToSyncQueue(operation, tableName, recordData, offlineId) {
  if (!db) await initOfflineDB();
  const tx = db.transaction('sync_queue', 'readwrite');
  tx.objectStore('sync_queue').add({
    operation, table_name: tableName, record_data: recordData,
    offline_id: offlineId, created_at: new Date().toISOString()
  });
  return tx.complete;
}

async function syncOfflineData() {
  if (!isOnline()) return;
  if (!db) await initOfflineDB();
  const tx = db.transaction('sync_queue', 'readonly');
  const queue = await new Promise(resolve => {
    const req = tx.objectStore('sync_queue').getAll();
    req.onsuccess = () => resolve(req.result);
  });

  for (const item of queue) {
    try {
      if (item.operation === 'insert') {
        await supabase.from(item.table_name).insert(item.record_data);
      } else if (item.operation === 'update') {
        await supabase.from(item.table_name).update(item.record_data).eq('id', item.record_data.id);
      }
      const delTx = db.transaction('sync_queue', 'readwrite');
      delTx.objectStore('sync_queue').delete(item.id);
    } catch (err) { console.error('Sync failed for', item.table_name, err); }
  }
}

// Exports
window.db = {
  initOfflineDB, isOnline, updateOfflineStatus,
  getBills, createBill, updateBill,
  getBillItems, createBillItem,
  getCustomers, searchCustomers, createCustomer,
  getProducts, searchProducts, createProduct,
  createPayment, getPaymentsForBill,
  getExpenses, createExpense,
  getBusinessProfile, saveBusinessProfile,
  syncOfflineData, saveOffline, addToSyncQueue
};
window.addEventListener('offline', updateOfflineStatus);