/**
 * svea-tax-engine.js
 * Swedish VAT (MOMS) & Invoice Tax Determination Engine
 * Designed for direct script inclusion in invoices.html or parent dashboard console.
 */
(function (global) {
  "use strict";

  const EU_COUNTRIES = new Set([
    "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
    "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL",
    "PL", "PT", "RO", "SK", "SI", "ES", "SE"
  ]);

  const REGION_NAME_MAP = {
    "sweden": { code: "SE", label: "Sweden", isEu: true },
    "sverige": { code: "SE", label: "Sweden", isEu: true },
    "finland": { code: "FI", label: "Finland", isEu: true },
    "finlandia": { code: "FI", label: "Finland", isEu: true },
    "denmark": { code: "DK", label: "Denmark", isEu: true },
    "danmark": { code: "DK", label: "Denmark", isEu: true },
    "estonia": { code: "EE", label: "Estonia", isEu: true },
    "germany": { code: "DE", label: "Germany", isEu: true },
    "france": { code: "FR", label: "France", isEu: true },
    "netherlands": { code: "NL", label: "Netherlands", isEu: true },
    "poland": { code: "PL", label: "Poland", isEu: true },
    "spain": { code: "ES", label: "Spain", isEu: true },
    "italy": { code: "IT", label: "Italy", isEu: true },
    "ireland": { code: "IE", label: "Ireland", isEu: true },
    "belgium": { code: "BE", label: "Belgium", isEu: true },
    "austria": { code: "AT", label: "Austria", isEu: true },
    "portugal": { code: "PT", label: "Portugal", isEu: true },
    "norway": { code: "NO", label: "Norway", isEu: false },
    "norge": { code: "NO", label: "Norway", isEu: false },
    "united kingdom": { code: "GB", label: "United Kingdom", isEu: false },
    "uk": { code: "GB", label: "United Kingdom", isEu: false },
    "united states": { code: "US", label: "United States", isEu: false },
    "usa": { code: "US", label: "United States", isEu: false },
    "switzerland": { code: "CH", label: "Switzerland", isEu: false },
    "hong kong": { code: "HK", label: "Hong Kong", isEu: false },
    "china": { code: "CN", label: "China", isEu: false }
  };

  function normalizeRegion(rawRegion) {
    const cleaned = String(rawRegion || "").trim();
    if (!cleaned) {
      return { code: "", label: "Unspecified", isEu: false, isUnknown: true };
    }
    const lower = cleaned.toLowerCase();
    if (REGION_NAME_MAP[lower]) {
      return Object.assign({ isUnknown: false }, REGION_NAME_MAP[lower]);
    }
    const upper = cleaned.toUpperCase();
    if (EU_COUNTRIES.has(upper)) {
      return { code: upper, label: cleaned, isEu: true, isUnknown: false };
    }
    if (lower === "eu" || lower.startsWith("eu(") || lower.includes("european union")) {
      return { code: "EU", label: cleaned, isEu: true, isUnknown: false };
    }
    if (lower.includes("non-eu") || lower.includes("outside eu") || lower.includes("other")) {
      return { code: "NON_EU", label: cleaned, isEu: false, isUnknown: false };
    }
    return { code: upper, label: cleaned, isEu: false, isUnknown: false };
  }

  function normalizeCustomerType(client) {
    const explicit = String((client && (client.customerType || client.entityType)) || "")
      .trim()
      .toUpperCase();
    if (explicit === "B2B" || explicit === "BUSINESS" || explicit === "COMPANY") {
      return "B2B";
    }
    if (explicit === "B2C" || explicit === "INDIVIDUAL" || explicit === "PRIVATE") {
      return "B2C";
    }
    const hasVat = Boolean(String((client && (client.vatNo || client.vatNumber)) || "").trim());
    return hasVat ? "B2B" : "B2C";
  }

  function normalizeVatId(rawVat) {
    return String(rawVat || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  }

  function looksLikeValidVatId(rawVat, regionInfo) {
    const norm = normalizeVatId(rawVat);
    if (!norm || norm.length < 4) return false;
    if (regionInfo && regionInfo.code && regionInfo.code !== "EU") {
      const prefix = norm.slice(0, 2);
      if (/^[A-Z]{2}$/.test(prefix) && prefix !== regionInfo.code) {
        return false;
      }
    }
    return /^[A-Z]{2}[A-Z0-9]{2,14}$/.test(norm) || /^[0-9]{8,14}$/.test(norm);
  }

  function round2(val) {
    return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
  }

  /**
   * Evaluate Swedish VAT (MOMS) rate and compliance guidance for an invoice.
   * @param {Object|null} client - { countryRegion, customerType, vatNo }
   * @param {Object} [options] - { netAmount, isVatRegistered, customVatRate, currency, fxRate }
   */
  function evaluateInvoiceTax(client, options) {
    const opts = options || {};
    const netAmount = Number(opts.netAmount || 0);
    const isVatRegistered = opts.isVatRegistered !== false;
    const hasCustomRate = typeof opts.customVatRate === "number" && !Number.isNaN(opts.customVatRate);
    const defaultDomesticRate = hasCustomRate ? opts.customVatRate : 25;

    const regionInfo = normalizeRegion(client && (client.countryRegion || client.country || client.region));
    const customerType = normalizeCustomerType(client);
    const rawVatNo = String((client && (client.vatNo || client.vatNumber)) || "").trim();
    const vatValidFormat = looksLikeValidVatId(rawVatNo, regionInfo);

    let rate = defaultDomesticRate;
    let ruleCode = "SE_DOMESTIC_STANDARD";
    let isReverseCharge = false;
    let reason = "";
    let invoiceNote = "";
    let warning = "";

    if (!isVatRegistered) {
      rate = 0;
      ruleCode = "SE_EXEMPT_THRESHOLD";
      reason = "0% VAT — Non-VAT-registered / small turnover exemption mode (annual turnover <= 120,000 SEK).";
      invoiceNote = "Momsbefriad omsättning (under omsättningsgränsen 120 000 kr).";
      warning = "Verify annual turnover threshold (120,000 SEK) and VAT registration status with Skatteverket.";
    } else if (!client || regionInfo.isUnknown) {
      rate = defaultDomesticRate;
      ruleCode = "DEFAULT_DOMESTIC";
      reason = `${defaultDomesticRate}% default rate applied. Select client country, B2B/B2C status, and VAT ID for exact rule.`;
      warning = "Client country/region not specified; defaulting to standard domestic rate.";
    } else if (regionInfo.code === "SE") {
      rate = defaultDomesticRate;
      ruleCode = "SE_DOMESTIC_STANDARD";
      reason = `Sweden (${regionInfo.label}, ${customerType}) -> ${rate}% Swedish MOMS.`;
      invoiceNote = `Svensk moms (${rate}%) specificerad på fakturan.`;
    } else if (regionInfo.isEu) {
      if (customerType === "B2B" && rawVatNo) {
        rate = 0;
        ruleCode = "EU_B2B_REVERSE_CHARGE";
        isReverseCharge = true;
        reason = `${regionInfo.label} B2B with VAT ID (${rawVatNo}) -> 0% VAT under EU Reverse Charge.`;
        invoiceNote = `Omvänd skattskyldighet / Reverse charge. Customer VAT ID: ${rawVatNo}`;
        if (!vatValidFormat) {
          warning = "Check VAT ID format and verify active status in EU VIES before issuing.";
        }
      } else if (customerType === "B2B" && !rawVatNo) {
        rate = defaultDomesticRate;
        ruleCode = "EU_B2B_NO_VAT_ID";
        reason = `${regionInfo.label} B2B without VAT ID -> ${rate}% applied (valid VAT ID required for 0% Reverse Charge).`;
        warning = "No VAT ID recorded for EU B2B client; 0% Reverse Charge requires a valid VAT ID.";
      } else {
        rate = defaultDomesticRate;
        ruleCode = "EU_B2C_DEFAULT";
        reason = `${regionInfo.label} B2C -> ${rate}% default (check EUR 10,000 EU cross-border B2C / OSS rules).`;
        warning = "For B2C sales in EU, verify whether EUR 10,000 threshold or OSS applies.";
      }
    } else {
      rate = 0;
      ruleCode = "NON_EU_EXPORT";
      reason = `${regionInfo.label} (${customerType}) -> 0% VAT for cross-border / non-EU supply.`;
      invoiceNote = "Utanför EU / Cross-border supply — 0% Swedish VAT.";
      warning = "Verify place-of-supply exceptions (e.g., real estate or specific local services) and retain export/service proof.";
    }

    const vatAmount = round2(netAmount * (rate / 100));
    const grossTotal = round2(netAmount + vatAmount);

    return {
      rate: Number(rate),
      vatDecimal: round2(rate / 100),
      ruleCode,
      isReverseCharge,
      customerType,
      countryCode: regionInfo.code,
      countryLabel: regionInfo.label,
      vatNo: rawVatNo,
      vatValidFormat,
      netAmount: round2(netAmount),
      vatAmount,
      grossTotal,
      reason,
      invoiceNote,
      warning
    };
  }

  /**
   * Estimate Swedish sole trader (Enskild firma) statutory tax reserve on net profit.
   * Effective Egenavgifter ~21.73% (28.97% after 25% standard deduction) and ~32% municipal/state benchmark.
   */
  function calculateTaxReserve(params) {
    const p = params || {};
    const paidRevenue = Number(p.paidRevenue || 0);
    const allowedExpenses = Number(p.allowedExpenses || 0);
    const outputVat = Number(p.outputVat || 0);
    const inputVat = Number(p.inputVat || 0);

    const netProfit = Math.max(0, round2(paidRevenue - allowedExpenses));
    const netVatOwed = round2(outputVat - inputVat);
    const socialSecurity = round2(netProfit * 0.2173);
    const taxableIncome = Math.max(0, round2(netProfit - socialSecurity));
    const municipalStateTax = round2(taxableIncome * 0.32);
    const totalTaxReserve = round2(Math.max(0, netVatOwed) + socialSecurity + municipalStateTax);

    return {
      paidRevenue: round2(paidRevenue),
      allowedExpenses: round2(allowedExpenses),
      netProfit,
      outputVat: round2(outputVat),
      inputVat: round2(inputVat),
      netVatOwed,
      socialSecurity,
      municipalStateTax,
      totalTaxReserve
    };
  }

  const api = {
    evaluateInvoiceTax,
    calculateTaxReserve,
    normalizeRegion,
    normalizeCustomerType,
    normalizeVatId,
    looksLikeValidVatId
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.SveaTaxEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
