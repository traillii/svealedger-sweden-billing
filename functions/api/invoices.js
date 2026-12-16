// GET    /api/invoices            list my invoices (newest first)
// POST   /api/invoices            create an invoice (VAT resolved server-side)
// PUT    /api/invoices?id=123     update status: { status: draft|sent|paid }
// DELETE /api/invoices?id=123     delete a draft invoice
import { requireUser, json } from "./_auth.js";
import { resolveVat, computeInvoiceAmounts } from "./_vat.js";

const STATUSES = ["draft", "sent", "paid"];

function withDerivedStatus(inv) {
  const today = new Date().toISOString().slice(0, 10);
  const overdue = inv.status === "sent" && inv.due_date && inv.due_date < today;
  return { ...inv, display_status: overdue ? "overdue" : inv.status };
}

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const { results } = await env.DB
    .prepare(`SELECT i.*, c.name AS client_name, c.country AS client_country
              FROM mvp_invoices i JOIN mvp_clients c ON c.id = i.client_id
              WHERE i.user_id = ?
              ORDER BY i.issue_date DESC, i.id DESC`)
    .bind(user.id)
    .all();
  return json({ invoices: results.map(withDerivedStatus) });
}

export async function onRequestPost({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const clientId = Number(body.client_id);
  const amountExVat = Number(body.amount_ex_vat);
  if (!clientId) return json({ error: "Choose a client." }, 400);
  if (!Number.isFinite(amountExVat) || amountExVat <= 0) {
    return json({ error: "Amount (excluding VAT) must be greater than zero." }, 400);
  }

  const client = await env.DB
    .prepare("SELECT * FROM mvp_clients WHERE id = ? AND user_id = ?")
    .bind(clientId, user.id)
    .first();
  if (!client) return json({ error: "Client not found." }, 404);

  const currency = String(body.currency || client.currency || "SEK").toUpperCase();
  if (!["SEK", "EUR", "USD"].includes(currency)) {
    return json({ error: "Currency must be SEK, EUR or USD." }, 400);
  }
  let exchangeRate = Number(body.exchange_rate);
  if (currency === "SEK") exchangeRate = 1;
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    return json({ error: "Enter the exchange rate (SEK per 1 " + currency + ")." }, 400);
  }

  let vat;
  try {
    vat = resolveVat(client, body.vat_rate_override);
  } catch (err) {
    return json({ error: err.message }, 400);
  }
  const amounts = computeInvoiceAmounts({
    amountExVat, vatRate: vat.rate, exchangeRate,
  });

  const issueDate = String(body.issue_date || new Date().toISOString().slice(0, 10));
  const dueDate = body.due_date ? String(body.due_date) : null;
  const status = STATUSES.includes(body.status) ? body.status : "draft";
  const year = issueDate.slice(0, 4);

  const countRow = await env.DB
    .prepare("SELECT COUNT(*) AS c FROM mvp_invoices WHERE user_id = ? AND number LIKE ?")
    .bind(user.id, `INV-${year}-%`)
    .first();
  const number = `INV-${year}-${String(countRow.c + 1).padStart(4, "0")}`;

  const result = await env.DB
    .prepare(`INSERT INTO mvp_invoices
      (user_id, client_id, number, description, currency, amount_ex_vat,
       vat_rate, vat_amount, total, exchange_rate, amount_ex_vat_sek,
       vat_sek, total_sek, vat_treatment, invoice_note, status,
       issue_date, due_date, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      user.id, clientId, number,
      String(body.description || "").trim() || null,
      currency, amounts.amount_ex_vat, amounts.vat_rate, amounts.vat_amount,
      amounts.total, amounts.exchange_rate, amounts.amount_ex_vat_sek,
      amounts.vat_sek, amounts.total_sek, vat.treatment, vat.note, status,
      issueDate, dueDate,
      status === "paid" ? new Date().toISOString() : null
    )
    .run();

  const created = await env.DB
    .prepare(`SELECT i.*, c.name AS client_name FROM mvp_invoices i
              JOIN mvp_clients c ON c.id = i.client_id
              WHERE i.id = ? AND i.user_id = ?`)
    .bind(result.meta.last_row_id, user.id)
    .first();
  return json({ invoice: withDerivedStatus(created), warning: vat.warning }, 201);
}

export async function onRequestPut({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!id) return json({ error: "Missing invoice id." }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (!STATUSES.includes(body.status)) {
    return json({ error: "Status must be draft, sent or paid." }, 400);
  }
  const paidAt = body.status === "paid" ? new Date().toISOString() : null;
  const result = await env.DB
    .prepare(`UPDATE mvp_invoices SET status = ?, paid_at = ?,
              updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .bind(body.status, paidAt, id, user.id)
    .run();
  if (!result.meta.changes) return json({ error: "Invoice not found." }, 404);
  const updated = await env.DB
    .prepare(`SELECT i.*, c.name AS client_name FROM mvp_invoices i
              JOIN mvp_clients c ON c.id = i.client_id
              WHERE i.id = ? AND i.user_id = ?`)
    .bind(id, user.id)
    .first();
  return json({ invoice: withDerivedStatus(updated) });
}

export async function onRequestDelete({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!id) return json({ error: "Missing invoice id." }, 400);
  const result = await env.DB
    .prepare("DELETE FROM mvp_invoices WHERE id = ? AND user_id = ? AND status = 'draft'")
    .bind(id, user.id)
    .run();
  if (!result.meta.changes) {
    return json({ error: "Only draft invoices can be deleted." }, 409);
  }
  return json({ ok: true });
}

