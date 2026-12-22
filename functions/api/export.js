// GET /api/export — accountant CSV export (invoices + expenses, SEK columns).
import { requireUser } from "./_auth.js";

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;

  const invoices = (await env.DB
    .prepare(`SELECT i.*, c.name AS client_name FROM mvp_invoices i
              JOIN mvp_clients c ON c.id = i.client_id
              WHERE i.user_id = ? ORDER BY i.issue_date, i.id`)
    .bind(user.id).all()).results;
  const expenses = (await env.DB
    .prepare("SELECT * FROM mvp_expenses WHERE user_id = ? ORDER BY expense_date, id")
    .bind(user.id).all()).results;

  const lines = [];
  lines.push(["type","date","number_or_description","counterparty_or_category",
    "currency","amount_ex_vat","vat_rate_percent","vat_amount","total",
    "exchange_rate_sek","amount_ex_vat_sek","vat_sek","total_sek",
    "status_or_note"].join(","));
  for (const i of invoices) {
    lines.push(["invoice", i.issue_date, i.number, i.client_name, i.currency,
      i.amount_ex_vat, i.vat_rate, i.vat_amount, i.total, i.exchange_rate,
      i.amount_ex_vat_sek, i.vat_sek, i.total_sek,
      i.status + (i.invoice_note ? " | " + i.invoice_note : "")]
      .map(csvCell).join(","));
  }
  for (const e of expenses) {
    lines.push(["expense", e.expense_date, e.description, e.category, e.currency,
      e.amount_ex_vat, e.vat_rate, e.vat_amount, e.total, e.exchange_rate,
      e.amount_ex_vat_sek, e.vat_sek, e.total_sek, ""]
      .map(csvCell).join(","));
  }

  return new Response("\uFEFFsep=,\n" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="svealedger-export.csv"',
    },
  });
}
