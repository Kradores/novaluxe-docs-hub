import { createClient } from "@supabase/supabase-js";

const requireEnv = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
};

const main = async () => {
  const supabaseUrl = requireEnv("SUPABASE_URL").replace(/\/+$/, "");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");

  if (supabaseUrl !== "http://kong:8000") {
    throw new Error("Scheduled cleanup requires the internal URL http://kong:8000");
  }

  // Parse the claim only to reject accidental service-role or malformed keys.
  // The Edge Runtime verifies the JWT signature when a job invokes it.
  try {
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(anonKey)) {
      throw new Error();
    }
    const payload = JSON.parse(Buffer.from(anonKey.split(".")[1], "base64url").toString("utf8"));
    if (payload?.role !== "anon") throw new Error();
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY must be a legacy anon JWT");
  }
  if (serviceRoleKey === anonKey) throw new Error("Service and anon keys must differ");

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  for (const [name, value, description] of [
    ["kong_url", supabaseUrl, "Internal Kong gateway URL"],
    ["anon_key", anonKey, "Supabase anonymous JWT for scheduled functions"],
  ]) {
    const { data, error } = await supabase.rpc("manage_vault_secret", {
      secret_name: name,
      secret_value: value,
      secret_description: description,
    });
    if (error || (data !== "created" && data !== "updated")) {
      // Never log credentials, request payloads, or database error details.
      throw new Error(`Failed to initialize Vault secret: ${name}`);
    }
    console.log(`Vault secret ${name}: ${data}`);
  }
};

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "Vault initialization failed");
  process.exitCode = 1;
});
