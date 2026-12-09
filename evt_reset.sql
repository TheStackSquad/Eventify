-- audit/sql/evt_reset.sql
-- Deletes ONLY what the EVT suite owns: events titled AUDIT-EVT% and everything that hangs off them
-- (orders that contain such an event, with their tickets, payments and ticket emails; ticket tiers cascade).
-- It never touches subscriptions, the shared webhook_inbox, or another suite's rows.
BEGIN;

CREATE TEMP TABLE _evt_orders ON COMMIT DROP AS
SELECT DISTINCT o.id, o.reference
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN events e ON e.id = oi.event_id
WHERE e.event_title LIKE 'AUDIT-EVT%';

DELETE FROM email_outbox WHERE dedupe_key IN (SELECT 'ticket:' || reference FROM _evt_orders);
DELETE FROM tickets      WHERE order_id   IN (SELECT id FROM _evt_orders);
DELETE FROM payments     WHERE order_id   IN (SELECT id FROM _evt_orders);
DELETE FROM orders       WHERE id         IN (SELECT id FROM _evt_orders);   -- order_items cascade
DELETE FROM events       WHERE event_title LIKE 'AUDIT-EVT%';                -- ticket_tiers cascade

COMMIT;
