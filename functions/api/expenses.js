// GET    /api/expenses         list my expenses (newest first)
// POST   /api/expenses         create an expense
// DELETE /api/expenses?id=123  delete an expense
import { requireUser, json } from "./_auth.js";
import { computeInvoiceAmounts } from "./_vat.js";

const CATEGORIES = ["Software", "Hardware", "Office", "Travel", "Marketing",
  "Professional services", "Bank fees", "Other"];

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const { results } = await env.DB
    .prepare("SELECT * FROM mvp_expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC")
    .bind(user.id).all();
  return json({ expenses: results });
}

export async function onRequestPost({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const description = String(body.description || "").trim();
  if (!description) return json({ error: "Description is required." }, 400);
  const category = CATEGORIES.includes(body.category) ? body.category : "Other";
  const currency = String(body.currency || "SEK").toUpperCase();
  if (!["SEK", "EUR", "USD"].includes(currency)) {
    return json({ error: "Currency must be SEK, EUR or USD." }, 400);
  }
  const amountExVat = Number(body.amount_ex_vat);
  if (!Number.isFinite(amountExVat) || amountExVat <= 0) {
    return json({ error: "Amount (excluding VAT) must be greater than zero." }, 400);
  }
  let vatRate = Number(body.vat_rate);
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) vatRate = 25;
  let exchangeRate = Number(body.exchange_rate);
  if (currency === "SEK") exchangeRate = 1;
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    return json({ error: "Enter the exchange rate (SEK per 1 " + currency + ")." }, 400);
  }
  const expenseDate = String(body.expense_date || new Date().toISOString().slice(0, 10));
  const amounts = computeInvoiceAmounts({ amountExVat, vatRate, exchangeRate });

  const result = await env.DB
    .prepare(`INSERT INTO mvp_expenses
      (user_id, description, category, currency, amount_ex_vat, vat_rate,
       vat_amount, total, exchange_rate, amount_ex_vat_sek, vat_sek,
       total_sek, expense_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(user.id, description, category, currency, amounts.amount_ex_vat,
      amounts.vat_rate, amounts.vat_amount, amounts.total,
      amounts.exchange_rate, amounts.amount_ex_vat_sek, amounts.vat_sek,
      amounts.total_sek, expenseDate)
    .run();
  const created = await env.DB
    .prepare("SELECT * FROM mvp_expenses WHERE id = ? AND user_id = ?")
    .bind(result.meta.last_row_id, user.id).first();
  return json({ expense: created }, 201);
}

export async function onRequestDelete({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!id) return json({ error: "Missing expense id." }, 400);
  const result = await env.DB
    .prepare("DELETE FROM mvp_expenses WHERE id = ? AND user_id = ?")
    .bind(id, user.id).run();
  if (!result.meta.changes) return json({ error: "Expense not found." }, 404);
  return json({ ok: true });
}
