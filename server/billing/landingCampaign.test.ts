import { describe, expect, it } from "vitest";
import {
  campaignLink,
  registrationCampaign,
} from "../../client/src/lib/campaignLinks";
import { checkoutReturn } from "../../client/src/lib/checkoutReturn";

describe("landing campaign links", () => {
  it("preserves campaign attribution through signup and checkout", () => {
    const query =
      "?utm_source=instagram&utm_medium=paid&utm_campaign=enem&utm_content=iphone&utm_term=questao&utm_id=123";
    const signup = campaignLink("/cadastro", query);
    const signupParams = new URLSearchParams(signup.split("?")[1]);
    expect(signupParams.get("utm_content")).toBe("iphone");
    expect(checkoutReturn(signup.split("?")[1], "/planos")).toBe(
      "/planos" + query
    );
    expect(campaignLink("/planos", query)).toBe("/planos" + query);
  });
  it("ignores arbitrary redirect destinations and unrelated parameters", () => {
    const signup = campaignLink(
      "/cadastro",
      "?utm_source=instagram&returnTo=https://evil.example&token=secret"
    );
    expect(checkoutReturn(signup.split("?")[1], "/planos")).toBe(
      "/planos?utm_source=instagram"
    );
    expect(signup).not.toContain("evil.example");
    expect(signup).not.toContain("token");
    expect(campaignLink("/login", "")).toBe("/login");
  });
});

describe("configured Instagram campaign registration attribution", () => {
  it.each(["iphone", "enem", "plataforma", "carrossel"])(
    "preserves %s through registration",
    content => {
      const search = `?utm_source=instagram&utm_medium=paid_social&utm_campaign=pv_dez_2026&utm_content=${content}`;
      const signup = campaignLink("/cadastro", search);
      expect(registrationCampaign(signup.split("?")[1])).toEqual({
        utm_source: "instagram",
        utm_medium: "paid_social",
        utm_campaign: "pv_dez_2026",
        utm_content: content,
      });
      const nested = "?returnTo=" + encodeURIComponent("/planos" + search);
      expect(registrationCampaign(nested)?.utm_content).toBe(content);
      expect(
        campaignLink("/questoes/eear-2016-fisica-harmonicos-q00002", search)
      ).toContain(`utm_content=${content}`);
    }
  );
  it("does not save unknown campaigns or arbitrary user data", () => {
    expect(
      registrationCampaign(
        "?utm_source=instagram&utm_medium=paid_social&utm_campaign=pv_dez_2026&utm_content=someone@example.com"
      )
    ).toBeUndefined();
  });
});
