-- lets the app upsert a read marker (the policy still pins profile_id to the caller)
grant insert (profile_id) on public.channel_reads to authenticated;
