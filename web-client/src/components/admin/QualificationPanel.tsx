import { useState } from "react";
import { Alert, Button, FormControlLabel, Paper, Stack, Switch, TextField, Typography } from "@mui/material";
import * as api from "../../api/client";
import { useAdminToast, useAsync } from "./kit";

const choices = (text: string) => text.split(",").map(s => s.trim()).filter(Boolean);

export default function QualificationPanel({ policy, reload }: { policy: api.QualificationPolicy; reload: () => void }) {
  const [draft, setDraft] = useState(policy);
  const [itemText, setItemText] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useAdminToast();
  const report = useAsync(api.qualificationReport);
  const change = (index: number, patch: Partial<typeof draft.paths[number]>) =>
    setDraft(d => ({ ...d, paths: d.paths.map((p, i) => i === index ? { ...p, ...patch } : p) }));

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack gap={1.5}>
        <Typography variant="h6">Ticket classification</Typography>
        <Typography variant="body2">{policy.paths.length} category paths · {policy.requireOnResolve ? "Required at resolution" : "Optional at resolution"}</Typography>
        <Typography variant="body2" color="text.secondary">
          Route tickets in Automations with custom.ad_category and custom.ad_subcategory. Existing tickets keep previous values when options change.
        </Typography>
        {!editing ? <Button variant="outlined" onClick={() => { setDraft(policy); setItemText(policy.paths.map(p => p.items.join(", "))); setEditing(true); }}>Edit classification</Button> : (
          <form onSubmit={async e => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const next = {
              ...draft, types: choices(String(data.get("types"))), resolutions: choices(String(data.get("resolutions"))),
              paths: draft.paths.map((path, i) => ({ ...path, items: choices(itemText[i] ?? "") })),
            };
            setSaving(true);
            if (await toast.run(() => api.saveQualification(next), "Ticket classification updated")) {
              setEditing(false);
              reload();
            }
            setSaving(false);
          }}>
            <Stack gap={2}>
              <TextField size="small" name="types" required label="Ticket types" defaultValue={draft.types.join(", ")} helperText="Separate choices with commas" />
              <TextField size="small" name="resolutions" required label="Resolution codes" defaultValue={draft.resolutions.join(", ")} />
              <FormControlLabel label="Require category, subcategory and resolution code when resolving or closing local tickets"
                control={<Switch checked={draft.requireOnResolve} onChange={e => setDraft({ ...draft, requireOnResolve: e.target.checked })} />} />
              {draft.paths.map((row, i) => (
                <Stack key={i} direction={{ xs: "column", md: "row" }} gap={1}>
                  <TextField fullWidth size="small" required label="Category" value={row.category} onChange={e => change(i, { category: e.target.value })} />
                  <TextField fullWidth size="small" required label="Subcategory" value={row.subcategory} onChange={e => change(i, { subcategory: e.target.value })} />
                  <TextField fullWidth size="small" name={"items-" + i} label="Items (comma-separated)" value={itemText[i] ?? ""} onChange={e => { const next = [...itemText]; next[i] = e.target.value; setItemText(next); }} />
                  <Button color="error" disabled={draft.paths.length === 1} onClick={() => { setItemText(itemText.filter((_, n) => i !== n)); setDraft({ ...draft, paths: draft.paths.filter((_, n) => i !== n) }); }}>Remove</Button>
                </Stack>
              ))}
              <Button onClick={() => setDraft({ ...draft, paths: [...draft.paths, { category: "", subcategory: "", items: [] }] })}>Add path</Button>
              <Button type="submit" variant="contained" disabled={saving}>Save classification</Button>
              <Button disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
            </Stack>
          </form>
        )}
        <details>
          <summary>Ticket counts by classification and resolution</summary>
          {report.error && <Alert severity="error">{report.error}</Alert>}
          {report.data?.length === 0 && <Typography>No tickets yet</Typography>}
          {report.data?.map((row, i) => (
            <Stack key={i} direction="row" justifyContent="space-between" gap={1} sx={{ py: 1, overflowWrap: "anywhere" }}>
              <Typography variant="body2">{row.category ?? "Unclassified"} / {row.subcategory ?? "Unassigned"} · {row.resolution ?? "No code"}</Typography>
              <strong>{row.total}</strong>
            </Stack>
          ))}
        </details>
      </Stack>
    </Paper>
  );
}
