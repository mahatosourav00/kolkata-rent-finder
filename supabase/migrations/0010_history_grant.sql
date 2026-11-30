-- Let the collector save the daily rent snapshot for the trend charts. Run after 0009.
--
-- 0003 revoked execute on record_rent_history() from public, anon and authenticated. Newer
-- Supabase projects don't grant functions to service_role directly, so the collector's secret
-- key lost it too and the run logged "permission denied for function record_rent_history".

grant execute on function public.record_rent_history() to service_role;
