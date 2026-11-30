import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const hostedIdentityEnabled = process.env.NEXT_PUBLIC_DEMO_MODE === "false";
export const hostedIdentity = hostedIdentityEnabled && url && key
  ? createClient(url, key, { auth: { persistSession: false } })
  : null;
