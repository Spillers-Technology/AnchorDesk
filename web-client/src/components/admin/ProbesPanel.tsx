import { Button, Stack, Typography } from "@mui/material";
import RouterOutlined from "@mui/icons-material/RouterOutlined";
import OpenInNew from "@mui/icons-material/OpenInNew";
import SyncOutlined from "@mui/icons-material/SyncOutlined";
import * as api from "../../api/client";
import { AdminPage, PanelError, PanelLoading, SectionCard, StatusChip, When, useAdminToast, useAsync } from "./kit";

export default function ProbesPanel() {
  const status = useAsync(() => api.getNetvizStatus());
  const probes = useAsync(() => api.listProbes());
  const toast = useAdminToast();
  const result = status.data?.lastRun;
  const sync = async () => {
    await toast.run(async () => {
      const finished = await api.syncNetviz();
      if (finished.errors.length) throw new Error(finished.errors[0]);
    }, "NetViz inventory synced");
    status.reload();
    probes.reload();
  };
  return (
    <AdminPage
      icon={RouterOutlined}
      title="NetViz inventory"
      subtitle="Register probes and assign devices in NetViz. AnchorDesk imports the resulting inventory."
      actions={
        <>
          {status.data?.consoleUrl && (
            <Button href={status.data.consoleUrl} target="_blank" rel="noreferrer" endIcon={<OpenInNew />}>Open NetViz</Button>
          )}
          {status.data?.configured && <Button variant="contained" startIcon={<SyncOutlined />} onClick={() => void sync()}>Sync now</Button>}
        </>
      }
    >
      {status.error && <PanelError message={status.error} onRetry={status.reload} />}
      {status.data && !status.data.configured && (
        <Typography color="text.secondary">
          Configure the NetViz server URL and inventory key to enable automatic inventory sync.
        </Typography>
      )}
      {result && (
        <SectionCard title="Last sync">
          <Typography variant="body2">
            <When iso={result.completedAt} /> · {result.probes} probes · {result.devices} devices
          </Typography>
          {result.errors.map((error, i) => <Typography key={i} variant="body2" color="error">{error}</Typography>)}
        </SectionCard>
      )}
      {probes.loading && !probes.data && <PanelLoading />}
      {probes.error && <PanelError message={probes.error} onRetry={probes.reload} />}
      {probes.data && (
        <SectionCard title="Reporting probes">
          <Stack spacing={1.5}>
            {probes.data.length === 0 && <Typography color="text.secondary">No probes have synced.</Typography>}
            {probes.data.map((probe) => (
              <Stack key={probe.id} direction="row" spacing={1.5} sx={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <Stack sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  <Typography variant="subtitle2">{probe.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {[probe.netvizId ? probe.site : "Legacy direct reporting", probe.companyName, probe.cidr].filter(Boolean).join(" · ")}
                  </Typography>
                </Stack>
                <StatusChip tone={probe.status === "online" ? "success" : "neutral"} label={probe.status} />
              </Stack>
            ))}
          </Stack>
        </SectionCard>
      )}
    </AdminPage>
  );
}
