/**
 * svea-tax-engine.js (passthrough mode - no auto-calculation)
 */
(function (global) {
  "use strict";

  function round2(val) {
    return Number(Number(val || 0).toFixed(2));
  }

  function calculateExpenseTax(params) {
    const p = params || {};
    const grossPaid = round2(p.grossPaid);
    const inputVatRate = Number(p.inputVatRate || 0);
    return {
      grossPaid,
      inputVatRate,
      deductRatio: 1,
      netExpense: grossPaid,
      totalVat: 0,
      reclaimableInputVat: 0,
      eligibleDeductibleAmount: grossPaid
    };
  }

  function summarizeExtractedTaxLines(params) {
    const p = params || {};
    const grossPaid = round2(p.grossPaid);
    const lines = Array.isArray(p.lines) ? p.lines : [];
    const extractedVatTotal = round2(
      lines.reduce((sum, line) => sum + (Number(line && line.vatAmount) || 0), 0)
    );
    return {
      lines,
      grossPaid,
      extractedVatTotal,
      reclaimableInputVat: extractedVatTotal,
      eligibleDeductibleAmount: grossPaid
    };
  }

  function calculateMultiRateExpenseSummary(lines) {
    const list = Array.isArray(lines) ? lines : [];
    const grossPaid = round2(list.reduce((sum, l) => sum + (Number(l && l.grossPaid) || 0), 0));
    const totalVat = round2(list.reduce((sum, l) => sum + (Number(l && l.vatAmount) || 0), 0));
    return {
      items: list,
      grossPaid,
      netExpense: grossPaid,
      totalVat,
      reclaimableInputVat: totalVat,
      eligibleDeductibleAmount: grossPaid
    };
  }

  function buildSplitExpensePayloads(params) {
    const p = params || {};
    const basePayload = p.basePayload || {};
    const lines = Array.isArray(p.lines) ? p.lines : [];
    const receiptBase64 = p.receiptBase64 || "";
    const receiptName = p.receiptName || "";
    return lines
      .filter(line => Number(line && line.grossPaid) > 0)
      .map((line, idx) => Object.assign({}, basePayload, {
        grossPaid: round2(line.grossPaid),
        inputVatRate: Number(line.rate || 0),
        receiptBase64: idx === 0 ? receiptBase64 : "",
        receiptName: idx === 0 ? receiptName : ""
      }));
  }

  const api = {
    calculateExpenseTax,
    summarizeExtractedTaxLines,
    calculateSingleExpenseTax: calculateExpenseTax,
    calculateMultiRateExpenseSummary,
    calculateMultiRateSummary: calculateMultiRateExpenseSummary,
    buildSplitExpensePayloads
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.SveaTaxEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
