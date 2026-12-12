import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, CardContent, Stack, Typography } from "@mui/material";
import * as api from "../api/client";

export default function AttendedSupportCard({ ticketId, canRequest }: { ticketId: number; canRequest: boolean }) {
  const [handOffs, setHandOffs] = useState<api.AttendedSupportHandoff[]>([]);
  const [resumeUrl, setResumeUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    try {
      setHandOffs(await api.listAttendedSupport(ticketId));
    } catch {
      setError("Support status could not be loaded.");
    }
  }, [ticketId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const prepare = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const handoff = await api.prepareAttendedSupport(ticketId);
      setResumeUrl(handoff.resumeUrl);
      await refresh();
    } catch {
      setError("Could not prepare a screen-view session. Check your staff access and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!canRequest && !handOffs.length && !error) return null;

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent>
        <Stack spacing={1}>
          <Typography variant="subtitle2">Attended support</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {handOffs.map((item) => (
            <Typography key={item.id} variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {item.actor} · {item.statusUnavailable ? "Status unavailable" : item.state.replaceAll("_", " ")}
              {item.sessionId && <> · Session {item.sessionId}</>}
            </Typography>
          ))}
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            {canRequest && (resumeUrl ? (
              <Button size="small" variant="contained" href={resumeUrl} target="_blank" rel="noopener noreferrer" onClick={() => setResumeUrl(undefined)}>
                Continue in Flyw8t
              </Button>
            ) : (
              <Button size="small" variant="contained" onClick={() => void prepare()} disabled={busy}>
                Prepare screen view
              </Button>
            ))}
            {handOffs.length > 0 && <Button size="small" onClick={() => void refresh()}>Refresh status</Button>}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
