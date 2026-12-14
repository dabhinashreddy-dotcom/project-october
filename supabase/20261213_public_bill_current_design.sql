-- ---------------------------------------------------------------------------
-- Public bill uses the current saved receipt design
--
-- Before this migration the public bill page read only the design frozen in
-- bills.business_snapshot, so an edit saved in the Receipt Designer never
-- reached existing bill links. The receipt renderer on the bill page, the
-- thermal reprint and the designer canvas must agree, so resolve the current
-- profile design here. Bill content, totals, payments and customer data are
-- still read from the immutable bill rows.
-- ---------------------------------------------------------------------------

create or replace function public.get_public_bill(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'bill_no', b.bill_no,
    'token_no', b.token_no,
    'business_date', b.business_date,
    'bill_date', b.bill_date,
    'created_at', b.created_at,
    'customer_name', b.customer_name,
    'order_type', b.order_type,
    'table_no', b.table_no,
    'subtotal', b.subtotal,
    'discount_amount', b.discount_amount,
    'discount_type', b.discount_type,
    'tax_amount', b.tax_amount,
    'total_amount', b.total_amount,
    'payment_status', b.payment_status,
    'payment_method', b.payment_method,
    'voided_at', b.voided_at,
    'version', b.version,
    'cafe_menu_url', coalesce(nullif(p.cafe_menu_url, ''), 'https://greatbelgiumwaffle.netlify.app/'),
    'business', coalesce(b.business_snapshot, '{}'::jsonb) || jsonb_build_object(
      'receipt_design', p.receipt_design,
      'receipt_width', coalesce(p.receipt_width, b.business_snapshot->>'receipt_width', '80')
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_name', i.product_name, 'variant_name', i.variant_name,
        'quantity', i.quantity, 'unit', i.unit, 'unit_price', i.unit_price,
        'tax_rate', i.tax_rate, 'tax_amount', i.tax_amount,
        'addons_total', i.addons_total, 'total', i.total,
        'addons', coalesce((
          select jsonb_agg(jsonb_build_object('name', a.addon_name, 'option', a.option_name, 'price', a.price, 'quantity', a.quantity) order by a.created_at)
          from public.bill_item_addons a where a.bill_item_id = i.id
        ), '[]'::jsonb)
      ) order by i.created_at)
      from public.bill_items i where i.bill_id = b.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('method', p2.method, 'amount', p2.amount) order by p2.created_at)
      from public.payments p2 where p2.bill_id = b.id
    ), '[]'::jsonb)
  )
  from public.bills b
  left join public.business_profiles p on p.user_id = b.user_id
  where b.public_token = p_token and p_token is not null and length(p_token) >= 20;
$$;

revoke all on function public.get_public_bill(text) from public;
grant execute on function public.get_public_bill(text) to anon, authenticated;
