"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { BriefcaseMedical, Check, ClipboardCheck, Copy, FlaskConical, HeartPulse, ShieldCheck, Stethoscope } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/labels";
import { Button } from "./ui/Button";
import { ErrorState } from "./ui/StateViews";

const formKey = process.env.NEXT_PUBLIC_INQUIRY_FORM_KEY || "bls-web-intake-2026";
const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
const formBase = `/v1/public/forms/${encodeURIComponent(formKey)}`;
const supportEmail = process.env.NEXT_PUBLIC_COMPANY_SUPPORT_EMAIL;
const phases = [
  ["submitted", "Submitted"],
  ["under_review", "Under review"],
  ["qualified", "Qualified"],
  ["representative_assigned", "Representative assigned"],
  ["followup_in_progress", "Follow-up in progress"],
  ["closed", "Closed"],
] as const;
type Phase = typeof phases[number][0];
type Tracking = { receipt_id: string; status: Phase; submitted_at: string };
type Receipt = { receipt_id: string; tracking_code: string; message: string };
type Catalog = { company_name: string; products: Array<{ name: string; therapy: string }> };

export function CustomerPortal({ view }: { view: "submit" | "track" }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const isSubmit = view === "submit";
  useEffect(() => {
    let current = true;
    apiFetch<Catalog>(`${formBase}/catalog`).then((data) => { if (current) setCatalog(data); }).catch((err: Error) => { if (current) setCatalogError(err.message); });
    return () => { current = false; };
  }, []);

  async function track(code: string) {
    setBusy(true);
    setError("");
    setTracking(null);
    try {
      setTracking(await apiFetch<Tracking>(`${formBase}/track`, { method: "POST", body: { tracking_code: code.trim() } }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries([...form.entries()].filter(([key]) => !key.startsWith("consent_")).map(([key, value]) => [key, String(value).trim()]));
    try {
      setReceipt(await apiFetch<Receipt>(`${formBase}/inquiries`, {
        method: "POST",
        body: { ...payload, consent_email: form.has("consent_email"), consent_phone: form.has("consent_phone") },
      }));
      setCopied(false);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  const categories = [...new Set(catalog?.products.map((product) => product.therapy))];
  const currentPhase = tracking && phases.find((phase) => phase[0] === tracking.status);
  return (
    <div className="customer-shell">
      <header className="customer-topbar"><div>
        <Link href="/inquiry" className="customer-brand"><span className="crm-logo"><BriefcaseMedical size={22} aria-hidden="true" /></span><span>PharmaLead <b>AI</b><small>Customer portal</small></span></Link>
        <nav aria-label="Customer navigation"><Link href="/inquiry" aria-current={isSubmit ? "page" : undefined}>Submit inquiry</Link><Link href="/inquiry/track" aria-current={!isSubmit ? "page" : undefined}>Track inquiry</Link><Link href="/" className="customer-staff-link">Team sign-in</Link></nav>
      </div></header>

      <main className="customer-content">
        <div className="customer-layout">
          <aside className="customer-hero">
            <span className="customer-hero-icon">{isSubmit ? <Stethoscope size={28} /> : <ClipboardCheck size={28} />}</span>
            <p>{catalog?.company_name || "PharmaLead AI"}</p>
            <h1>{isSubmit ? "Product inquiries for healthcare teams" : "Track your inquiry"}</h1>
            <p>{isSubmit ? "Request product information, discuss requirements or plan a product demonstration with the commercial team." : "Enter the private tracking code from your confirmation to see the current status of your request."}</p>
            {isSubmit && categories.length > 0 && <section className="customer-categories"><h2>Areas we cover</h2><div>{categories.map((category) => <span key={category}><FlaskConical size={15} aria-hidden="true" />{category}</span>)}</div></section>}
            <div className="customer-privacy"><ShieldCheck size={19} /><span>{isSubmit ? "Use this form for business inquiries. Keep patient information out of the description." : "Your code grants access to the status of this request. Share it only with your organization."}</span></div>
            {isDemo && <div className="customer-privacy"><ShieldCheck size={19} /><span>This is a shared demonstration. Submit fictional business details only; do not enter real customer or patient information.</span></div>}
          </aside>

          <section className="customer-card" aria-label={isSubmit ? "Inquiry form" : "Tracking form"}>
            {error && <ErrorState message={error} />}
            {isSubmit && catalogError && <ErrorState message={catalogError} />}
            {isSubmit && !receipt && <>
              <div className="customer-card-heading"><h2>Submit an inquiry</h2><p>Tell us about your organization and what you need.</p></div>
              <form className="customer-form" onSubmit={submit}>
                <label>Hospital or organization name<input name="organization_name" required minLength={2} maxLength={200} placeholder="Organization name" autoComplete="organization" /></label>
                <label>Contact person<input name="contact_name" required minLength={2} maxLength={160} placeholder="Full name" autoComplete="name" /></label>
                <label>Work email<input name="email" type="email" required maxLength={160} placeholder="name@hospital.org" autoComplete="email" /></label>
                <label>Phone number<input name="phone" type="tel" required minLength={7} maxLength={25} placeholder="+91" autoComplete="tel" /></label>
                <label>City<input name="city" required maxLength={80} placeholder="City" autoComplete="address-level2" /></label>
                <label>State<input name="state" required maxLength={80} placeholder="State" autoComplete="address-level1" /></label>
                <label className="customer-full">Product or therapy interest<select name="product" defaultValue="" required><option value="" disabled>Choose a product</option>{[...categories].map((category) => <optgroup key={category} label={category}>{catalog?.products.filter((product) => product.therapy === category).map((product) => <option key={product.name} value={product.name}>{product.name}</option>)}</optgroup>)}</select></label>
                <label className="customer-full">Inquiry description<textarea name="notes" rows={4} required minLength={10} maxLength={2000} placeholder="Tell us what your team would like to discuss." /></label>
                <label className="customer-full crm-checkbox"><input name="consent_email" type="checkbox" required />I agree to receive email about this inquiry.</label>
                <label className="customer-full crm-checkbox"><input name="consent_phone" type="checkbox" />The team may also contact me by phone.</label>
                <div className="customer-full"><Button type="submit" loading={busy} disabled={!catalog}>Submit inquiry</Button></div>
              </form>
            </>}
            {isSubmit && receipt && <div className="customer-receipt">
              <div className="crm-metric-icon"><Check size={20} /></div>
              <div className="customer-card-heading"><h2>Inquiry submitted</h2><p>{receipt.message}</p></div>
              <div className="customer-result"><strong>{receipt.receipt_id}</strong><p>Save this private tracking code before leaving the page.</p><code>{receipt.tracking_code}</code></div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" type="button" onClick={async () => {
                  try { await navigator.clipboard.writeText(receipt.tracking_code); setCopied(true); }
                  catch { setError("Select and copy the displayed tracking code."); }
                }}><Copy size={16} />{copied ? "Code copied" : "Copy tracking code"}</Button>
                <Button variant="secondary" type="button" loading={busy} onClick={() => track(receipt.tracking_code)}>Check status</Button>
                <button className="crm-text-button" type="button" onClick={() => { setReceipt(null); setTracking(null); setError(""); }}>Submit another inquiry</button>
              </div>
            </div>}
            {!isSubmit && <>
              <div className="customer-card-heading"><h2>Find a submitted request</h2><p>Use the private code you received after submitting your inquiry.</p></div>
              <form className="customer-form" onSubmit={(event) => { event.preventDefault(); void track(String(new FormData(event.currentTarget).get("tracking_code") ?? "")); }}>
                <label className="customer-full">Private tracking code<input name="tracking_code" type="text" spellCheck={false} autoComplete="off" minLength={43} maxLength={43} required placeholder="Paste your tracking code" /></label>
                <div className="customer-full"><Button type="submit" loading={busy}>Check status</Button></div>
              </form>
            </>}
            {tracking && <div className="customer-result customer-tracking" role="status">
              <span>{tracking.receipt_id} · {formatDateTime(tracking.submitted_at)}</span><strong>{currentPhase?.[1]}</strong>
              <ol>{phases.map(([key, label]) => <li key={key} aria-current={tracking.status === key ? "step" : undefined}><span aria-hidden="true" />{label}</li>)}</ol>
            </div>}
          </section>
        </div>
        <footer className="customer-footer"><span><HeartPulse size={16} />PharmaLead AI</span><span>Need help? {supportEmail ? <a href={`mailto:${supportEmail}`}>{supportEmail}</a> : <Link href="/inquiry">Contact the commercial team through an inquiry</Link>}</span></footer>
      </main>
    </div>
  );
}
