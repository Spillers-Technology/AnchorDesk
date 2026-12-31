import { useEffect, useState } from "react";
import { Alert, Box, Button, Chip, Divider, IconButton, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import DeleteOutlined from "@mui/icons-material/DeleteOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import * as api from "../api/client";
import type { Note } from "../interfaces";
import ConfirmDialog from "./admin/ConfirmDialog";
import { useTicketDraft } from "./TicketDrafts";

export function fmtMinutes(m: number) {
  const hours = Math.floor(m / 60);
  return hours ? [hours + "h", m % 60 ? m % 60 + "m" : ""].join(" ").trim() : m + "m";
}

function localInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

interface Props {
  ticketId: number;
  entries: Note[];
  canWrite: boolean;
  onChange: () => void;
  onDirty: (dirty: boolean) => void;
}

export default function TicketTime({ ticketId, entries, canWrite, onChange, onDirty }: Props) {
  const [editing, setEditing] = useState<Note | null>(null);
  const [removing, setRemoving] = useState<Note | null>(null);
  const [duration, setDuration] = useState("");
  const [range, setRange] = useState(false);
  const [start, setStart] = useState("");
  const [stop, setStop] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dirty = !!(editing || duration || note.trim() || start || stop);
  useTicketDraft(dirty);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const minutes = range
    ? Math.round((Date.parse(stop) - Date.parse(start)) / 60000)
    : Number(duration);
  const valid = Number.isSafeInteger(minutes) && minutes > 0;

  const reset = () => {
    setEditing(null);
    setDuration("");
    setNote("");
    setRange(false);
    setStart("");
    setStop("");
    setError("");
  };

  const edit = (entry: Note) => {
    setEditing(entry);
    setNote(entry.text);
    setDuration(String(entry.minutes ?? ""));
    setRange(!!(entry.timeStart && entry.timeStop));
    setStart(entry.timeStart ? localInput(new Date(entry.timeStart)) : "");
    setStop(entry.timeStop ? localInput(new Date(entry.timeStop)) : "");
    setError("");
    setMessage("");
  };

  const mutate = async (operation: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await operation();
      reset();
      setMessage(success);
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save time. Try again.");
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const submit = () => {
    if (!valid || !canWrite) return;
    const text = note.trim();
    const windowStart = range ? new Date(start).toISOString() : null;
    const windowStop = range ? new Date(stop).toISOString() : null;
    if (editing) {
      const content = !text || text === `Logged ${editing.minutes} min` ? `Logged ${minutes} min` : text;
      void mutate(() => api.updateNote(ticketId, Number(editing.id), {
        content, minutes, timeStart: windowStart, timeStop: windowStop,
      }), "Time entry updated");
    } else {
      void mutate(() => windowStart && windowStop
        ? api.logTicketTimeRange(ticketId, windowStart, windowStop, text)
        : api.logTicketTime(ticketId, minutes, text), `Logged ${fmtMinutes(minutes)}`);
    }
  };

  return (
    <Stack spacing={1.5}>
      {error && <Alert severity="error">{error}</Alert>}
      {message && !dirty && <Alert severity="success" role="status">{message}</Alert>}
      {canWrite && (
        <Stack component="form" spacing={1.5} onSubmit={(event) => { event.preventDefault(); submit(); }}>
          {editing && <Typography variant="subtitle2">Edit time entry · {editing.authorName}</Typography>}
          <ToggleButtonGroup fullWidth size="small" exclusive disabled={busy} value={range ? "range" : "duration"}
            onChange={(_, value) => {
              if (!value) return;
              setRange(value === "range");
              if (value === "range" && !start && !stop) {
                setStart(localInput(new Date(Date.now() - 30 * 60000)));
                setStop(localInput(new Date()));
              }
            }}>
            <ToggleButton value="duration">Duration</ToggleButton>
            <ToggleButton value="range">Start / Stop</ToggleButton>
          </ToggleButtonGroup>
          {range ? (
            <Stack spacing={1.5}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                <TextField fullWidth disabled={busy} label="Start" type="datetime-local" value={start}
                  onChange={(e) => setStart(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
                <TextField fullWidth disabled={busy} label="Stop" type="datetime-local" value={stop}
                  onChange={(e) => setStop(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
              </Stack>
              <Stack direction="row" sx={{ alignItems: "center" }}>
                <Button size="small" disabled={busy} onClick={() => setStop(localInput(new Date()))}>Stop now</Button>
                {!valid && <Typography variant="caption" color="error">Stop must be after start.</Typography>}
              </Stack>
            </Stack>
          ) : (
            <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
              <TextField disabled={busy} label="Minutes" type="number" value={duration}
                onChange={(e) => setDuration(e.target.value)} sx={{ width: 105 }}
                slotProps={{ htmlInput: { min: 1, step: 1 } }} />
              {[15, 30, 60, 120].map((preset) => (
                <Button size="small" key={preset} disabled={busy} aria-pressed={minutes === preset}
                  variant={minutes === preset ? "contained" : "outlined"}
                  sx={{ px: 1, minWidth: 44 }} onClick={() => setDuration(String(preset))}>
                  {fmtMinutes(preset)}
                </Button>
              ))}
            </Stack>
          )}
          <TextField disabled={busy} label="Work note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
            {dirty && <Button onClick={reset} disabled={busy}>Cancel</Button>}
            <Button type="submit" variant="contained" disabled={busy || !valid}>
              {editing ? "Save" : "Log"}{valid ? " " + fmtMinutes(minutes) : " time"}
            </Button>
          </Stack>
        </Stack>
      )}
      {entries.length > 0 && <Divider />}
      {[...entries].reverse().map((entry) => (
        <Stack key={entry.id} direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Chip label={fmtMinutes(entry.minutes ?? 0)} size="small" />
          <Box sx={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>
            <Typography variant="body2">{entry.text}</Typography>
            <Typography variant="caption" color="text.secondary">
              {entry.authorName} · {new Date(entry.timeStart ?? entry.dateCreated).toLocaleString()}
              {entry.timeStop && " – " + new Date(entry.timeStop).toLocaleString()}
            </Typography>
          </Box>
          {canWrite && !entry.locked && <>
            <IconButton aria-label="Edit time entry" disabled={busy || dirty} onClick={() => edit(entry)}><EditOutlined fontSize="small" /></IconButton>
            <IconButton aria-label="Delete time entry" disabled={busy || dirty} onClick={() => setRemoving(entry)}><DeleteOutlined fontSize="small" /></IconButton>
          </>}
        </Stack>
      ))}
      {!canWrite && !entries.length && <Typography variant="body2">No time logged.</Typography>}
      <ConfirmDialog open={!!removing} title={`Delete ${fmtMinutes(removing?.minutes ?? 0)}?`} body={removing?.text}
        busy={busy} onCancel={() => setRemoving(null)}
        onConfirm={() => removing && void mutate(() => api.deleteNote(ticketId, Number(removing.id)), "Time entry deleted")} />
    </Stack>
  );
}
