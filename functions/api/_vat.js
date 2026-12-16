// VAT treatment for services sold by a Swedish one-person company.
// Simplified main rules; the user can always override the rate.
// This is bookkeeping assistance, not tax advice.

export const EU_COUNTRIES = new Set([
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","EL","HU","IE",
  "IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE",
]);

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

// client: { country, client_type, vat_id }
// Returns { rate, treatment, note, warning }
export function resolveVat(client, overrideRate) {
  const country = String(client.country || "SE").toUpperCase();
  const type = String(client.client_type || "B2B").toUpperCase();
  const vatId = String(client.vat_id || "").trim();

  if (overrideRate !== undefined && overrideRate !== null && overrideRate !== "") {
    const rate = Number(overrideRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error("VAT rate must be between 0 and 100.");
    }
    return { rate, treatment: "CUSTOM", note: rate > 0 ? `VAT ${rate}%` : "0% VAT", warning: null };
  }

  if (country === "SE") {
    return {
      rate: 25, treatment: "SE_VAT",
      note: "Svensk moms (25%) specificerad på fakturan.", warning: null,
    };
  }
  if (EU_COUNTRIES.has(country)) {
    if (type === "B2B" && vatId) {
      return {
        rate: 0, treatment: "EU_REVERSE_CHARGE",
        note: `Omvänd skattskyldighet / EU Reverse charge. Buyer VAT: ${vatId}`,
        warning: "Verify the VAT ID in EU VIES and keep the proof with the invoice.",
      };
    }
    if (type === "B2B" && !vatId) {
      return {
        rate: 25, treatment: "EU_B2C_SE_VAT",
        note: "Svensk moms (25%) specificerad på fakturan.",
        warning: "EU B2B client without a VAT ID: 0% reverse charge requires a valid VAT ID, so Swedish VAT was applied.",
      };
    }
    return {
      rate: 25, treatment: "EU_B2C_SE_VAT",
      note: "Svensk moms (25%) specificerad på fakturan.",
      warning: "EU consumer sales may fall under OSS above the EUR 10,000 threshold; check your situation.",
    };
  }
  // Outside the EU
  if (type === "B2B") {
    return {
      rate: 0, treatment: "NON_EU_ZERO",
      note: "Service supplied outside Sweden / outside the EU. 0% Swedish VAT.",
      warning: "Keep evidence that the client is a business established outside the EU.",
    };
  }
  return {
    rate: 25, treatment: "SE_VAT",
    note: "Svensk moms (25%) specificerad på fakturan.", warning: null,
  };
}

export function computeInvoiceAmounts({ amountExVat, vatRate, exchangeRate }) {
  const amount = round2(amountExVat);
  const vatAmount = round2(amount * vatRate / 100);
  const total = round2(amount + vatAmount);
  const fx = Number(exchangeRate) || 1;
  return {
    amount_ex_vat: amount,
    vat_rate: vatRate,
    vat_amount: vatAmount,
    total,
    exchange_rate: fx,
    amount_ex_vat_sek: round2(amount * fx),
    vat_sek: round2(vatAmount * fx),
    total_sek: round2(total * fx),
  };
}
