const ALLOWED_SERVICES = new Set([
  "Term Life Insurance", "Indexed Universal Life (IUL)", "ACA Health Insurance",
  "Retirement Planning", "Annuities", "Public Notary Services",
  "Insurance Agent Opportunity", "Notary Business Opportunity", "Wills & Trusts Information", "Other",
  "Home Improvement: Kitchen Remodeling", "Home Improvement: Bathroom Remodeling",
  "Home Improvement: Decks & Porches", "Home Improvement: Flooring",
  "Home Improvement: Exterior Renovation", "Home Improvement: Whole-Home Remodeling",
  "Home Improvement: Other Project"
]);
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const origin = request.headers.get("Origin") || "";
  let host = "";
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return json({ error: "Invalid request origin." }, 403); }
  const allowedOrigin = host === "titansv.com" || host === "www.titansv.com" || host === "titansv-site.pages.dev" || host.endsWith(".titansv-site.pages.dev");
  if (!allowedOrigin) return json({ error: "This form can only be submitted from the TitanSV website." }, 403);
  if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) return json({ error: "Invalid request format." }, 415);
  if (!env.HUBSPOT_ACCESS_TOKEN) return json({ error: "The inquiry form is not connected yet. Please call TitanSV using the numbers on this page." }, 503);
  let data;
  try { data = await request.json(); } catch { return json({ error: "Please check the form and try again." }, 400); }
  // Honeypot: silently accept automated submissions without forwarding them.
  if (typeof data.website === "string" && data.website.trim()) return json({ ok: true });
  const clean = (value, max) => typeof value === "string" ? value.replace(/[\r\n\t]+/g, " ").trim().slice(0, max) : "";
  const firstName = clean(data.firstName, 80);
  const lastName = clean(data.lastName, 80);
  const email = clean(data.email, 254).toLowerCase();
  const phone = clean(data.phone, 30);
  const state = clean(data.state, 30);
  const service = clean(data.service, 80);
  const preferredContact = clean(data.preferredContact, 20);
  const message = clean(data.message, 1000);
  const city = clean(data.city, 60);
  const zipCode = clean(data.zipCode, 10);
  const projectTimeline = clean(data.projectTimeline, 60);
  const isHomeImprovement = service.startsWith("Home Improvement:");
  const referralSource = clean(data.referralSource, 100);
  const rawLandingPage = clean(data.landingPage, 160);
  const landingPage = /^\/[A-Za-z0-9/_-]*(?:\.[A-Za-z0-9_-]+)?$/.test(rawLandingPage) ? rawLandingPage : "/";
  const utmTerm = clean(data.utmTerm, 100);
  const utmContent = clean(data.utmContent, 100);
  const pageTitle = clean(data.pageTitle, 200);
  const referrer = clean(data.referrer, 500);
  const gclid = clean(data.gclid, 200);
  const fbclid = clean(data.fbclid, 200);
  const msclkid = clean(data.msclkid, 200);
  const utmSource = clean(data.utmSource, 100);
  const utmMedium = clean(data.utmMedium, 100);
  const utmCampaign = clean(data.utmCampaign, 100);
  if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone || !state || !ALLOWED_SERVICES.has(service) || !["Phone", "Email"].includes(preferredContact) || data.consent !== true || (isHomeImprovement && (state !== "North Carolina" || !city || !/^\d{5}$/.test(zipCode) || data.shareConsent !== true))) {
    return json({ error: "Please complete all required fields and agree to be contacted about this inquiry." }, 400);
  }
  const headers = { Authorization: `Bearer ${env.HUBSPOT_ACCESS_TOKEN}`, "Content-Type": "application/json" };
  const upsert = await fetch("https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert", {
    method: "POST", headers,
    body: JSON.stringify({ inputs: [{ id: email, idProperty: "email", properties: {
      email, firstname: firstName, lastname: lastName, phone, state, lifecyclestage: "lead"
    }}] })
  });
  const upsertBody = await upsert.json().catch(() => ({}));
  if (!upsert.ok) {
    console.error("HubSpot contact upsert failed", upsert.status, JSON.stringify(upsertBody).slice(0, 1500));
    return json({ error: "We could not save your inquiry right now. Please call TitanSV directly." }, 502);
  }
  const contactId = upsertBody.results?.[0]?.id;
  if (!contactId) {
    console.error("HubSpot upsert response did not include a contact ID");
    return json({ error: "We could not confirm your inquiry was saved. Please contact TitanSV directly." }, 502);
  }
  const noteLines = [
    "TitanSV website inquiry",
    `Landing page: ${landingPage}`,
    `Consent recorded at: ${new Date().toISOString()}`,
    `Business line: ${isHomeImprovement ? "Home Improvement Lead Referral" : "Financial Services"}`,
    `Service of interest: ${service}`,
    `State: ${state}`,
    `Preferred contact method: ${preferredContact}`,
    `Contact consent: Yes, for this inquiry by phone or email`,
    isHomeImprovement ? `Homeowner permission to share inquiry with independent contractors: Yes` : "",
    isHomeImprovement ? `Project city: ${city}` : "",
    isHomeImprovement ? `Project ZIP code: ${zipCode}` : "",
    isHomeImprovement && projectTimeline ? `Project timeline: ${projectTimeline}` : "",
    isHomeImprovement ? `Optional marketing consent: ${data.marketingConsent === true ? "Yes" : "No"}` : "",
    message ? `Message: ${message}` : "",
    referralSource ? `Referral code: ${referralSource}` : "",
    utmSource ? `Marketing source: ${utmSource}` : "",
    utmMedium ? `Marketing medium: ${utmMedium}` : "",
    utmCampaign ? `Marketing campaign: ${utmCampaign}` : "",
    utmTerm ? `Marketing keyword: ${utmTerm}` : "",
    utmContent ? `Marketing content: ${utmContent}` : "",
    pageTitle ? `Page title: ${pageTitle}` : "",
    referrer ? `Referrer: ${referrer}` : "",
    gclid ? `Google click ID: ${gclid}` : "",
    fbclid ? `Facebook click ID: ${fbclid}` : "",
    msclkid ? `Microsoft click ID: ${msclkid}` : ""
  ].filter(Boolean);
  const note = await fetch("https://api.hubapi.com/crm/v3/objects/notes", {
    method: "POST", headers,
    body: JSON.stringify({ properties: { hs_timestamp: String(Date.now()), hs_note_body: noteLines.join("\n") }, associations: [{ to: { id: String(contactId) }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] }] })
  });
  if (!note.ok) {
    const noteBody = await note.json().catch(() => ({}));
    console.error("HubSpot inquiry note failed", note.status, JSON.stringify(noteBody).slice(0, 1500));
    return json({ error: "Your contact details were saved, but the service inquiry could not be attached. Please call TitanSV so we can route your request." }, 502);
  }
  return json({ ok: true });
}
