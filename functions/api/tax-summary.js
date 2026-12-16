// GET /api/tax-summary?reserve_rate=30
// Tax-reserve estimate from MVP invoices (SEK):
//  - VAT collected on sent + paid invoices (money that belongs to Skatteverket)
//  - preliminary-tax reserve = reserve_rate% of income excl. VAT on paid invoices
//  - safe_to_spend = paid total - VAT collected - preliminary reserve
// This is an estimate for planning, not tax advice. Expenses, egenavgifter
// details and F-skatt debitering are not modelled in the MVP.
import { requireUser, json } from "./_auth.js";
import { round2 } from "./_vat.js";

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;

  const url = new URL(request.url);
  let reserveRate = Number(url.searchParams.get("reserve_rate"));
  if (!Number.isFinite(reserveRate) || reserveRate < 0 || reserveRate > 80) {
    reserveRate = 30;
  }

  const row = await env.DB
    .prepare(`SELECT
        COALESCE(SUM(CASE WHEN status IN ('sent','paid') THEN amount_ex_vat_sek END), 0) AS invoiced_ex_vat_sek,
        COALESCE(SUM(CASE WHEN status IN ('sent','paid') THEN vat_sek END), 0) AS vat_collected_sek,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_ex_vat_sek END), 0) AS paid_ex_vat_sek,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN total_sek END), 0) AS paid_total_sek,
        COALESCE(SUM(CASE WHEN status = 'sent' THEN total_sek END), 0) AS outstanding_sek,
        SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_count,
        SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft_count
      FROM mvp_invoices WHERE user_id = ?`)
    .bind(user.id)
    .first();

  const preliminaryReserve = round2(row.paid_ex_vat_sek * reserveRate / 100);
  const totalReserve = round2(row.vat_collected_sek + preliminaryReserve);

  return json({
    summary: {
      invoiced_ex_vat_sek: round2(row.invoiced_ex_vat_sek),
      vat_collected_sek: round2(row.vat_collected_sek),
      paid_ex_vat_sek: round2(row.paid_ex_vat_sek),
      paid_total_sek: round2(row.paid_total_sek),
      outstanding_sek: round2(row.outstanding_sek),
      reserve_rate_percent: reserveRate,
      preliminary_tax_reserve_sek: preliminaryReserve,
      total_reserve_sek: totalReserve,
      safe_to_spend_sek: round2(row.paid_total_sek - totalReserve),
      counts: {
        paid: row.paid_count || 0,
        sent: row.sent_count || 0,
        draft: row.draft_count || 0,
      },
    },
  });
}
