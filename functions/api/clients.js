// GET  /api/clients          list my clients
// POST /api/clients          create a client
import { requireUser, json } from "./_auth.js";
import { resolveVat } from "./_vat.js";

function cleanClient(body) {
  const name = String(body.name || "").trim();
  if (!name) throw new Error("Client name is required.");
  const country = String(body.country || "SE").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Error("Country must be a 2-letter code, e.g. SE, DE, US.");
  const clientType = String(body.client_type || "B2B").trim().toUpperCase();
  if (!["B2B", "B2C"].includes(clientType)) throw new Error("Client type must be B2B or B2C.");
  const currency = String(body.currency || "SEK").trim().toUpperCase();
  if (!["SEK", "EUR", "USD"].includes(currency)) throw new Error("Currency must be SEK, EUR or USD.");
  return {
    name,
    email: String(body.email || "").trim() || null,
    country,
    client_type: clientType,
    vat_id: String(body.vat_id || "").trim() || null,
    currency,
    notes: String(body.notes || "").trim() || null,
  };
}

function withVatPreview(client) {
  try {
    const vat = resolveVat(client);
    return { ...client, vat_preview: vat };
  } catch {
    return client;
  }
}

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const { results } = await env.DB
    .prepare("SELECT * FROM mvp_clients WHERE user_id = ? ORDER BY name COLLATE NOCASE")
    .bind(user.id)
    .all();
  return json({ clients: results.map(withVatPreview) });
}

export async function onRequestPost({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  let client;
  try {
    client = cleanClient(await request.json());
  } catch (err) {
    return json({ error: err.message }, 400);
  }
  const result = await env.DB
    .prepare(`INSERT INTO mvp_clients (user_id, name, email, country, client_type, vat_id, currency, notes)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(user.id, client.name, client.email, client.country, client.client_type,
          client.vat_id, client.currency, client.notes)
    .run();
  const created = await env.DB
    .prepare("SELECT * FROM mvp_clients WHERE id = ? AND user_id = ?")
    .bind(result.meta.last_row_id, user.id)
    .first();
  return json({ client: withVatPreview(created) }, 201);
}

// PUT    /api/clients?id=123   update a client
// DELETE /api/clients?id=123   delete a client (blocked if invoices exist)
export async function onRequestPut({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!id) return json({ error: "Missing client id." }, 400);
  let client;
  try {
    client = cleanClient(await request.json());
  } catch (err) {
    return json({ error: err.message }, 400);
  }
  const result = await env.DB
    .prepare(`UPDATE mvp_clients SET name=?, email=?, country=?, client_type=?,
              vat_id=?, currency=?, notes=?, updated_at=datetime('now')
              WHERE id=? AND user_id=?`)
    .bind(client.name, client.email, client.country, client.client_type,
          client.vat_id, client.currency, client.notes, id, user.id)
    .run();
  if (!result.meta.changes) return json({ error: "Client not found." }, 404);
  const updated = await env.DB
    .prepare("SELECT * FROM mvp_clients WHERE id = ? AND user_id = ?")
    .bind(id, user.id).first();
  return json({ client: withVatPreview(updated) });
}

export async function onRequestDelete({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!id) return json({ error: "Missing client id." }, 400);
  const invoiceCount = await env.DB
    .prepare("SELECT COUNT(*) AS c FROM mvp_invoices WHERE client_id = ? AND user_id = ?")
    .bind(id, user.id).first();
  if (invoiceCount.c > 0) {
    return json({ error: "This client has invoices and cannot be deleted." }, 409);
  }
  const result = await env.DB
    .prepare("DELETE FROM mvp_clients WHERE id = ? AND user_id = ?")
    .bind(id, user.id).run();
  if (!result.meta.changes) return json({ error: "Client not found." }, 404);
  return json({ ok: true });
}
