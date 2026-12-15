/**
 * svea-tax-engine.js (v2)
 * Swedish VAT (MOMS), Cross-Border Invoice Tax Engine & Tax Reserve Estimator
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
    "suomi": { code: "FI", label: "Finland", isEu: true },
    "denmark": { code: "DK", label: "Denmark", isEu: true },
    "danmark": { code: "DK", label: "Denmark", isEu: true },
    "estonia": { code: "EE", label: "Estonia", isEu: true },
    "germany": { code: "DE", label: "Germany", isEu: true },
    "deutschland": { code: "DE", label: "Germany", isEu: true },
    "france": { code: "FR", label: "France", isEu: true },
    "netherlands": { code: "NL", label: "Netherlands", isEu: true },
    "the netherlands": { code: "NL", label: "Netherlands", isEu: true },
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
    "canada": { code: "CA", label: "Canada", isEu: false },
    "australia": { code: "AU", label: "Australia", isEu: false },
    "new zealand": { code: "NZ", label: "New Zealand", isEu: false },
    "japan": { code: "JP", label: "Japan", isEu: false },
    "south korea": { code: "KR", label: "South Korea", isEu: false },
    "korea": { code: "KR", label: "South Korea", isEu: false },
    "singapore": { code: "SG", label: "Singapore", isEu: false },
    "hong kong": { code: "HK", label: "Hong Kong", isEu: false },
    "taiwan": { code: "TW", label: "Taiwan", isEu: false },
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
    if (
      lower.includes("non-eu") ||
      lower.includes("outside eu") ||
      lower.includes("other") ||
      lower.includes("world")
    ) {
      return { code: "NON_EU", label: cleaned, isEu: false, isUnknown: false };
    }
    return { code: upper, label: cleaned, isEu: false, isUnknown: false };
  }

  function normalizeCustomerType(client) {
    const explicit = String((client && (client.customerType || client.clientType || client.entityType)) || "")
      .trim()
      .toUpperCase();
    if (explicit === "B2B" || explicit === "BUSINESS" || explicit === "COMPANY") {
      return "B2B";
    }
    if (explicit === "B2C" || explicit === "INDIVIDUAL" || explicit === "PRIVATE" || explicit === "PERSONAL") {
      return "B2C";
    }
    const hasVat = Boolean(String((client && (client.vatNo || client.vatNumber)) || "").trim());
    return hasVat ? "B2B" : "B2C";
  }

  function normalizeSupplyType(rawSupplyType) {
    const val = String(rawSupplyType || "service").trim().toLowerCase();
    if (val === "goods" || val === "good" || val === "product" || val === "physical") {
      return "goods";
    }
    return "service";
  }

  function normalizeVatId(rawVat) {
    return String(rawVat || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  }

  function looksLikeValidVatId(rawVat, regionInfo) {
    const norm = normalizeVatId(rawVat);
    if (!norm || norm.length < 4) return false;
    if (regionInfo && regionInfo.code && regionInfo.code !== "EU" && regionInfo.code !== "NON_EU") {
      const prefix = norm.slice(0, 2);
      if (/^[A-Z]{2}$/.test(prefix) && prefix !== regionInfo.code) {
        return false;
      }
    }
    return /^[A-Z]{2}[A-Z0-9]{2,14}$/.test(norm) || /^[0-9]{8,14}$/.test(norm);
  }

  function resolveDomesticRateByCategory(category, invoiceDateStr, customVatRate) {
    if (typeof customVatRate === "number" && !Number.isNaN(customVatRate)) {
      return Number(customVatRate);
    }
    const cat = String(category || "standard").trim().toLowerCase();
    if (cat === "hospitality" || cat === "restaurant" || cat === "hotel" || cat === "12") {
      return 12;
    }
    if (cat === "food" || cat === "groceries" || cat === "6") {
      const dateVal = String(invoiceDateStr || new Date().toISOString().slice(0, 10));
      if (dateVal >= "2026-04-01") {
        return 6;
      }
      return 12;
    }
    if (cat === "zero" || cat === "exempt" || cat === "0") {
      return 0;
    }
    return 25;
  }

  function round2(val) {
    return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
  }

  /**
   * Evaluate Swedish VAT (MOMS) rate and compliance guidance for an invoice.
   * @param {Object|null} client - { countryRegion, customerType, vatNo, vatVerified }
   * @param {Object} [options] - {
   *   netAmount,
   *   supplyType ("service" | "goods"),
   *   category ("standard" | "hospitality" | "food" | "zero"),
   *   invoiceDate ("YYYY-MM-DD"),
   *   isVatRegistered (boolean, default true),
   *   annualTurnoverSek (number),
   *   euB2cExceedsThreshold (boolean),
   *   ossRegistered (boolean),
   *   customVatRate (number),
   *   manualOverrideRate (number|null),
   *   manualOverrideReason (string)
   * }
   */
  function evaluateInvoiceTax(client, options) {
    const opts = options || {};
    const netAmount = Number(opts.netAmount || 0);
    const supplyType = normalizeSupplyType(opts.supplyType);
    const isVatRegistered = opts.isVatRegistered !== false;
    const annualTurnoverSek = Number(opts.annualTurnoverSek || 0);
    const euB2cExceedsThreshold = Boolean(opts.euB2cExceedsThreshold);
    const ossRegistered = Boolean(opts.ossRegistered);

    const domesticRate = resolveDomesticRateByCategory(
      opts.category,
      opts.invoiceDate,
      opts.customVatRate
    );

    const regionInfo = normalizeRegion(
      client && (client.countryRegion || client.clientCountry || client.country || client.region)
    );
    const customerType = normalizeCustomerType(client);
    const rawVatNo = String((client && (client.vatNo || client.vatNumber || client.vatOrOrgNo)) || "").trim();
    const vatValidFormat = looksLikeValidVatId(rawVatNo, regionInfo);
    const vatVerified =
      client && typeof client.vatVerified === "boolean" ? client.vatVerified : null;

    let rate = domesticRate;
    let ruleCode = "SE_DOMESTIC_STANDARD";
    let isReverseCharge = false;
    let reason = "";
    let invoiceNote = "";
    let warning = "";

    const turnoverThresholdSek = 120000;
    const nearOrOverThreshold = annualTurnoverSek >= turnoverThresholdSek * 0.85;

    if (!isVatRegistered) {
      rate = 0;
      ruleCode = "SE_EXEMPT_THRESHOLD";
      reason = "0% VAT — Non-VAT-registered / small turnover exemption mode (annual turnover <= 120,000 SEK).";
      invoiceNote = "Momsbefriad omsättning (under omsättningsgränsen 120 000 kr).";
      warning = annualTurnoverSek > turnoverThresholdSek
        ? `Recorded annual turnover (${round2(annualTurnoverSek)} SEK) exceeds 120,000 SEK threshold; confirm VAT registration.`
        : "Verify annual turnover threshold (120,000 SEK) and VAT registration status with Skatteverket.";
    } else if (!client || regionInfo.isUnknown) {
      rate = domesticRate;
      ruleCode = "DEFAULT_DOMESTIC";
      reason = `${domesticRate}% default rate applied. Select client country, B2B/B2C status, and VAT ID for exact rule.`;
      warning = "Client country/region not specified; defaulting to domestic rate.";
    } else if (regionInfo.code === "SE") {
      rate = domesticRate;
      ruleCode = "SE_DOMESTIC_STANDARD";
      reason = `Sweden (${regionInfo.label}, ${customerType}, ${supplyType}) -> ${rate}% Swedish MOMS.`;
      invoiceNote = rate > 0 ? `Svensk moms (${rate}%) specificerad på fakturan.` : "0% moms.";
      if (nearOrOverThreshold) {
        warning = `Annual turnover is ${round2(annualTurnoverSek)} SEK (reference threshold: 120,000 SEK).`;
      }
    } else if (regionInfo.isEu) {
      if (customerType === "B2B" && rawVatNo) {
        rate = 0;
        ruleCode = "EU_B2B_REVERSE_CHARGE";
        isReverseCharge = true;
        reason = `${regionInfo.label} B2B (${supplyType}) with VAT ID (${rawVatNo}) -> 0% VAT under EU Reverse Charge.`;
        invoiceNote = supplyType === "goods"
          ? `Skattefri unionsintern leverans / EU Reverse charge (Goods). Buyer VAT: ${rawVatNo}`
          : `Omvänd skattskyldighet / EU Reverse charge (Services). Buyer VAT: ${rawVatNo}`;
        if (!vatValidFormat) {
          warning = "VAT ID format looks non-standard; verify format and active status in EU VIES before issuing.";
        } else if (vatVerified === false) {
          warning = "VAT ID marked unverified; confirm active status in EU VIES before applying 0% Reverse Charge.";
        } else if (vatVerified === null) {
          warning = "Verify active VAT status in EU VIES and retain proof of cross-border dispatch/delivery.";
        }
      } else if (customerType === "B2B" && !rawVatNo) {
        rate = domesticRate;
        ruleCode = "EU_B2B_NO_VAT_ID";
        reason = `${regionInfo.label} B2B (${supplyType}) without VAT ID -> ${rate}% applied (valid VAT ID required for 0% Reverse Charge).`;
        warning = "No VAT ID recorded for EU B2B client; 0% Reverse Charge requires a valid VAT ID.";
      } else {
        // EU B2C
        if (euB2cExceedsThreshold || ossRegistered) {
          rate = domesticRate;
          ruleCode = "EU_B2C_OSS_THRESHOLD";
          reason = `${regionInfo.label} B2C (${supplyType}) with EU threshold/OSS flag active -> verify buyer country VAT rate (baseline ${rate}%).`;
          warning = "EU B2C EUR 10,000 (99,680 SEK) threshold or OSS active; verify destination country rate.";
        } else {
          rate = domesticRate;
          ruleCode = "EU_B2C_DEFAULT";
          reason = `${regionInfo.label} B2C (${supplyType}) -> ${rate}% domestic baseline (within EUR 10,000 / 99,680 SEK reference threshold).`;
          warning = "Confirm EU cross-border B2C EUR 10,000 (99,680 SEK) cumulative threshold and OSS status.";
        }
      }
    } else {
      // Non-EU / Rest of the world
      rate = 0;
      ruleCode = "NON_EU_EXPORT";
      reason = `${regionInfo.label} (${customerType}, ${supplyType}) -> 0% VAT for non-EU / cross-border supply.`;
      invoiceNote = supplyType === "goods"
        ? "Export utanför EU — 0% svensk moms (behåll utförselbevis / export proof)."
        : "Tjänst levererad utanför EU — 0% svensk moms (kontrollera undantag för leveransland).";
      warning = "Verify place-of-supply exceptions (e.g., real estate, local events, or specific exceptions) and retain proof.";
    }

    let isManualOverride = false;
    const overrideVal = Number(opts.manualOverrideRate);
    if (
      opts.manualOverrideRate !== undefined &&
      opts.manualOverrideRate !== null &&
      opts.manualOverrideRate !== "" &&
      !Number.isNaN(overrideVal) &&
      overrideVal >= 0
    ) {
      rate = overrideVal;
      isManualOverride = true;
      ruleCode = "MANUAL_OVERRIDE";
      const customNote = String(opts.manualOverrideReason || "").trim();
      reason = customNote
        ? `Manual override -> ${rate}% VAT (${customNote}).`
        : `Manual override -> ${rate}% VAT (specify override reason for audit trail).`;
      warning = customNote
        ? "Manual tax rate override applied; ensure compliance with Skatteverket rules."
        : "Manual tax rate override applied without a documented reason.";
    }

    const vatAmount = round2(netAmount * (rate / 100));
    const grossTotal = round2(netAmount + vatAmount);

    return {
      rate: Number(rate),
      vatDecimal: round2(rate / 100),
      ruleCode,
      isReverseCharge,
      isManualOverride,
      supplyType,
      customerType,
      countryCode: regionInfo.code,
      countryLabel: regionInfo.label,
      vatNo: rawVatNo,
      vatValidFormat,
      vatVerified,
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

  function resolveDeductibilityRatio(taxDeductibility, customRatioPct) {
    const status = String(taxDeductibility || "Fully Deductible").trim().toLowerCase();
    if (status === "non-deductible") return 0;
    if (status === "partially deductible") {
      const pct = Number(customRatioPct);
      const validPct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 50;
      return validPct / 100;
    }
    return 1;
  }

  function normalizeInputVatRateDecimal(inputVatRate) {
    const num = Number(inputVatRate);
    if (!Number.isFinite(num) || num < 0) return 0.25;
    return num > 1 ? num / 100 : num;
  }

  function summarizeExtractedTaxLines(params) {
    const p = params || {};
    const grossPaid = Math.max(0, Number(p.grossPaid || 0));
    const lines = Array.isArray(p.lines) ? p.lines : [];
    const fallbackDeductibility = p.taxDeductibility || "Fully Deductible";
    const fallbackRatioPct = p.deductRatioPct !== undefined ? p.deductRatioPct : 100;

    let sumExtractedVat = 0;
    let sumReclaimableVat = 0;

    const normalizedLines = lines.map(function (line, idx) {
      const rate = normalizeInputVatRateDecimal(line && line.rate);
      const vatAmount = Math.max(0, Number(line && line.vatAmount) || 0);
      const status = (line && line.taxDeductibility) || fallbackDeductibility;
      const ratioPct = line && line.deductRatioPct !== undefined ? line.deductRatioPct : fallbackRatioPct;
      const ratio = resolveDeductibilityRatio(status, ratioPct);
      const reclaimableVat = round2(vatAmount * ratio);

      sumExtractedVat = round2(sumExtractedVat + vatAmount);
      sumReclaimableVat = round2(sumReclaimableVat + reclaimableVat);

      return {
        index: idx,
        label: (line && line.label) || (Math.round(rate * 100) + "% VAT"),
        rate: rate,
        vatAmount: round2(vatAmount),
        taxDeductibility: status,
        deductRatioPct: Number(ratioPct) || 0,
        reclaimableInputVat: reclaimableVat
      };
    });

    const fallbackRatio = resolveDeductibilityRatio(fallbackDeductibility, fallbackRatioPct);
    const eligibleDeductibleAmount = round2(grossPaid * fallbackRatio);

    return {
      lines: normalizedLines,
      grossPaid: round2(grossPaid),
      extractedVatTotal: sumExtractedVat,
      reclaimableInputVat: sumReclaimableVat,
      eligibleDeductibleAmount: eligibleDeductibleAmount
    };
  }
    /**
   * Calculate tax breakdown for a single expense from gross amount (incl. VAT).多汇率测算
   */
function resolveDeductibilityRatio(taxDeductibility, customRatioPct) {
    const status = String(taxDeductibility || "Fully Deductible").trim().toLowerCase();
    if (status === "non-deductible") {
      return 0;
    }
    if (status === "partially deductible") {
      const pct = Number(customRatioPct);
      const validPct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 50;
      return validPct / 100;
    }
    return 1;
  }

  function normalizeInputVatRateDecimal(inputVatRate) {
    const num = Number(inputVatRate);
    if (!Number.isFinite(num) || num < 0) return 0.25;
    return num > 1 ? num / 100 : num;
  }

  /**
   * Calculate tax breakdown for a single expense from gross amount (incl. VAT).
   */
  function calculateExpenseTax(params) {
    const p = params || {};
    const grossPaid = Math.max(0, Number(p.grossPaid || 0));
    const vatRate = normalizeInputVatRateDecimal(p.inputVatRate);
    const ratio = resolveDeductibilityRatio(p.taxDeductibility, p.deductRatioPct);

    const netExpense = round2(grossPaid / (1 + vatRate));
    const totalVat = round2(grossPaid - netExpense);
    const reclaimableInputVat = round2(totalVat * ratio);
    const eligibleDeductibleAmount = round2(netExpense * ratio);

    return {
      grossPaid: round2(grossPaid),
      inputVatRate: vatRate,
      deductRatio: ratio,
      netExpense,
      totalVat,
      reclaimableInputVat,
      eligibleDeductibleAmount
    };
  }

  /**
   * Summarize multi-rate VAT lines on a receipt (e.g., 12% food + 25% alcohol).
   */
  function calculateMultiRateExpenseSummary(lines, fallbackDeductibility, fallbackRatioPct) {
    const list = Array.isArray(lines) ? lines : [];
    let sumGross = 0;
    let sumNet = 0;
    let sumVat = 0;
    let sumReclaimableVat = 0;
    let sumEligibleDeductible = 0;

    const items = list.map(function (line, idx) {
      const rate = normalizeInputVatRateDecimal(line && line.rate);
      const status = (line && line.taxDeductibility) || fallbackDeductibility || "Fully Deductible";
      const ratioPct = line && line.deductRatioPct !== undefined ? line.deductRatioPct : fallbackRatioPct;
      const ratio = resolveDeductibilityRatio(status, ratioPct);

      let gross = Number(line && line.grossPaid);
      let vat = Number(line && line.vatAmount);
      let net = 0;

      if (Number.isFinite(gross) && gross > 0) {
        net = round2(gross / (1 + rate));
        vat = Number.isFinite(vat) && vat >= 0 ? round2(vat) : round2(gross - net);
      } else if (Number.isFinite(vat) && vat >= 0 && rate > 0) {
        net = round2(vat / rate);
        gross = round2(net + vat);
      } else {
        gross = 0;
        net = 0;
        vat = 0;
      }

      const reclaimableVat = round2(vat * ratio);
      const eligibleDeductible = round2(net * ratio);

      sumGross = round2(sumGross + gross);
      sumNet = round2(sumNet + net);
      sumVat = round2(sumVat + vat);
      sumReclaimableVat = round2(sumReclaimableVat + reclaimableVat);
      sumEligibleDeductible = round2(sumEligibleDeductible + eligibleDeductible);

      return {
        index: idx,
        label: (line && line.label) || (Math.round(rate * 100) + "% VAT"),
        rate: rate,
        grossPaid: round2(gross),
        netExpense: net,
        vatAmount: vat,
        taxDeductibility: status,
        deductRatioPct: Number(ratioPct) || 0,
        reclaimableInputVat: reclaimableVat,
        eligibleDeductibleAmount: eligibleDeductible
      };
    });

    return {
      items: items,
      grossPaid: sumGross,
      netExpense: sumNet,
      totalVat: sumVat,
      reclaimableInputVat: sumReclaimableVat,
      eligibleDeductibleAmount: sumEligibleDeductible
    };
  }

  /**
   * Build individual expense payloads for multi-rate receipt splitting.
   */
  function buildSplitExpensePayloads(params) {
    const p = params || {};
    const basePayload = p.basePayload || {};
    const lines = Array.isArray(p.lines) ? p.lines : [];
    const receiptBase64 = p.receiptBase64 || "";
    const receiptName = p.receiptName || "";

    const validLines = lines.filter(function (line) {
      return Number(line && line.grossPaid) > 0;
    });

    return validLines.map(function (line, idx) {
      const rate = normalizeInputVatRateDecimal(line.rate);
      const status = line.taxDeductibility || basePayload.taxDeductibility || "Fully Deductible";
      const ratioPct = line.deductRatioPct !== undefined
        ? Number(line.deductRatioPct)
        : (basePayload.deductRatio !== undefined ? Number(basePayload.deductRatio) : 100);
      const labelTag = line.label ? (line.label + " " + Math.round(rate * 100) + "%") : (Math.round(rate * 100) + "%");

      return Object.assign({}, basePayload, {
        transactionName: String(basePayload.transactionName || "") + " [" + labelTag + "]",
        grossPaid: round2(line.grossPaid),
        inputVatRate: rate,
        taxDeductibility: status,
        deductRatio: status === "Non-deductible" ? 0 : (status === "Partially Deductible" ? ratioPct : 100),
        receiptBase64: idx === 0 ? receiptBase64 : "",
        receiptName: idx === 0 ? receiptName : ""
      });
    });
  }
const api = {
    evaluateInvoiceTax,
    calculateTaxReserve,
    calculateExpenseTax,
    summarizeExtractedTaxLines,
    calculateSingleExpenseTax: calculateExpenseTax,
    calculateMultiRateExpenseSummary,
    calculateMultiRateSummary: calculateMultiRateExpenseSummary,
    buildSplitExpensePayloads,
    resolveDomesticRateByCategory,
    resolveDeductibilityRatio,
    normalizeInputVatRateDecimal,
    normalizeRegion,
    normalizeCustomerType,
    normalizeSupplyType,
    normalizeVatId,
    looksLikeValidVatId
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.SveaTaxEngine = api;
})(typeof window !== "undefined" ? window : globalThis);

