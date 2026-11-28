// ============================================================================
// Dashboard Logic
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  const userId = session.user.id;

  try {
    const bills = await db.getBills();
    const customers = await db.getCustomers();
    const products = await db.getProducts();

    // Stats
    const totalSales = bills.reduce((sum, b) => sum + (b.total_amount || 0), 0);
    document.getElementById('stat-bills').textContent = bills.length;
    document.getElementById('stat-customers').textContent = customers.length;
    document.querySelector('.stat-card:nth-child(1) h3').textContent = '₹' + totalSales.toFixed(2);

    // Outstanding balance
    const outstanding = customers.reduce((sum, c) => sum + (c.outstanding_balance || 0), 0);
    document.getElementById('stat-outstanding').textContent = '₹' + outstanding.toFixed(2);

    // Recent sales table
    const container = document.getElementById('recent-sales-container');
    if (bills.length === 0) {
      container.innerHTML = '<p class="empty-state">No sales yet. Start billing!</p>';
    } else {
      const recent = bills.slice(0, 10);
      let html = '<table><thead><tr><th>Bill #</th><th>Customer</th><th>Date</th><th>Amount</th><th>Status</th></tr></thead><tbody>';
      recent.forEach(b => {
        html += `<tr>
          <td>${b.bill_number}</td>
          <td>${b.customer_name || 'Walk-in'}</td>
          <td>${new Date(b.created_at).toLocaleDateString()}</td>
          <td>₹${(b.total_amount || 0).toFixed(2)}</td>
          <td><span style="color:${b.payment_status === 'paid' ? '#00B894' : '#E74C3C'}">${b.payment_status}</span></td>
        </tr>`;
      });
      html += '</tbody></table>';
      container.innerHTML = html;
    }
  } catch (err) {
    console.error('Dashboard error', err);
  }
});