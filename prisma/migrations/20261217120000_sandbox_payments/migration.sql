BEGIN;
ALTER TABLE payments
  ADD COLUMN sandbox BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN excess BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN next_check_at TIMESTAMP(3);
ALTER TABLE refunds
  ADD COLUMN excess BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN gateway_started_at TIMESTAMP(3);

-- A second distinct capture can share an order reference, never a payment id.
CREATE UNIQUE INDEX payments_regular_gateway_order_key ON payments(gateway, gateway_order_id) WHERE NOT excess;
CREATE INDEX payments_gateway_gateway_order_id_idx ON payments(gateway, gateway_order_id);
DROP INDEX payments_gateway_gateway_order_id_key;
CREATE INDEX payments_next_check_at_idx ON payments(next_check_at);

CREATE TABLE gateway_notifications (
  digest CHAR(64) PRIMARY KEY,
  gateway payment_gateway NOT NULL,
  order_id UUID NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX gateway_notifications_order_id_idx ON gateway_notifications(order_id);
COMMIT;
