import { useCallback, useEffect, useRef, useState } from "react";
import type { Note } from "../interfaces";
import { listNotes } from "../api/client";
import { subscribeRealtime } from "../api/realtime";

function mapDbNote(n: Record<string, unknown>): Note {
  return {
    id: String(n.id),
    dateCreated: String(n.createdAt ?? ""),
    text: String(n.content ?? ""),
    authorId: String(n.authorId ?? ""),
    authorName: String(n.author ?? ""),
    type: n.noteType === "time_entry" ? "timeEntry" : n.noteType === "email" ? "email" : "note",
    visibility: n.visibility === "public" || n.visibility === "internal" ? n.visibility : undefined,
    locked: !!n.syncPending || (n.noteType === "note" && n.externalId != null),
    timeStart: n.timeStart ? String(n.timeStart) : undefined,
    timeStop: n.timeStop ? String(n.timeStop) : undefined,
    minutes: n.minutes != null ? Number(n.minutes) : undefined,
    direction: n.direction ? (String(n.direction) as "inbound" | "outbound") : undefined,
    html: n.htmlContent ? String(n.htmlContent) : undefined,
    emailFrom: n.emailFrom ? String(n.emailFrom) : undefined,
    emailTo: n.emailTo ? String(n.emailTo) : undefined,
    emailCc: n.emailCc ? String(n.emailCc) : undefined,
    subject: n.subject ? String(n.subject) : undefined,
  };
}

// The notes endpoint returns the entire timeline, including time entries.
// Its sum is the same minutes aggregate as GET /time. Use a single snapshot.
export function useTicketActivity(ticketId: number | undefined, live: boolean) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(ticketId != null);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current += 1; }, []);

  const refresh = useCallback(async () => {
    if (ticketId == null) return;
    const request = ++generation.current;
    try {
      const data = await listNotes(ticketId);
      if (generation.current !== request) return;
      setNotes((data as Record<string, unknown>[]).map(mapDbNote));
      setError(false);
    } catch {
      // Retain the last good snapshot on a failed refresh.
      if (generation.current === request) setError(true);
    } finally {
      if (generation.current === request) setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void refresh();
    const unsubscribe = live && ticketId != null ? subscribeRealtime((event) => {
      if (event.type === "note.added" && event.ticketId === ticketId) void refresh();
    }) : undefined;
    return () => {
      invalidate();
      unsubscribe?.();
    };
  }, [refresh, ticketId, live, invalidate]);

  const entries = notes.filter((note) => note.type === "timeEntry");
  const minutes = entries.reduce((total, entry) => total + (entry.minutes ?? 0), 0);
  return { notes, entries, minutes, refresh, error, loading };
}
