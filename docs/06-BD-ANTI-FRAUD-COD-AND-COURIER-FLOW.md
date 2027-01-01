# 06. BD Anti-Fraud, COD Protection & Courier Dispatch Flow

## 1. End-to-End Risk Scoring Pipeline
Before every COD order enters `processing`, FS Global Mart computes a deterministic `0–100` risk score:

1. **Phone Validation & Normalization:** Strict BD regex `^(\+?88)?01[3-9]\d{8}$` normalized to canonical `01XXXXXXXXX` (and `E.164 +8801XXXXXXXXX`).
2. **Internal Blocklist & Duplicate Cooldown:** Blocks flagged numbers/IPs; rejects identical `(phone, cart_hash)` within 10 minutes to prevent double-clicks and competitor spam.
3. **Multi-Courier Delivery Success Ratio (KV Cached 6h):** Queries Steadfast / Pathao / RedX history adapter.
   - `>= 85%` success ratio → **Low Risk** (`0–25` score) → Standard Full COD approved.
   - `60%–84%` success ratio → **Medium Risk** (`26–59` score) → Call-Center confirmation required.
   - `< 60%` success ratio or `>= 2` RTOs → **High Risk** (`60–89` score) → Auto-triggers **Partial Advance COD** (customer pays delivery fee `৳60 / ৳100 / ৳120` upfront via bKash/Nagad/SSLCommerz) or SMS OTP verification.
   - Blocklisted / `>= 4` fake returns → **Blocked** (`90–100` score) → Prepaid 100% required.
4. **Zone-Based Delivery Charge Rules:**
   - **Inside Dhaka:** `৳60` (24–48h)
   - **Sub-Dhaka (Gazipur, Savar, Narayanganj, Keraniganj):** `৳100` (48h)
   - **Outside Dhaka (Remaining 60+ districts):** `৳120` (2–4 days)
   - Optional weight surcharge above `1kg` or Free Delivery threshold (`>= ৳3,500`) / Combo Tier 3 free delivery.

## 2. Call-Center Confirmation & Recovery Workflow
- Abandoned checkouts enter **`incomplete_checkouts`** the moment a valid 11-digit BD phone is typed.
- Operators open **Incomplete Orders**, click **WhatsApp Follow-up** (pre-filled message with product + price) or **Convert to Order**.
- Confirmed orders log call attempts (`confirmed`, `no_answer`, `hold`, `wrong_number`) with internal notes.

## 3. Clean-Room Courier Strategy Adapters (`packages/integrations`)
All adapters implement a common `CourierProvider` interface (`createParcel`, `createBulkParcels`, `trackParcel`, `verifyWebhookSignature`):
- **Steadfast Courier** — API Key/Secret header auth, instant consignment tracking code.
- **Pathao Courier** — OAuth token cached in KV, City/Zone/Area hierarchical mapping synced nightly.
- **RedX Logistics** — JWT token auth, bulk dispatch batching & webhook status normalization.

## 4. RTO Leakage & COD Reconciliation
Every returned parcel requires a mandatory **Return Reason Tag**:
`Size Mismatch`, `Customer Refused`, `Wrong Number`, `Damaged`, `Late Delivery`, `Fake Order`.
Weekly analytics isolate RTO cost (`rto_shipping_loss_bdt`) by **product SKU**, **FB Ad landing page**, and **district**. The **COD Settlement Ledger** reconciles `Expected COD − Delivery Fee − COD Charge (1%) = Net Bank Payout`.
