import { useEffect, useState } from "react";
import { Autocomplete, Box, Button, Chip, Divider, IconButton, Stack, TextField, Typography } from "@mui/material";
import LinkOffOutlined from "@mui/icons-material/LinkOffOutlined";
import * as api from "../api/client";
import { PrioritySignal, StatusSignal } from "./TicketSignals";
import ConfirmDialog from "./admin/ConfirmDialog";

type Related = api.MergeTicketSummary & { status: string; priority: string };
interface Props {
  ticketId: number;
  parent: Related | null;
  children: Related[];
  canWrite: boolean;
  onOpenTicket?: (id: number) => void;
  onOpenRollup?: (id: number) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

function message(error: unknown) {
  if (error instanceof api.ApiError) {
    try { return JSON.parse(error.body).error || error.message; }
    catch { return error.message; }
  }
  return error instanceof Error ? error.message : "Couldn’t update the hierarchy.";
}

function Picker({ label, ticketId, busy, onSelect, onError }: {
  label: string;
  ticketId: number;
  busy: boolean;
  onSelect: (option: api.MergeTicketSummary) => void;
  onError: (message: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<api.MergeTicketSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const term = query.trim().replace(/^#/, "");
    setOptions([]);
    setLoading(!!term);
    if (!term) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const results = await api.searchTickets(term, 20);
        if (!active) return;
        setOptions(results.flatMap((result) => {
          const row = result as Record<string, unknown>;
          const id = Number(row?.id);
          if (!Number.isInteger(id) || id <= 0 || id === ticketId || row.mergedIntoId || row.parentId) return [];
          return [{ id, ticketNumber: String(row.ticketNumber ?? id), title: String(row.title ?? "") }];
        }));
      } catch (cause) {
        if (active) onError(message(cause));
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, ticketId, onError]);

  return (
    <Autocomplete size="small" options={options} inputValue={query} value={null} loading={loading}
      noOptionsText={query ? "No available tickets" : "Search by number or title"}
      disabled={busy} filterOptions={(values) => values}
      getOptionLabel={(option) => `#${option.ticketNumber} · ${option.title}`}
      onInputChange={(_, value, reason) => { if (reason !== "reset") setQuery(value); }}
      onChange={(_, value) => { if (value) { setQuery(""); onSelect(value); } }}
      renderInput={(params) => <TextField {...params} label={label} placeholder="Ticket number or title" />} />
  );
}

export default function TicketHierarchy({ ticketId, parent, children, canWrite, onOpenTicket, onOpenRollup, onChanged, onError }: Props) {
  const [saving, setSaving] = useState(false);
  const [unlink, setUnlink] = useState<Related | null>(null);
  const done = children.filter((child) => ["Resolved", "Closed", "Deleted"].includes(child.status)).length;

  const save = async (childId: number, parentId: number | null) => {
    setSaving(true);
    onError("");
    try {
      // Recheck the child at selection time. Search results can be stale, and
      // PATCH parentId would otherwise silently move another parent's child.
      if (childId !== ticketId) {
        const current = await api.getTicket(childId) as { parentId?: number | null };
        if ((current.parentId ?? null) !== (parentId == null ? ticketId : null)) {
          onError("The parent changed. Reopen the ticket to review the current hierarchy.");
          return;
        }
      }
      await api.setTicketParent(childId, parentId);
      onChanged();
    } catch (cause) {
      onError(message(cause));
    } finally {
      setSaving(false);
      setUnlink(null);
    }
  };

  const row = (ticket: Related) => (
    <Stack key={ticket.id} direction="row" sx={{ alignItems: "center" }}>
      <Button color="inherit" disabled={!onOpenTicket} onClick={() => onOpenTicket?.(ticket.id)}
        sx={{ flex: 1, minWidth: 0, textAlign: "left", justifyContent: "flex-start", p: 0.75 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
            #{ticket.ticketNumber} · {ticket.title}
          </Typography>
          <Stack direction="row" useFlexGap spacing={1} sx={{ mt: 0.5, flexWrap: "wrap" }}>
            <StatusSignal status={ticket.status} />
            {ticket.priority && <PrioritySignal priority={ticket.priority} />}
          </Stack>
        </Box>
      </Button>
      {canWrite && <IconButton disabled={saving} aria-label={`Unlink #${ticket.ticketNumber}`} onClick={() => setUnlink(ticket)}>
        <LinkOffOutlined fontSize="small" />
      </IconButton>}
    </Stack>
  );

  return (
    <Stack spacing={1.5} sx={{ mb: 2 }}>
      <Typography variant="subtitle2">Ticket hierarchy</Typography>
      {parent ? (
        <>
          <Typography variant="caption" color="text.secondary">Parent</Typography>
          {row(parent)}
        </>
      ) : (
        <>
          {canWrite && !children.length && (
            <Picker label="Set parent" ticketId={ticketId} busy={saving} onError={onError}
              onSelect={(option) => void save(ticketId, option.id)} />
          )}
          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
            <Typography variant="subtitle2">Children</Typography>
            <Chip size="small" variant="outlined" label={`${done} of ${children.length} done`} />
          </Stack>
          {children.map(row)}
          {canWrite && <Picker label="Link child ticket" ticketId={ticketId} busy={saving} onError={onError}
            onSelect={(option) => void save(option.id, ticketId)} />}
          {onOpenRollup && children.length > 0 && (
            <Button variant="outlined" onClick={() => onOpenRollup(ticketId)}>View child rollup</Button>
          )}
        </>
      )}
      <Divider />
      <ConfirmDialog open={!!unlink} title={`Unlink #${unlink?.ticketNumber}?`} body="Both tickets will remain available."
        confirmLabel="Unlink" busy={saving} onCancel={() => setUnlink(null)}
        onConfirm={() => unlink && void save(parent ? ticketId : unlink.id, null)} />
    </Stack>
  );
}
