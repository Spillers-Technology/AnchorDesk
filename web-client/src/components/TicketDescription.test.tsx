// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderTicketDescription } from "../ticketDescription";
import HtmlContent from "./HtmlContent";

describe("ticket description preview", () => {
  it("renders Markdown and contains wide tables and literal code tags", () => {
    const source = "# Handoff\n\n- **Verify links**\n\n| Name | State |\n| --- | --- |\n| API | Ready |\n\n```html\n<check>ok</check>\n```";
    const { container } = render(<HtmlContent value={renderTicketDescription(source)} />);
    expect(screen.getByRole("heading", { name: "Handoff" })).toBeTruthy();
    expect(container.querySelector("li strong")?.textContent).toBe("Verify links");
    expect(screen.getByRole("region", { name: "Scrollable table" })).toBeTruthy();
    expect(container.querySelector("pre code")?.textContent).toContain("<check>ok</check>");
  });

  it("preserves styled HTML descriptions and sanitizes rendered links", () => {
    const value = '<p><em>Imported note</em> <a href="javascript:alert(0)">link</a></p>';
    const { container } = render(<HtmlContent value={renderTicketDescription(value)} />);
    expect(container.querySelector("em")?.textContent).toBe("Imported note");
    expect(container.querySelector("a")?.hasAttribute("href")).toBe(false);
  });
});
