-- ============================================================================
-- NARIUS By Abhinash - Supabase Database Schema
-- Simple ID/Password Authentication (No Supabase Auth)
-- Run this in your Supabase SQL Editor: https://app.supabase.com/project/_/sql
-- ============================================================================
create extension if not exists "pgcrypto";

create table users (
  id uuid default gen_random_uuid() primary key,
  username text unique not null,
  password_hash text not null,
  role text default 'owner',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

insert into users (username, password_hash, role) values 
  ('admin', '$2a$10$K7.L1FjG8QwZ5eR6tY8uOeP4qW2rT1aS3dF5gH6jK7lM8nO9pQ0rS', 'owner')
on conflict (username) do nothing;

create table business_profiles (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  business_name text not null default 'NARIUS By Abhinash',
  business_address text,
  business_phone text,
  business_email text,
  gst_number text,
  business_logo_url text,
  primary_color text default '#F5D76E',
  invoice_template text default 'classic',
  currency text default 'INR',
  tax_name text default 'GST',
  default_tax_rate numeric default 18,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table customers (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  name text not null,
  phone text,
  address text,
  gst_number text,
  total_purchases numeric default 0,
  outstanding_balance numeric default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table products (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  name text not null,
  sku text,
  barcode text,
  category text,
  purchase_price numeric default 0,
  selling_price numeric default 0,
  stock_quantity integer default 0,
  min_stock_level integer default 0,
  unit text default 'pcs',
  hsn_code text,
  gst_rate numeric default 18,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table bills (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  customer_id uuid references customers(id) on delete set null,
  bill_number text not null,
  bill_date timestamptz default now(),
  customer_name text,
  customer_phone text,
  customer_address text,
  subtotal numeric default 0,
  discount_amount numeric default 0,
  discount_type text default 'fixed',
  tax_amount numeric default 0,
  total_amount numeric default 0,
  payment_status text default 'pending',
  payment_method text,
  payment_details jsonb default '{}',
  notes text,
  is_synced boolean default true,
  offline_id text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(user_id, bill_number)
);

create table bill_items (
  id uuid default gen_random_uuid() primary key,
  bill_id uuid references bills(id) on delete cascade not null,
  product_id uuid references products(id) on delete set null,
  product_name text not null,
  hsn_code text,
  quantity numeric not null default 1,
  unit text default 'pcs',
  unit_price numeric not null default 0,
  discount_amount numeric default 0,
  discount_type text default 'fixed',
  tax_rate numeric default 18,
  tax_amount numeric default 0,
  total numeric not null default 0,
  created_at timestamptz default now()
);

create table payments (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  bill_id uuid references bills(id) on delete cascade not null,
  amount numeric not null default 0,
  method text not null,
  upi_transaction_id text,
  card_last_four text,
  paid_at timestamptz default now(),
  notes text,
  created_at timestamptz default now()
);

create table expenses (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  category text not null,
  description text,
  amount numeric not null default 0,
  expense_date timestamptz default now(),
  created_at timestamptz default now()
);

create table audit_logs (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete set null,
  action text not null,
  table_name text,
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz default now()
);

create table offline_sync_queue (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references users(id) on delete cascade not null,
  operation text not null,
  table_name text not null,
  record_data jsonb not null,
  offline_id text not null,
  created_at timestamptz default now()
);

create index idx_bills_user_id on bills(user_id);
create index idx_bills_bill_number on bills(bill_number);
create index idx_bills_customer_id on bills(customer_id);
create index idx_bills_created_at on bills(created_at);
create index idx_bill_items_bill_id on bill_items(bill_id);
create index idx_payments_bill_id on payments(bill_id);
create index idx_customers_user_id on customers(user_id);
create index idx_products_user_id on products(user_id);
create index idx_expenses_user_id on expenses(user_id);
create index idx_offline_sync_user on offline_sync_queue(user_id);
create index idx_users_username on users(username);

alter table users enable row level security;
alter table business_profiles enable row level security;
alter table customers enable row level security;
alter table products enable row level security;
alter table bills enable row level security;
alter table bill_items enable row level security;
alter table payments enable row level security;
alter table expenses enable row level security;
alter table audit_logs enable row level security;
alter table offline_sync_queue enable row level security;

create policy "Users can view own record" on users for select using (auth.uid() = id);
create policy "Users can update own record" on users for update using (auth.uid() = id);
create policy "Users can insert own record" on users for insert with check (auth.uid() = id);
create policy "Users can manage own business profile" on business_profiles for all using (auth.uid() = user_id);
create policy "Users can manage own customers" on customers for all using (auth.uid() = user_id);
create policy "Users can manage own products" on products for all using (auth.uid() = user_id);
create policy "Users can manage own bills" on bills for all using (auth.uid() = user_id);
create policy "Users can manage own bill items" on bill_items for all using (
  exists (select 1 from bills where bills.id = bill_items.bill_id and bills.user_id = auth.uid())
);
create policy "Users can manage own payments" on payments for all using (
  exists (select 1 from bills where bills.id = payments.bill_id and bills.user_id = auth.uid())
);
create policy "Users can manage own expenses" on expenses for all using (auth.uid() = user_id);
create policy "Users can read own audit logs" on audit_logs for select using (auth.uid() = user_id);
create policy "Users can manage own sync queue" on offline_sync_queue for all using (auth.uid() = user_id);

create or replace function update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language 'plpgsql';

create trigger update_users_updated_at before update on users for each row execute function update_updated_at_column();
create trigger update_business_profiles_updated_at before update on business_profiles for each row execute function update_updated_at_column();
create trigger update_customers_updated_at before update on customers for each row execute function update_updated_at_column();
create trigger update_products_updated_at before update on products for each row execute function update_updated_at_column();
create trigger update_bills_updated_at before update on bills for each row execute function update_updated_at_column();

-- Disable RLS since we use simple ID/password login (not Supabase Auth)
-- auth.uid() returns null without Supabase Auth, so RLS policies would block all queries
-- Access control is handled at the application level via the login system
alter table users disable row level security;
alter table business_profiles disable row level security;
alter table customers disable row level security;
alter table products disable row level security;
alter table bills disable row level security;
alter table bill_items disable row level security;
alter table payments disable row level security;
alter table expenses disable row level security;
alter table audit_logs disable row level security;
alter table offline_sync_queue disable row level security;

-- Drop existing policies that reference auth.uid()
drop policy if exists "Users can view own record" on users;
drop policy if exists "Users can update own record" on users;
drop policy if exists "Users can insert own record" on users;
drop policy if exists "Users can manage own business profile" on business_profiles;
drop policy if exists "Users can manage own customers" on customers;
drop policy if exists "Users can manage own products" on products;
drop policy if exists "Users can manage own bills" on bills;
drop policy if exists "Users can manage own bill items" on bill_items;
drop policy if exists "Users can manage own payments" on payments;
drop policy if exists "Users can manage own expenses" on expenses;
drop policy if exists "Users can read own audit logs" on audit_logs;
drop policy if exists "Users can manage own sync queue" on offline_sync_queue;
