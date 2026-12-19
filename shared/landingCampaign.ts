import { z } from "zod";

// Only this configured campaign is associated with a new account. Attribution has no effect on access.
export const landingCampaignSchema = z
  .object({
    utm_source: z.literal("instagram"),
    utm_medium: z.literal("paid_social"),
    utm_campaign: z.literal("pv_dez_2026"),
    utm_content: z.enum(["iphone", "enem", "plataforma", "carrossel"]),
  })
  .strict();
export type LandingCampaign = z.infer<typeof landingCampaignSchema>;
