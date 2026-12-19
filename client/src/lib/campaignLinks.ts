import { landingCampaignSchema } from "@shared/landingCampaign";
import { checkoutReturn } from "./checkoutReturn";

const campaignKeys = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "utm_id",
];

export function campaignParams(search: string): URLSearchParams {
  const incoming = new URLSearchParams(search);
  const target = checkoutReturn(search, "/planos");
  const nested = new URL(target, "https://checkout.invalid").searchParams;
  const campaign = new URLSearchParams();
  for (const key of campaignKeys) {
    const value = incoming.get(key) || nested.get(key);
    if (value) campaign.set(key, value.slice(0, 300));
  }
  return campaign;
}

/** Only the known campaign attributes are saved by the registration backend. */
export function registrationCampaign(search: string) {
  const params = campaignParams(search);
  const result = landingCampaignSchema.safeParse(
    Object.fromEntries(
      ["utm_source", "utm_medium", "utm_campaign", "utm_content"].map(key => [
        key,
        params.get(key),
      ])
    )
  );
  return result.success ? result.data : undefined;
}

export function campaignLink(
  path: "/" | "/cadastro" | "/login" | "/planos" | `/questoes/${string}`,
  search: string
): string {
  const campaign = campaignParams(search);
  if (!campaign.size) return path;
  const plans = "/planos?" + campaign.toString();
  if (path === "/planos") return plans;
  if (path === "/" || path.startsWith("/questoes/"))
    return path + "?" + campaign.toString();
  campaign.set("returnTo", plans);
  return path + "?" + campaign.toString();
}
