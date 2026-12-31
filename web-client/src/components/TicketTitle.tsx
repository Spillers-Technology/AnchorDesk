import { useState } from "react";
import { Alert, Box, ButtonBase, IconButton, Stack, TextField, Tooltip, Typography } from "@mui/material";
import Check from "@mui/icons-material/Check";
import Close from "@mui/icons-material/Close";
import EditOutlined from "@mui/icons-material/EditOutlined";
import { useTicketDraft } from "./TicketDrafts";

interface Props {
  title: string;
  onSave?: (title: string) => Promise<boolean>;
}

export default function TicketTitle({ title, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const trimmed = draft?.trim() ?? "";
  useTicketDraft(draft !== null && trimmed !== title);

  const label = (
    <Typography component="span" variant="h5" title={title}
      sx={{ fontWeight: 700, fontSize: { xs: 18, sm: 22 }, textAlign: "left", minWidth: 0, overflowWrap: "anywhere",
        display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: { xs: 3, sm: 2 }, overflow: "hidden" }}>
      {title || "(untitled)"}
    </Typography>
  );
  if (!onSave) return label;
  if (draft === null) {
    return (
      <ButtonBase aria-label="Edit title" title={title} onClick={() => { setFailed(false); setDraft(title); }}
        sx={{ maxWidth: "100%", minHeight: 40, borderRadius: 1, gap: 1, px: 0.5, ml: -0.5,
          "&:hover, &:focus-visible": { bgcolor: "rgba(255,255,255,0.16)" } }}>
        {label}
        <EditOutlined fontSize="small" sx={{ opacity: 0.85 }} />
      </ButtonBase>
    );
  }

  const save = async () => {
    if (!trimmed || saving) return;
    if (trimmed === title) { setDraft(null); return; }
    setSaving(true);
    setFailed(false);
    try {
      if (await onSave(trimmed)) setDraft(null);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box component="form" onSubmit={(event) => { event.preventDefault(); void save(); }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        if (!saving) setDraft(null);
      }}>
      <Stack direction="row" sx={{ bgcolor: "background.paper", borderRadius: 1, alignItems: "center" }}>
        <TextField autoFocus fullWidth size="small" value={draft} disabled={saving}
          onChange={(event) => { setDraft(event.target.value); setFailed(false); }}
          slotProps={{ htmlInput: { "aria-label": "Ticket title" } }}
          error={!trimmed || failed} />
        <Tooltip title="Save title">
          <span><IconButton type="submit" color="primary" aria-label="Save title" disabled={!trimmed || saving}><Check /></IconButton></span>
        </Tooltip>
        <IconButton aria-label="Cancel title edit" disabled={saving} onClick={() => setDraft(null)}><Close /></IconButton>
      </Stack>
      {(!trimmed || failed) && <Alert severity="error">{failed ? "Couldn’t save the title. Try again." : "Enter a title."}</Alert>}
    </Box>
  );
}
