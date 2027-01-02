-- Additive migration: variant barcodes & contact inquiry status

ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS barcode TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS product_variants_barcode_uidx
  ON product_variants (barcode)
  WHERE barcode IS NOT NULL AND barcode <> '';

ALTER TABLE contact_inquiries
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
