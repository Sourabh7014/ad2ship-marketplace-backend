-- Named presets and seller-specific overrides within the simulated ledger only.
CREATE SEQUENCE demo_settlement_policy_id_seq OWNED BY demo_settlement_policy.id;
ALTER TABLE demo_settlement_policy
  DROP CONSTRAINT demo_settlement_policy_id_check,
  ALTER COLUMN id SET DEFAULT nextval('demo_settlement_policy_id_seq'),
  ADD COLUMN name VARCHAR(90) NOT NULL DEFAULT 'Local default',
  ADD COLUMN seller_id UUID REFERENCES sellers(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN archived BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT demo_policy_state CHECK (NOT (active AND archived));
ALTER TABLE demo_settlement_policy ALTER COLUMN name DROP DEFAULT;
SELECT setval('demo_settlement_policy_id_seq', COALESCE(MAX(id),0)+1, false) FROM demo_settlement_policy;
CREATE UNIQUE INDEX demo_default_rule ON demo_settlement_policy (active) WHERE active AND seller_id IS NULL;
CREATE UNIQUE INDEX demo_seller_rule ON demo_settlement_policy (seller_id) WHERE active AND seller_id IS NOT NULL;
INSERT INTO demo_settlement_policy (name,commission_percent,fixed_fee,fee_tax_percent,hold_days,active)
VALUES ('Standard',10,0,0,3,true), ('Zero commission',0,0,0,3,false), ('Instant',5,0,0,0,false);
