// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import AssigneeSelect from "./AssigneeSelect";

const people = [
  { id: 3, username: "lee", displayName: "Lee Tran", role: "admin", avatarUrl: "/api/portal-profile-avatar/test" },
  { id: 7, username: "lee2", displayName: "Lee Tran", role: "technician" },
  { id: 9, username: "sam", displayName: null, role: "technician", avatarUrl: null },
];
const trigger = () => screen.getByRole("combobox", { name: /Assignee/ });
afterEach(cleanup);

it("shows a photo only when supplied, falling back to initials if the image fails", () => {
  const { rerender } = render(<AssigneeSelect people={people} value={3} currentUserId={3} onChange={vi.fn()} />);
  expect(within(trigger()).getByText("You")).toBeTruthy();
  const image = trigger().querySelector("img")!;
  expect(image.getAttribute("src")).toBe(people[0].avatarUrl);
  fireEvent.error(image);
  expect(image.hidden).toBe(true);
  expect(trigger().querySelector("[data-initials]")?.getAttribute("data-initials")).toBe("LT");
  rerender(<AssigneeSelect people={people} value={9} onChange={vi.fn()} />);
  expect(trigger().querySelector("img")).toBeNull();
  expect(within(trigger()).getByText("sam")).toBeTruthy();
});

it("disambiguates matching names by username and sends the chosen numeric ID", () => {
  const change = vi.fn();
  render(<AssigneeSelect people={people} value="" onChange={change} />);
  fireEvent.mouseDown(trigger());
  fireEvent.click(screen.getByRole("option", { name: /Lee Tran.*Technician.*lee2/ }));
  expect(change).toHaveBeenCalledWith(7);
});

it.each([["Leave unchanged", "unchanged"], ["Unassigned", ""]] as const)("keeps bulk %s distinct", (name, value) => {
  const change = vi.fn();
  render(<AssigneeSelect bulk people={people} value={3} onChange={change} />);
  fireEvent.mouseDown(trigger());
  fireEvent.click(screen.getByRole("option", { name }));
  expect(change).toHaveBeenCalledWith(value);
});

it("preserves a saved name outside the directory and respects read-only tickets", () => {
  render(<AssigneeSelect people={people} value={11} savedName="Former owner" disabled onChange={vi.fn()} />);
  expect(trigger().textContent).toBe("Former owner");
  expect(trigger().getAttribute("aria-disabled")).toBe("true");
});
