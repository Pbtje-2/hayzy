-- Roept elk heel uur de push-functie aan. Vul je project-ref en de CRON_SECRET in
-- via Vault (zie README) voordat je dit uitvoert.
select cron.schedule('hayzy-push', '0 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'hayzy_push_url'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'hayzy_cron_secret')),
    body := '{}'::jsonb
  );
$$);
