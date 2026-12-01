-- Go Routes database schema. Run once in the Supabase SQL editor.
begin;

-- Owners ---------------------------------------------------------------------
-- Add the owner after their first sign-in:
--   insert into public.package_owners (user_id)
--   select id from auth.users where email = 'owner@example.com';
create table public.package_owners (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.package_owners enable row level security;
revoke all on public.package_owners from anon, authenticated;
grant select on public.package_owners to authenticated;

create policy "Owners can check their own access"
on public.package_owners for select to authenticated
using (user_id = (select auth.uid()));

create function public.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.package_owners where user_id = (select auth.uid()))
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- Packages -------------------------------------------------------------------
-- Drafts only need a name. A package must be complete before it can be published.
-- Each itinerary line is one day, so a 5-line itinerary is a 4 nights / 5 days trip.
create table public.travel_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  destination text not null default '' check (length(destination) <= 80),
  region text not null default 'International' check (region in ('International', 'India')),
  style text check (style in ('Honeymoon', 'Family', 'Adventure', 'Pilgrimage')),
  price_from integer check (price_from between 1 and 100000000),
  description text not null default '' check (length(description) <= 3000),
  itinerary text[] not null default '{}' check (cardinality(itinerary) <= 60),
  photos text[] not null default '{}' check (cardinality(photos) <= 12),
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ready_to_publish check (
    not published or (
      length(trim(destination)) > 0
      and style is not null
      and length(trim(description)) > 0
      and cardinality(itinerary) > 0
    )
  )
);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

create trigger travel_packages_updated_at
before update on public.travel_packages
for each row execute function public.touch_updated_at();

alter table public.travel_packages enable row level security;
revoke all on public.travel_packages from anon, authenticated;
grant select on public.travel_packages to anon, authenticated;
grant insert, update, delete on public.travel_packages to authenticated;

create policy "Visitors can browse published packages"
on public.travel_packages for select to anon, authenticated
using (published);

create policy "Owners can manage packages and drafts"
on public.travel_packages for all to authenticated
using ((select public.is_owner()))
with check ((select public.is_owner()));

-- Favourites -----------------------------------------------------------------
create table public.favourites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  package_id uuid not null references public.travel_packages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, package_id)
);

alter table public.favourites enable row level security;
revoke all on public.favourites from anon, authenticated;
grant select, insert, delete on public.favourites to authenticated;

create policy "Customers manage their own favourites"
on public.favourites for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Enquiries ------------------------------------------------------------------
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email text not null default (auth.jwt() ->> 'email'),
  package_id uuid references public.travel_packages(id) on delete set null,
  destination text not null check (length(trim(destination)) between 1 and 80),
  name text not null check (length(trim(name)) between 1 and 120),
  phone text check (length(phone) <= 30),
  travel_date date,
  travellers integer not null check (travellers between 1 and 99),
  notes text check (length(notes) <= 2000),
  status text not null default 'new' check (status in ('new', 'replied')),
  created_at timestamptz not null default now()
);

alter table public.enquiries enable row level security;
revoke all on public.enquiries from anon, authenticated;
grant select, insert on public.enquiries to authenticated;
grant update (status) on public.enquiries to authenticated;

create policy "Customers send enquiries as themselves"
on public.enquiries for insert to authenticated
with check (
  user_id = (select auth.uid())
  and email = (select auth.jwt() ->> 'email')
  and status = 'new'
);

create policy "Customers see their enquiries and owners see all"
on public.enquiries for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_owner()));

create policy "Owners update enquiry status"
on public.enquiries for update to authenticated
using ((select public.is_owner()))
with check ((select public.is_owner()));

-- Photos ---------------------------------------------------------------------
-- Private bucket: visitors can only read photos attached to a published package.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('package-photos', 'package-photos', false, 6291456,
        array['image/jpeg', 'image/png', 'image/webp']);

create policy "Visitors can read photos attached to published packages"
on storage.objects for select to anon, authenticated
using (
  bucket_id = 'package-photos'
  and exists (
    select 1 from public.travel_packages
    where published and storage.objects.name = any (photos)
  )
);

create policy "Owners can manage package photos"
on storage.objects for all to authenticated
using (bucket_id = 'package-photos' and (select public.is_owner()))
with check (bucket_id = 'package-photos' and (select public.is_owner()));

commit;
