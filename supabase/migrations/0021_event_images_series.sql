-- 0021: event cover images (cropped in the browser) and linked non-consecutive dates (series_id)
alter table public.events
  add column image_path text check (char_length(image_path) <= 200),
  add column series_id uuid;
create index events_series_idx on public.events(series_id) where series_id is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-images', 'event-images', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy event_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'event-images' and (private.is_admin() or private.is_any_lead()));
create policy event_images_update on storage.objects for update to authenticated
  using (bucket_id = 'event-images' and (private.is_admin() or private.is_any_lead()));
create policy event_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'event-images' and (private.is_admin() or private.is_any_lead()));
