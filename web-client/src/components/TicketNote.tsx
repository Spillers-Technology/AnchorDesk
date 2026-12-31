import { useEffect, useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, Stack, Typography } from "@mui/material";
import LockOutlined from "@mui/icons-material/LockOutlined";
import NorthEast from "@mui/icons-material/NorthEast";
import { isRichTextEmpty } from "../html";
import RichTextEditor from "./RichTextEditor";
import { useTicketDraft } from "./TicketDrafts";

interface Props {
  active: boolean;
  onDirty: (dirty: boolean) => void;
  onSave: (html: string, visible: boolean) => Promise<void>;
  onClose: () => void;
}

export default function TicketNote({ active, onDirty, onSave, onClose }: Props) {
  const [html, setHtml] = useState("");
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = !isRichTextEmpty(html);
  useTicketDraft(dirty);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => {
    if (!active && !dirty) setVisible(false);
  }, [active, dirty]);

  const reset = () => {
    setHtml("");
    setVisible(false);
    setError("");
    onClose();
  };

  const submit = async () => {
    if (saving || !dirty) return;
    setError("");
    setSaving(true);
    try {
      await onSave(html, visible);
      reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save note. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!active) return null;
  return (
    <Stack spacing={1.25} onKeyDown={(event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
        event.preventDefault();
        void submit();
      }
    }}>
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" useFlexGap sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <Typography variant="subtitle2" color={visible ? "warning.main" : "text.secondary"}
          sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          {visible ? <NorthEast fontSize="small" /> : <LockOutlined fontSize="small" />}
          {visible ? "Customer-visible note" : "Internal note"}
        </Typography>
        <FormControlLabel sx={{ mr: 0 }} control={<Checkbox size="small" checked={visible}
          disabled={saving} onChange={(event) => setVisible(event.target.checked)} />}
          label={<Typography variant="body2">Visible to customer</Typography>} />
      </Stack>
      <Box inert={saving} sx={{ bgcolor: "background.paper", "&:focus-within": { outline: "2px solid", outlineColor: "primary.main", borderRadius: 1 } }}>
        <RichTextEditor value={html} onChange={setHtml} minHeight={106} autoFocus />
      </Box>
      <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end", alignItems: "center" }}>
        <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1, display: { xs: "none", sm: "block" } }}>
          Ctrl / ⌘ + Enter to save
        </Typography>
        <Button size="small" disabled={saving} onClick={reset}>{dirty ? "Discard" : "Cancel"}</Button>
        <Button size="small" disabled={saving || !dirty} onClick={submit} variant="contained"
          color={visible ? "warning" : "primary"}>
          {saving ? "Saving…" : visible ? "Publish to customer" : "Save internal note"}
        </Button>
      </Stack>
    </Stack>
  );
}
