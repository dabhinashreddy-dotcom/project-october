-- ============================================================================
-- Keep a linked order's total in step with its bill after an audited edit.
--
-- edit_bill_atomic() already preserves the bill number, token, order link,
-- items, payments and stock handling. The bill total changes, so the order row
-- created with it must follow; otherwise the Orders page keeps showing the
-- pre-edit amount. The trigger is intentionally narrow: it only reacts to a
-- real total change on a bill that is linked to an order.
-- ============================================================================

create or replace function public.narius_sync_order_bill_total()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.order_id is not null and new.total_amount is distinct from old.total_amount then
    update public.orders
       set total_amount = new.total_amount,
           updated_at = now()
     where id = new.order_id
       and user_id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists narius_sync_order_bill_total on public.bills;

create trigger narius_sync_order_bill_total
after update of total_amount on public.bills
for each row
execute function public.narius_sync_order_bill_total();
