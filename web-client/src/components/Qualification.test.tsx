import { describe, expect, it } from "vitest";
import { classificationPatch, suggestedPriority } from "./Qualification";

describe("classification", () => {
  it("clears descendants when editing parents", () => {
    expect(classificationPatch("ad_category", "Access")).toEqual({ ad_category: "Access", ad_subcategory: null, ad_item: null });
    expect(classificationPatch("ad_subcategory", "")).toEqual({ ad_subcategory: null, ad_item: null });
  });
  it("suggests priority only with both signals", () => {
    expect(suggestedPriority({ ad_impact: "High" })).toBeNull();
    for (const [ad_impact, ad_urgency, expected] of [
      ["High", "High", "Critical"], ["Low", "Low", "Low"], ["High", "Medium", "High"], ["Low", "High", "Medium"],
    ]) expect(suggestedPriority({ ad_impact, ad_urgency })).toBe(expected);
  });
});
