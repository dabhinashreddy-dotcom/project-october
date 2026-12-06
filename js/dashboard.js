// ============================================================================
// NARIUS By Abhinash - Dashboard
// Real Supabase records only. A bounded window plus small aggregate queries
// keep this page fast even after thousands of historical bills.
//
// The dashboard intentionally keeps only the high-level figures:
//   - four compact key metrics
//   - the full-width Sales History with per-bill actions
//   - customer feedback
//   - Sales Overview, moved to the bottom of the page
// Payment breakdown, best-selling products and peak hours live in Analytics,
// where the detailed reports belong.
// ============================================================================

(function () {
  'use strict';

  const money = (value) => {
    const n = Number(value) || 0;
    return (n < 0 ? '-₹' : '₹') + Math.abs(n).toFixed(2);
  };

  const shortMoney = (value) => {
    const n = Number(value) || 0;
    if (Math.abs(n) >= 100000) return '₹' + (n / 100000).toFixed(1) + 'L';
    if (Math.abs(n) >= 1000) return '₹' + (n / 1000).toFixed(1) + 'k';
    return '₹' + Math.round(n);
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  const startOfDay = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  };

  const addDays = (date, days) => {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
  };

  const startOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1);

  const isoDate = (date) => {
    const d = new Date(date);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  const paymentLabel = (method) => {
    const map = { cash: 'Cash', upi: 'UPI', card: 'Card', credit: 'Credit', split: 'Split', other: 'Other' };
    return map[method] || (method ? String(method).charAt(0).toUpperCase() + String(method).slice(1) : 'Other');
  };

  const orderTypeLabel = (type) => {
    if (type === 'dine_in') return 'Dine-in';
    if (type === 'takeaway') return 'Takeaway';
    return '—';
  };

  const tokenText = (value) => {
    if (value == null || value === '') return '';
    const n = Number(value);
    return Number.isFinite(n) ? String(n).padStart(3, '0') : String(value);
  };

  function badgeClass(status) {
    if (status === 'paid') return 'badge-success';
    if (status === 'partial' || status === 'credit') return 'badge-warning';
    if (status === 'offline') return 'badge-info';
    return 'badge-danger';
  }

  function billActions(bill) {
    const id = encodeURIComponent(bill.id);
    const links = [];
    if (bill.public_token) {
      links.push('<a class="dash-action" href="bill.html?token=' +
        encodeURIComponent(bill.public_token) + '" target="_blank" rel="noopener">View</a>');
    }
    if (!bill.voided_at) {
      links.push('<a class="dash-action" href="sales.html?bill=' + id + '&action=edit">Edit</a>');
    }
    links.push('<a class="dash-action" href="sales.html?bill=' + id + '&action=reprint">Reprint</a>');
    links.push('<a class="dash-action" href="sales.html?bill=' + id + '&action=pdf">PDF</a>');
    if (!bill.voided_at) {
      links.push('<a class="dash-action danger" href="sales.html?bill=' + id + '&action=cancel">Cancel</a>');
    }
    return '<div class="dash-row-actions">' + links.join('') + '</div>';
  }

  function renderRecent(rows) {
    const container = document.getElementById('recent-sales-container');
    if (!container) return;
    if (!rows.length) {
      container.innerHTML = '<p class="empty-state">No sales yet. Create your first bill.</p>';
      return;
    }

    const body = rows.map((bill) => {
      const number = bill.bill_no != null ? bill.bill_no : bill.bill_number;
      const token = tokenText(bill.token_no);
      const date = new Date(bill.created_at || bill.bill_date || Date.now());
      const status = bill.voided_at ? 'cancelled' : String(bill.payment_status || 'pending');
      const printStatus = String(bill.print_status || 'unprinted');
      const printLabel = printStatus === 'printed' ? 'Printed'
        : printStatus === 'saved' ? 'Saved'
        : printStatus === 'requested' ? 'Print requested'
        : 'Unprinted';
      return '<tr class="' + (bill.voided_at ? 'row-voided' : '') + '">' +
        '<td><strong>#' + escapeHtml(number != null ? number : '') + '</strong></td>' +
        '<td>' + (token ? '<span class="token-badge">' + escapeHtml(token) + '</span>' : '<span class="text-muted">—</span>') + '</td>' +
        '<td class="dash-nowrap">' + escapeHtml(date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })) +
        '<br><span class="text-muted">' + escapeHtml(date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })) + '</span></td>' +
        '<td>' + escapeHtml(bill.customer_name || 'Walk-in') +
        (bill.customer_phone ? '<br><span class="text-muted">' + escapeHtml(bill.customer_phone) + '</span>' : '') + '</td>' +
        '<td class="dash-nowrap">' + escapeHtml(orderTypeLabel(bill.order_type)) +
        (bill.table_no ? '<br><span class="text-muted">Table ' + escapeHtml(bill.table_no) + '</span>' : '') + '</td>' +
        '<td class="dash-nowrap"><strong>' + money(bill.total_amount) + '</strong></td>' +
        '<td class="dash-nowrap">' + escapeHtml(paymentLabel(bill.payment_method)) + '</td>' +
        '<td><span class="badge ' + badgeClass(status) + '">' + escapeHtml(status) + '</span>' +
        '<br><span class="text-muted dash-print-state">' + escapeHtml(printLabel) + '</span></td>' +
        '<td>' + billActions(bill) + '</td>' +
        '</tr>';
    }).join('');

    container.innerHTML =
      '<div class="table-wrapper"><table class="data-table dash-sales-table"><thead><tr>' +
      '<th>Bill</th><th>Token</th><th>Date / Time</th><th>Customer</th><th>Order</th>' +
      '<th>Total</th><th>Payment</th><th>Status</th><th>Actions</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = window.initProtectedPage ? await window.initProtectedPage() : null;
    if (!user) return;

    const container = document.getElementById('recent-sales-container');

    try {
      const now = new Date();
      const today = startOfDay(now);
      const tomorrow = addDays(today, 1);
      const monthStart = startOfMonth(now);
      const rangeStart = addDays(today, -13);
      const fetchStart = addDays(monthStart, 0) < rangeStart ? monthStart : rangeStart;

      const [rangeBills, recentPage, customerCount, orderCount, feedback] = await Promise.all([
        window.db.getBillsForRange(fetchStart.toISOString(), tomorrow.toISOString()),
        window.db.getBillsPage({ page: 1, pageSize: 8 }).catch(() => ({ rows: [] })),
        window.db.getCustomerCount().catch(() => 0),
        window.db.getActiveBillCount().catch(() => 0),
        window.db.getFeedbackSummary().catch(() => null)
      ]);

      const active = rangeBills.filter((bill) => !bill.voided_at);
      const todayBills = active.filter((bill) => {
        const t = new Date(bill.created_at);
        return t >= today && t < tomorrow;
      });
      const monthBills = active.filter((bill) => {
        const t = new Date(bill.created_at);
        return t >= monthStart && t < tomorrow;
      });

      const todaySales = todayBills.reduce((sum, bill) => sum + (Number(bill.total_amount) || 0), 0);
      const monthSales = monthBills.reduce((sum, bill) => sum + (Number(bill.total_amount) || 0), 0);
      const monthAov = monthBills.length ? monthSales / monthBills.length : 0;

      setText('dash-today-label', now.toLocaleDateString('en-IN', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
      }) + ' · live business summary');
      setText('dash-today-sales', money(todaySales));
      setText('dash-today-meta', todayBills.length
        ? todayBills.length + ' bill(s) · avg ' + money(todaySales / todayBills.length)
        : 'No completed bills yet today.');
      setText('dash-total-orders', String(orderCount));
      setText('dash-total-orders-note', 'Completed bills · all time');
      setText('dash-aov', money(monthAov));
      setText('dash-aov-note', monthBills.length
        ? 'This month · ' + monthBills.length + ' bill(s)'
        : 'No bills this month yet');
      setText('dash-total-customers', String(customerCount));
      setText('dash-customers-note', 'Saved customer records');

      // ---------------------------------------------------------- trend
      const trendWrap = document.getElementById('dash-trend');
      const buckets = {};
      active.forEach((bill) => {
        const t = new Date(bill.created_at);
        if (t < rangeStart || t >= tomorrow) return;
        const key = isoDate(t);
        buckets[key] = (buckets[key] || 0) + (Number(bill.total_amount) || 0);
      });
      const keys = [];
      for (let i = 0; i < 14; i++) keys.push(isoDate(addDays(rangeStart, i)));
      const values = keys.map((key) => buckets[key] || 0);
      const maxTrend = Math.max.apply(null, values.concat([1]));
      const trendTotal = values.reduce((sum, value) => sum + value, 0);
      setText('dash-trend-total', shortMoney(trendTotal) + ' in 14 days');
      if (trendWrap) {
        if (!trendTotal) {
          trendWrap.innerHTML = '<div class="dash-empty">No completed sales in the last 14 days.</div>';
        } else {
          trendWrap.innerHTML = '<div class="dash-trend">' + keys.map((key, index) => {
            const date = new Date(key + 'T00:00:00');
            const label = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
            const value = values[index];
            return '<div class="dash-trend-col" title="' + escapeHtml(label + ': ' + money(value)) + '">' +
              '<div class="dash-trend-bar" style="height:' + (value ? Math.max(4, Math.round((value / maxTrend) * 120)) : 2) + 'px"></div>' +
              '<span>' + escapeHtml(label) + '</span></div>';
          }).join('') + '</div>';
        }
      }

      // --------------------------------------------------- feedback
      const feedbackAverage = document.getElementById('dash-feedback-average');
      const feedbackStars = document.getElementById('dash-feedback-stars');
      const feedbackCount = document.getElementById('dash-feedback-count');
      const feedbackRecent = document.getElementById('dash-feedback-recent');
      const summary = feedback || { count: 0, average: 0, recent: [] };
      if (feedbackAverage) feedbackAverage.textContent = summary.count ? summary.average.toFixed(1) : '—';
      if (feedbackCount) {
        feedbackCount.textContent = summary.count
          ? summary.count + ' rating' + (summary.count === 1 ? '' : 's') + ' from ' + summary.count + ' bill' + (summary.count === 1 ? '' : 's')
          : 'No feedback yet';
      }
      if (feedbackStars) {
        const filled = Math.round(Number(summary.average) || 0);
        feedbackStars.innerHTML = Array.from({ length: 5 }, (_, index) =>
          '<span class="' + (index < filled ? 'on' : '') + '">★</span>').join('');
      }
      if (feedbackRecent) {
        const recentFeedback = summary.recent || [];
        feedbackRecent.innerHTML = recentFeedback.length
          ? recentFeedback.map((row) => {
            const rating = Math.max(1, Math.min(5, Math.round(Number(row.rating) || 0)));
            return '<div class="dash-feedback-item">' +
              '<div class="dash-feedback-item-head"><span class="dash-stars small">' +
              Array.from({ length: 5 }, (_, index) => '<span class="' + (index < rating ? 'on' : '') + '">★</span>').join('') +
              '</span>' +
              '<span class="text-muted">' + (row.bill_no != null ? 'Bill #' + escapeHtml(row.bill_no) + ' · ' : '') +
              new Date(row.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + '</span></div>' +
              (row.note ? '<p>' + escapeHtml(row.note) + '</p>' : '<p class="text-muted">No note left.</p>') +
              '</div>';
          }).join('')
          : '<div class="dash-empty">Customer ratings will appear here once bills are scanned.</div>';
      }

      // --------------------------------------------------- recent sales
      renderRecent((recentPage && recentPage.rows) || []);
      if (container) {
        const historyNote = document.getElementById('dash-history-note');
        if (historyNote) historyNote.textContent = (recentPage && recentPage.total)
          ? recentPage.total + ' bill' + (recentPage.total === 1 ? '' : 's') + ' total'
          : 'Most recent bills';
      }
    } catch (error) {
      console.error('Dashboard error', error);
      if (container) {
        container.innerHTML = '<p class="empty-state">Could not load dashboard data: ' + escapeHtml(error.message) + '</p>';
      }
    }
  });
})();
