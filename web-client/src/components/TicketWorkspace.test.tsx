// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TicketTime from "./TicketTime";
import TicketTitle from "./TicketTitle";
import TicketNote from "./TicketNote";
import TicketFiles from "./TicketFiles";
import TicketHierarchy from "./TicketHierarchy";
import { useTicketActivity } from "./useTicketActivity";
import * as api from "../api/client";

vi.mock("../api/client", async (original) => ({
  ...await original<typeof api>(),
  listNotes: vi.fn(), logTicketTime: vi.fn(), logTicketTimeRange: vi.fn(),
  deleteAttachment: vi.fn(), setTicketParent: vi.fn(), updateNote: vi.fn(),
  searchTickets: vi.fn(), getTicket: vi.fn(),
}));
vi.mock("./RichTextEditor", () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
    <textarea aria-label="Draft" value={value} onChange={(e) => onChange(e.target.value)} />,
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const button = (name: string) => screen.getByRole("button", { name });
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Working a ticket", () => {
  it("edits the header title, cancels without dismissing the ticket and keeps failed edits", async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const escape = vi.fn();
    render(<div onKeyDown={escape}><TicketTitle title="Original" onSave={save} /></div>);
    fireEvent.click(button("Edit title"));
    change("Ticket title", "  ");
    expect((button("Save title") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByLabelText("Ticket title"), { key: "Escape" });
    expect(escape).not.toHaveBeenCalled();
    fireEvent.click(button("Edit title"));
    change("Ticket title", " Revised ");
    fireEvent.click(button("Save title"));
    await screen.findByText(/Couldn’t save the title/);
    expect((screen.getByLabelText("Ticket title") as HTMLInputElement).value).toBe(" Revised ");
    fireEvent.click(button("Save title"));
    await screen.findByRole("button", { name: "Edit title" });
    expect(save).toHaveBeenLastCalledWith("Revised");
  });

  it("keeps a collapsed draft, requires explicit publication and resets to internal after posting", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const props = { onDirty: vi.fn(), onSave: save, onClose: vi.fn() };
    const { rerender } = render(<TicketNote active {...props} />);
    change("Draft", "Investigating");
    rerender(<TicketNote active={false} {...props} />);
    rerender(<TicketNote active {...props} />);
    fireEvent.keyDown(screen.getByLabelText("Draft"), { ctrlKey: true, key: "Enter" });
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith("Investigating", false);
    change("Draft", "Restored");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("Publish to customer"));
    await waitFor(() => expect(save).toHaveBeenCalledWith("Restored", true));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it("selects a duration without posting, preserves failed work and retries with the work note", async () => {
    const changed = vi.fn();
    vi.mocked(api.logTicketTime).mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({});
    render(<TicketTime ticketId={5} entries={[]} canWrite onDirty={vi.fn()} onChange={changed} />);
    change("Work note (optional)", "Replaced cable");
    fireEvent.click(button("30m"));
    expect(api.logTicketTime).not.toHaveBeenCalled();
    fireEvent.click(button("Log 30m"));
    await screen.findByText("Offline");
    expect(screen.getByDisplayValue("Replaced cable")).toBeTruthy();
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(button("Log 30m"));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(api.logTicketTime).toHaveBeenLastCalledWith(5, 30, "Replaced cable");
  });

  it("rejects reversed ranges and keeps edited start/stop minutes consistent", async () => {
    const entry = { id: "8", type: "timeEntry" as const, text: "Call", authorId: "1", authorName: "Sam",
      dateCreated: "2026-01-01", minutes: 30, timeStart: "2026-01-01T09:00", timeStop: "2026-01-01T09:30" };
    render(<TicketTime ticketId={5} entries={[entry]} canWrite onDirty={vi.fn()} onChange={vi.fn()} />);
    fireEvent.click(button("Edit time entry"));
    change("Stop", "2026-01-01T08:30");
    expect((button("Save time") as HTMLButtonElement).disabled).toBe(true);
    change("Stop", "2026-01-01T09:45");
    fireEvent.click(button("Save 45m"));
    await waitFor(() => expect(api.updateNote).toHaveBeenCalledWith(5, 8, {
      minutes: 45, timeStart: new Date(entry.timeStart).toISOString(),
      timeStop: new Date("2026-01-01T09:45").toISOString(), content: "Call",
    }));
  });

  it("ignores late activity and retains the most recent successful timeline after a failed refresh", async () => {
    let finish!: (rows: unknown[]) => void;
    vi.mocked(api.listNotes)
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([{ id: 7, noteType: "time_entry", minutes: 35 }, { id: 8, visibility: "public" }])
      .mockRejectedValueOnce(new Error("Offline"));
    const { result } = renderHook(() => useTicketActivity(7, false));
    await act(() => result.current.refresh());
    await act(async () => finish([{ id: 4, noteType: "time_entry", minutes: 55 }]));
    expect(result.current.notes[1].visibility).toBe("public");
    await act(() => result.current.refresh());
    expect(result.current.error).toBe(true);
    expect(result.current.minutes).toBe(35);
    expect(result.current.entries).toHaveLength(1);
  });

  it("shows downloads in read-only mode and confirms file removal", async () => {
    const props = { ticketId: 5, attachments: [{ id: 9, filename: "network.txt", size: 34 } as api.Attachment], onChange: vi.fn() };
    const { rerender } = render(<TicketFiles {...props} canWrite={false} />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/api/attachments/9/download");
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<TicketFiles {...props} canWrite />);
    fireEvent.click(button("Delete network.txt"));
    expect(api.deleteAttachment).not.toHaveBeenCalled();
    fireEvent.click(button("Delete"));
    await waitFor(() => expect(api.deleteAttachment).toHaveBeenCalledWith(9));
  });

  it("links an available child from the parent and excludes self and existing children", async () => {
    vi.mocked(api.searchTickets).mockResolvedValue([
      { id: 5, title: "Self" }, { id: 8, title: "Already linked", parentId: 7 },
      { id: 9, title: "Available", ticketNumber: "10500" },
    ]);
    vi.mocked(api.getTicket).mockResolvedValue({ parentId: null });
    render(<TicketHierarchy ticketId={5} parent={null} children={[]} canWrite onChanged={vi.fn()} onError={vi.fn()} />);
    act(() => screen.getByLabelText("Link child ticket").focus());
    change("Link child ticket", "#10500");
    const option = await screen.findByRole("option", { name: /Available/ }, { timeout: 4000 });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(option);
    await waitFor(() => expect(api.setTicketParent).toHaveBeenCalledWith(9, 5));
  });
});
