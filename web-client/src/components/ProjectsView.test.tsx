// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as api from "../api/client";
import ProjectsView from "./ProjectsView";

vi.mock("../api/client", () => ({ getProjectRollup: vi.fn() }));

const project: api.Project = {
  id: 2, name: "Launch", archived: false,
  members: [{ user: { id: 4, username: "staff", displayName: "Jo" } }],
  contract: {
    id: 8, name: "Priority support", expectations: "Call before changes.",
    slaPolicy: { enabled: true, responseMinutes: 30, resolutionMinutes: 180 },
  },
};
const result: api.ProjectRollup = {
  name: "Launch", total: 8, done: 2, waiting: 1, overdue: 1, unplanned: 3,
  checklistTotal: 27, checklistDone: 13, page: 1, pageSize: 25, filteredTotal: 8,
  items: [{
    id: 9, title: "Review backup", status: "Waiting", priority: "High", ticketNumber: "102",
    projectId: null, parentId: 7, dueAt: null, assignee: null, done: false, overdue: true,
    checklistTotal: 2, checklistDone: 1, noteCount: 4, lastNoteAt: "2026-12-09T00:00:00Z",
    nextItem: { text: "Verify restore", dueAt: "2026-12-10T13:00:00Z" },
  }],
};
const props: ComponentProps<typeof ProjectsView> = {
  projects: [{ ...project, id: 1, name: "Earlier", archived: true }, project],
  projectsLoading: false, projectsError: "", onRefresh: vi.fn(), revision: 0,
  onOpenTicket: vi.fn(), onCreateTicket: vi.fn(), parentId: null, onBack: vi.fn(), isAdmin: false,
};
const load = vi.mocked(api.getProjectRollup);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProjectsView", () => {
  it("starts on an active project and separates checklist coverage from ticket completion", async () => {
    load.mockResolvedValue(result);
    render(<ProjectsView {...props} />);
    expect(await screen.findByText("48%")).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
    expect(load).toHaveBeenCalledWith({ projectId: 2 }, 1, "all");
    expect(screen.getByText(/30 min response/)).toBeTruthy();
    expect(screen.getByText(/Verify restore/)).toBeTruthy();
    expect(screen.getByText("Linked child")).toBeTruthy();
    expect(screen.getByText(/4 notes/)).toBeTruthy();
    expect(screen.queryByText("Manage projects")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Review backup/ }));
    expect(props.onOpenTicket).toHaveBeenCalledWith(9);
    fireEvent.click(screen.getByRole("button", { name: "New ticket" }));
    expect(props.onCreateTicket).toHaveBeenCalledWith(2);
  });

  it("filters on the server, resets pagination and refreshes after ticket edits", async () => {
    load.mockResolvedValueOnce({ ...result, total: 40, filteredTotal: 40 })
      .mockResolvedValueOnce({ ...result, total: 40, filteredTotal: 40, page: 2 })
      .mockResolvedValue({ ...result, filteredTotal: 0, items: [] });
    const { rerender } = render(<ProjectsView {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Go to page 2" }));
    await waitFor(() => expect(load).toHaveBeenCalledWith({ projectId: 2 }, 2, "all"));
    fireEvent.click(screen.getByRole("button", { name: /Open without checklist/ }));
    expect(await screen.findByText("No tickets match this filter.")).toBeTruthy();
    expect(load).toHaveBeenLastCalledWith({ projectId: 2 }, 1, "unplanned");
    expect(screen.getByText("48%")).toBeTruthy();
    rerender(<ProjectsView {...props} revision={1} />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(4));
  });

  it("ignores a late response from the previous scope and reserves 100% for complete work", async () => {
    let finish!: (value: api.ProjectRollup) => void;
    load.mockImplementationOnce(() => new Promise<api.ProjectRollup>((resolve) => { finish = resolve; }))
      .mockResolvedValue({ ...result, name: "Parent queue", total: 200, done: 199 });
    const { rerender } = render(<ProjectsView {...props} />);
    rerender(<ProjectsView {...props} parentId={7} />);
    expect(await screen.findByText("Parent queue")).toBeTruthy();
    finish(result);
    expect(await screen.findByText("99%")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Launch" })).toBeNull();
  });

  it("opens children across projects even when the project list is empty", async () => {
    load.mockResolvedValue({ ...result, name: "Umbrella" });
    render(<ProjectsView {...props} projects={[]} parentId={7} />);
    expect(await screen.findByText("Umbrella")).toBeTruthy();
    expect(load).toHaveBeenCalledWith({ parentId: 7 }, 1, "all");
    expect(screen.queryByText("New ticket")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open parent" }));
    expect(props.onOpenTicket).toHaveBeenCalledWith(7);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(props.onBack).toHaveBeenCalledOnce();
  });

  it("shows an empty archived project without false percentages or a create action", async () => {
    load.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValue({
      ...result, name: "Earlier", items: [], total: 0, done: 0, waiting: 0, overdue: 0,
      unplanned: 0, filteredTotal: 0, checklistTotal: 0, checklistDone: 0,
    });
    render(<ProjectsView {...props} initialProjectId={1} />);
    expect(await screen.findByText(/Unavailable/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("No tickets in this group yet.")).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByText("New ticket")).toBeNull();
    expect(props.onRefresh).toHaveBeenCalledOnce();
    expect(load).toHaveBeenLastCalledWith({ projectId: 1 }, 1, "all");
  });
});
