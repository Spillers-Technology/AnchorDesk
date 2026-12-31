import { useRef, useState } from "react";
import { Alert, Box, Button, IconButton, Stack, Typography } from "@mui/material";
import DeleteOutlined from "@mui/icons-material/DeleteOutlined";
import DownloadOutlined from "@mui/icons-material/DownloadOutlined";
import UploadFileOutlined from "@mui/icons-material/UploadFileOutlined";
import * as api from "../api/client";
import ConfirmDialog from "./admin/ConfirmDialog";
import { useTicketDraft } from "./TicketDrafts";

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

interface Props {
  ticketId: number;
  attachments: api.Attachment[];
  canWrite: boolean;
  onChange: () => void;
}

export default function TicketFiles({ ticketId, attachments, canWrite, onChange }: Props) {
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [removing, setRemoving] = useState<api.Attachment | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useTicketDraft(busy);

  const upload = async (files: File[]) => {
    if (!canWrite || !files.length || busy) return;
    setError("");
    setProgress("Uploading…");
    setBusy(true);
    try {
      await api.uploadAttachments(ticketId, files, setProgress);
      setProgress(files.length === 1 ? "File uploaded" : `${files.length} files uploaded`);
    } catch (cause) {
      setProgress("");
      setError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      // A multi-file upload can partially succeed.
      onChange();
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!canWrite || !removing || busy) return;
    setBusy(true);
    setProgress("");
    setError("");
    try {
      await api.deleteAttachment(removing.id);
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t delete file.");
    } finally {
      setRemoving(null);
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      {canWrite && (
        <Box
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); void upload(Array.from(e.dataTransfer.files)); }}>
          <Button variant="outlined" fullWidth disabled={busy} startIcon={<UploadFileOutlined />}
            sx={{ borderStyle: "dashed", py: 2, bgcolor: dragOver ? "action.selected" : "transparent" }}
            onClick={() => input.current?.click()}>
            Choose files or drop here
          </Button>
          <input ref={input} type="file" aria-label="Upload files" multiple hidden
            onChange={(event) => {
              void upload(Array.from(event.target.files ?? []));
              event.target.value = "";
            }} />
        </Box>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {progress && <Typography role="status" variant="body2" sx={{ overflowWrap: "anywhere" }}>{progress}</Typography>}
      {!attachments.length && !busy && <Typography color="text.secondary" variant="body2">No attachments yet.</Typography>}
      {attachments.map((file) => (
        <Stack key={file.id} direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Button href={api.attachmentDownloadUrl(file.id)} target="_blank" rel="noopener"
            sx={{ minWidth: 0, flexGrow: 1, justifyContent: "flex-start", textAlign: "left", px: 1, overflowWrap: "anywhere" }}
            startIcon={<DownloadOutlined />}>
            {file.filename}
          </Button>
          <Typography color="text.secondary" variant="caption" sx={{ whiteSpace: "nowrap" }}>{fmtBytes(file.size)}</Typography>
          {canWrite && <IconButton aria-label={`Delete ${file.filename}`} disabled={busy} onClick={() => setRemoving(file)}>
            <DeleteOutlined fontSize="small" />
          </IconButton>}
        </Stack>
      ))}
      <ConfirmDialog open={!!removing} title="Delete attachment?" body={removing?.filename}
        busy={busy} onConfirm={() => void remove()} onCancel={() => setRemoving(null)} />
    </Stack>
  );
}
