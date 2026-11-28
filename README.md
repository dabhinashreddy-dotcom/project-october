# Waffle Bill POS - Professional Billing & POS Software

A complete, professional billing and Point of Sale (POS) web application with Supabase backend, offline support, PDF invoicing, WhatsApp sharing, and Waffle Yellow themed UI.

## 🚀 Quick Start

### Step 1: Set Up Supabase Database

1. Go to your Supabase project: https://app.supabase.com/project/zytmizxkqrwgkaaqauop
2. In the left sidebar, click **SQL Editor**
3. Click **New Query**
4. Copy the entire contents of `supabase/schema.sql`
5. Paste it into the SQL Editor
6. Click **Run** to create all tables, indexes, RLS policies, and triggers

### Step 2: Configure Environment

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. The `.env` file already contains your Supabase URL and Anon key — no changes needed.

### Step 3: Run the Application

Since this is a frontend-only application (connects directly to Supabase), you can:

**Option A: Open directly in browser**
- Open `index.html` in your web browser

**Option B: Serve with a local server (recommended)**
```bash
# Using Python
python -m http.server 8000
# Then visit: http://localhost:8000

# Using Node.js
npx serve .
# Then visit: http://localhost:5000
```

### Step 4: Create Your Account

1. Open the application in your browser
2. Click "Sign Up" to create your account
3. Verify your email (Supabase will send a confirmation link)
4. Sign in with your credentials

## 📁 Project Structure

```
/workspace/
├── .env                  # Supabase credentials (never commit)
├── .env.example          # Environment template
├── .gitignore            # Git ignore rules
├── README.md             # This file
├── supabase/
│   └── schema.sql        # Database schema & RLS policies
├── index.html            # Login / Sign up page
├── dashboard.html        # Main dashboard
├── billing.html          # POS billing interface
├── sales.html            # Sales history
├── customers.html        # Customer management
├── products.html         # Product catalog
├── inventory.html        # Inventory management
├── expenses.html         # Expense tracking
├── analytics.html        & Reports
├── backup.html           & Restore
├── settings.html         & Settings
├── business-profile.html & Business profile
├── invoice-customization.html & Invoice templates
├── customer-details.html & Customer purchase history
├── css/
│   ├── style.css         # Main stylesheet (Waffle Yellow theme)
│   ├── dark-mode.css     # Dark mode variables
│   └── billing.css       # Billing-specific styles
├── js/
│   ├── supabase-client.js # Supabase connection & helpers
│   ├── auth.js            # Authentication logic
│   ├── db.js              # Database operations + offline sync
│   ├── dashboard.js       # Dashboard logic
│   ├── billing.js         # POS billing logic
│   ├── sales.js           # Sales history logic
│   ├── customers.js       # Customer logic
│   ├── products.js        # Product logic
│   ├── inventory.js       # Inventory logic
│   ├── expenses.js        # Expense logic
│   ├── analytics.js       & Reports logic
│   ├── backup.js          & Restore logic
│   ├── settings.js        & Settings logic
│   ├── pdf-generator.js   # PDF invoice generation
│   ├── whatsapp.js        # WhatsApp bill sharing
│   └── offline.js         # Offline support & sync
├── sw.js                  # Service worker (offline caching)
└── manifest.json          # PWA manifest
```

## 🔐 Security

- **Row Level Security (RLS)** is enabled on all tables
- Users can only access their own data
- The Anon key is safe to use in frontend (RLS protects data)
- Never share your Service Role key
- All credentials are in `.env` (not committed to git)

## 📱 Offline Support

- Service worker caches static assets
- IndexedDB stores data for offline use
- Changes sync automatically when connection returns
- Conflict prevention with offline IDs

## 🖨️ Printing

- PDF invoices generated client-side (jsPDF)
- Optimized for 58mm and 80mm thermal printers
- WhatsApp bill sharing included

## 🆘 Support

If you need help with Supabase setup, check the SQL Editor in your Supabase dashboard or contact support.