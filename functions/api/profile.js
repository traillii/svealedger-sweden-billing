// GET /api/profile  my seller profile (empty defaults if not set)
// PUT /api/profile  save seller profile shown on invoice PDFs
import { requireUser, json } from "./_auth.js";

const FIELDS = ["company_name", "org_number", "vat_id", "address", "email",
  "phone", "bankgiro", "iban", "bic"];

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  const row = await env.DB
    .prepare("SELECT * FROM mvp_seller_profile WHERE user_id = ?")
    .bind(user.id).first();
  return json({ profile: row || { company_name: "", org_number: "", vat_id: "",
    address: "", email: "", phone: "", bankgiro: "", iban: "", bic: "",
    f_skatt: 1, payment_terms_days: 30 } });
}

export async function onRequestPut({ request, env }) {
  const { user, response } = await requireUser(request, env);
  if (response) return response;
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const values = FIELDS.map(f => String(body[f] || "").trim().slice(0, 300));
  const fSkatt = body.f_skatt ? 1 : 0;
  let terms = Number(body.payment_terms_days);
  if (!Number.isFinite(terms) || terms < 0 || terms > 180) terms = 30;

  await env.DB
    .prepare(`INSERT INTO mvp_seller_profile
      (user_id, ${FIELDS.join(", ")}, f_skatt, payment_terms_days, updated_at)
      VALUES (?, ${FIELDS.map(() => "?").join(", ")}, ?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET
        ${FIELDS.map(f => f + " = excluded." + f).join(", ")},
        f_skatt = excluded.f_skatt,
        payment_terms_days = excluded.payment_terms_days,
        updated_at = datetime('now')`)
    .bind(user.id, ...values, fSkatt, Math.round(terms))
    .run();

  const row = await env.DB
    .prepare("SELECT * FROM mvp_seller_profile WHERE user_id = ?")
    .bind(user.id).first();
  return json({ profile: row });
}
