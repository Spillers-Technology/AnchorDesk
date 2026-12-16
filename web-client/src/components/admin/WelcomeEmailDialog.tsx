import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from "@mui/material";
import SendOutlined from "@mui/icons-material/SendOutlined";
import { welcomeEmail, type ManagedUser } from "../../api/client";
import { useIsPhone } from "../../theme/useIsPhone";
import { errText } from "./kit";

interface Props {
  user: ManagedUser;
  onClose: () => void;
  onSent: () => void;
}

export default function WelcomeEmailDialog({ user, onClose, onSent }: Props) {
  const isPhone = useIsPhone();
  const [subject, setSubject] = useState("Welcome to AnchorDesk");
  const [message, setMessage] = useState("Your account is ready. Open AnchorDesk to explore your dashboard and get to know your team’s ticket queue.");
  const [preview, setPreview] = useState<{ html: string; configured: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const email = user.email?.trim() ?? "";

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await welcomeEmail(user.id, {
        expectedEmail: email, mode: preview ? "send" : "preview", subject, message,
      });
      if ("html" in result) setPreview(result);
      else onSent();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open fullScreen={isPhone} fullWidth maxWidth="sm" onClose={busy ? undefined : onClose}>
      <DialogTitle>Send welcome email</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
            To <strong>{user.displayName || user.username}</strong> · {email}
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {preview ? (
            <>
              <Typography variant="subtitle1" sx={{ overflowWrap: "anywhere" }}>{subject}</Typography>
              {!preview.configured && <Alert severity="warning">Configure outgoing SMTP before sending.</Alert>}
              <iframe title="Welcome email preview" sandbox="" srcDoc={preview.html}
                style={{ width: "100%", border: 0, borderRadius: 10, height: "min(490px, 55dvh)" }} />
            </>
          ) : (
            <>
              <TextField label="Subject" value={subject} disabled={busy}
                onChange={(e) => setSubject(e.target.value)} slotProps={{ htmlInput: { maxLength: 160 } }} />
              <TextField label="Personal message" value={message} multiline minRows={5} maxRows={12} disabled={busy}
                onChange={(e) => setMessage(e.target.value)} slotProps={{ htmlInput: { maxLength: 3000 } }}
                helperText="We add their name and sign-in instructions. Keep passwords and private links out of this message." />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: "wrap" }}>
        <Button disabled={busy} onClick={onClose}>Cancel</Button>
        {preview && <Button disabled={busy} onClick={() => { setPreview(null); setError(""); }}>Edit</Button>}
        <Button variant="contained" disabled={busy || !subject.trim() || !message.trim() || preview?.configured === false}
          startIcon={preview ? <SendOutlined /> : undefined} onClick={() => void submit()}>
          {preview ? (busy ? "Sending…" : "Send email") : (busy ? "Loading…" : "Preview")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
