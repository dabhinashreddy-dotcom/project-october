// ============================================================================
// NARIUS By Abhinash - Database Operations with Offline Support
// ============================================================================

const DB_NAME = 'NARIUSBillDB';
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
window.addEventListener('offline', updateOfflineStatus);

function getCurrentUserId() {
  const user = window.isLoggedIn ? window.isLoggedIn() : null;
  return user && user.id ? user.id : null;
}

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

// ============================================================================
// BILLS
// ============================================================================

async function getBills() {
  const userId = getCurrentUserId();
  const { data, error } = await supabase
    .from('bills')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

async function createBill(billData) {
  const userId = getCurrentUserId();
  const offlineId = 'offline_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  const billToInsert = { ...billData, user_id: userId, offline_id: offlineId, is_synced: isOnline() };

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
  const userId = getCurrentUserId();
  if (!isOnline()) {
    await saveOffline('bills', { ...updates, id, offline_id: id });
    await addToSyncQueue('update', 'bills', { ...updates, id }, id);
    return { ...updates, id };
  }

  const { data, error } = await supabase.from('bills').update(updates).eq('id', id).eq('user_id', userId).select().single();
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

// ============================================================================
// PRODUCT STOCK MANAGEMENT
// ============================================================================

async function updateProductStock(productId, quantityDelta) {
  // Use a Supabase RPC for atomic stock update
  const { data, error } = await supabase
    .rpc('update_product_stock', { p_id: productId, p_qty: quantityDelta });
  
  if (error) throw error;
  return data;
}

// Also add a fallback direct update for environments without RPC
async function updateProductStockFallback(productId, quantityDelta) {
  // Get current product
  const { data: product, error: prodError } = await supabase
    .from('products')
    .select('stock_quantity')
    .eq('id', productId)
    .single();
  
  if (prodError || !product) throw prodError || new Error('Product not found');
  
  const newStock = product.stock_quantity + quantityDelta;
  if (newStock < 0) throw new Error('Stock cannot go negative');
  
  // Update the product
  const { error } = await supabase
    .from('products')
    .update({ stock_quantity: newStock })
    .eq('id', productId);
  
  if (error) throw error;
  return { stock_quantity: newStock };
}

// Use the RPC version if available, fallback to direct update
window.updateProductStock = async function(productId, quantityDelta) {
  try {
    return await updateProductStock(productId, quantityDelta);
  } catch (e) {
    // Fallback to direct update
    return await updateProductStockFallback(productId, quantityDelta);
  }
}

// ============================================================================
// CUSTOMERS
// ============================================================================

async function getCustomers() {
  const userId = getCurrentUserId();
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('user_id', userId)
    .order('name');
  if (error) throw error;
  return data || [];
}

async function searchCustomers(query, userId) {
  if (!query) return [];
  const uid = userId || getCurrentUserId();
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('user_id', uid)
    .or(`name.ilike.%${query}%,phone.ilike.%${query}%`)
    .limit(10);
  if (error) throw error;
  return data || [];
}

async function createCustomer(customerData) {
  const userId = getCurrentUserId();
  if (!isOnline()) {
    await saveOffline('customers', { ...customerData, user_id: userId });
    await addToSyncQueue('insert', 'customers', { ...customerData, user_id: userId }, 'offline_' + Date.now());
    return { ...customerData, user_id: userId };
  }

  const { data, error } = await supabase.from('customers').insert({ ...customerData, user_id: userId }).select().single();
  if (error) throw error;
  return data;
}

// ============================================================================
// PRODUCTS
// ============================================================================

async function getProducts() {
  const userId = getCurrentUserId();
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return data || [];
}

async function searchProducts(query, userId) {
  if (!query) return [];
  const uid = userId || getCurrentUserId();
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('user_id', uid)
    .eq('is_active', true)
    .or(`name.ilike.%${query}%,barcode.ilike.%${query}%,sku.ilike.%${query}%`)
    .limit(10);
  if (error) throw error;
  return data || [];
}

async function createProduct(productData) {
  const userId = getCurrentUserId();
  if (!isOnline()) {
    await saveOffline('products', { ...productData, user_id: userId });
    await addToSyncQueue('insert', 'products', { ...productData, user_id: userId }, 'offline_' + Date.now());
    return { ...productData, user_id: userId };
  }

  const { data, error } = await supabase.from('products').insert({ ...productData, user_id: userId }).select().single();
  if (error) throw error;
  return data;
}

// ============================================================================
// PAYMENTS
// ============================================================================

async function createPayment(paymentData) {
  const userId = getCurrentUserId();
  if (!isOnline()) {
    await saveOffline('payments', { ...paymentData, user_id: userId });
    await addToSyncQueue('insert', 'payments', { ...paymentData, user_id: userId }, 'offline_' + Date.now());
    return { ...paymentData, user_id: userId };
  }

  const { data, error } = await supabase.from('payments').insert({ ...paymentData, user_id: userId }).select().single();
  if (error) throw error;
  return data;
}

async function getPaymentsForBill(billId) {
  const { data, error } = await supabase.from('payments').select('*').eq('bill_id', billId);
  if (error) throw error;
  return data || [];
}

// ============================================================================
// EXPENSES
// ============================================================================

async function getExpenses() {
  const userId = getCurrentUserId();
  const { data, error } = await supabase
    .from('expenses')
    .select('*')
    .eq('user_id', userId)
    .order('expense_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

async function createExpense(expenseData) {
  const userId = getCurrentUserId();
  if (!isOnline()) {
    await saveOffline('expenses', { ...expenseData, user_id: userId });
    await addToSyncQueue('insert', 'expenses', { ...expenseData, user_id: userId }, 'offline_' + Date.now());
    return { ...expenseData, user_id: userId };
  }

  const { data, error } = await supabase.from('expenses').insert({ ...expenseData, user_id: userId }).select().single();
  if (error) throw error;
  return data;
}

// ============================================================================
// BUSINESS PROFILE
// ============================================================================

async function getBusinessProfile(userId) {
  const uid = userId || getCurrentUserId();
  const { data, error } = await supabase.from('business_profiles').select('*').eq('user_id', uid).single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

async function saveBusinessProfile(profileData) {
  const userId = getCurrentUserId();
  const { data, error } = await supabase
    .from('business_profiles')
    .upsert({ ...profileData, user_id: userId })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ============================================================================
// OFFLINE SUPPORT
// ============================================================================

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
  updateProductStock,
  getCustomers, searchCustomers, createCustomer,
  getProducts, searchProducts, createProduct,
  createPayment, getPaymentsForBill,
  getExpenses, createExpense,
  getBusinessProfile, saveBusinessProfile,
  syncOfflineData, saveOffline, addToSyncQueue,
  getCurrentUserId
};
