/**
 * Per-service GST at checkout.
 *
 * Every service can carry its own GST rate, so a cart can mix rates. The server
 * taxes such a cart line by line (backend utils/pricing.js, blendTaxPercent):
 * the coupon discount and the platform fee are spread over the lines in
 * proportion to their amounts and each line is taxed at its own rate — which
 * adds up to ONE rate applied to (taxable + platform fee), the amount-weighted
 * average of the line rates.
 *
 * This is the same arithmetic, so the bill shown before payment is the bill the
 * server charges. If you change it, change backend utils/pricing.js (and the
 * mobile app's utils/taxPricing.ts) with it.
 */

export type TaxLine = {
  /** What the line costs before any coupon discount. */
  amount: number;
  /** The service's GST %. Missing → the fallback rate. */
  taxPercent?: number | null;
};

export const blendTaxPercent = (lines: TaxLine[], fallback: number): number => {
  const rows = (Array.isArray(lines) ? lines : []).map((line) => {
    const rate = Number(line?.taxPercent);
    return {
      amount: Math.max(Number(line?.amount) || 0, 0),
      rate:
        line?.taxPercent === null || line?.taxPercent === undefined || !Number.isFinite(rate)
          ? fallback
          : rate,
    };
  });
  if (!rows.length) return fallback;

  // One rate across the cart (the common case): use it as-is.
  const first = rows[0].rate;
  if (rows.every((row) => row.rate === first)) return first;

  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  if (total <= 0) return fallback;
  const weighted = rows.reduce((sum, row) => sum + row.rate * row.amount, 0);
  return Math.round((weighted / total) * 10000) / 10000;
};

/** GET /api/services/tax-rates: each service's effective GST %, plus the default. */
export type ServiceTaxRates = {
  defaultTaxPercent: number | null;
  rates: Record<string, number>;
};

/** Reads that response; null when it isn't one (so the caller keeps the global rate). */
export const parseServiceTaxRates = (data: unknown): ServiceTaxRates | null => {
  const body = data as { rates?: unknown; defaultTaxPercent?: unknown } | null | undefined;
  if (!body || !body.rates || typeof body.rates !== "object") return null;
  const defaultRate = Number(body.defaultTaxPercent);
  return {
    defaultTaxPercent: Number.isFinite(defaultRate) ? defaultRate : null,
    rates: body.rates as Record<string, number>,
  };
};
