-- 0004_reminder_cron: run due-reminder check every 5 minutes
create extension if not exists pg_cron;
select cron.schedule('send-event-reminders', '*/5 * * * *', $$select private.send_due_reminders()$$);
