import { useEffect, useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, List, ListItem, ListItemButton, MenuItem, Paper, Stack, TextField, Typography,
} from "@mui/material";
import DevicesOutlined from "@mui/icons-material/DevicesOutlined";
import ChevronRight from "@mui/icons-material/ChevronRight";
import * as api from "../api/client";
import { externalReferencesForDevice } from "../deviceExternalRefs";
import { SYNC_PROVIDER_LABELS } from "../syncBadges";
import { useIsPhone } from "../theme/useIsPhone";
import { StatusChip } from "./TicketSignals";

type InventoryDevice = api.Device & { openPorts?: unknown };
interface DeviceDetails extends InventoryDevice {
  ticketLinks?: { ticket: { id: number; ticketNumber?: string | null; title: string; status: string } }[];
}

const deviceName = (device: api.Device) => device.displayName || device.hostname || device.ipAddress || `Device #${device.id}`;
const providerLabel = (provider: string) => SYNC_PROVIDER_LABELS[provider] ?? provider;

function devicePorts(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value
    .map((entry) => typeof entry === "number" ? entry : Number((entry as { port?: unknown })?.port))
    .filter((port) => Number.isInteger(port) && port > 0 && port <= 65535))].sort((a, b) => a - b);
}

export default function DeviceInventoryView({ initialCompany, onOpenTicket }: {
  initialCompany?: string;
  onOpenTicket: (ticketId: number) => void;
}) {
  const [devices, setDevices] = useState<InventoryDevice[]>([]);
  const [probes, setProbes] = useState<api.Probe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [group, setGroup] = useState(initialCompany ? `company:${initialCompany}` : "");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<InventoryDevice | null>(null);

  useEffect(() => {
    let active = true;
    api.listDevices({ pageSize: 500 })
      .then((rows) => { if (active) setDevices(rows); })
      .catch((reason) => { if (active) setError((reason as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    api.listProbes().then((rows) => { if (active) setProbes(rows); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const companies = [...new Set(devices.flatMap((row) => row.companyName ? [row.companyName] : []))].sort();
  if (initialCompany && !companies.includes(initialCompany)) companies.push(initialCompany);
  const needle = search.trim().toLowerCase();
  const filtered = devices.filter((device) =>
    (!group || group === `company:${device.companyName}` || group === `probe:${device.probeId}`)
    && (!needle || [deviceName(device), device.hostname, device.ipAddress, device.macAddress, device.assetTag, device.serialNumber]
      .some((value) => value?.toLowerCase().includes(needle))),
  );

  if (loading) return <CircularProgress aria-label="Loading devices" />;
  if (error) return <Alert severity="error">{error}</Alert>;

  return (
    <Stack spacing={2}>
      <Typography component="h1" variant="h5">Device inventory</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        <TextField size="small" label="Search devices" value={search} onChange={(event) => setSearch(event.target.value)} sx={{ flex: 1 }} />
        <TextField
          select size="small" label="Group" value={group}
          onChange={(event) => setGroup(event.target.value)}
          slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
          sx={{ minWidth: { sm: 220 } }}
        >
          <MenuItem value="">All devices</MenuItem>
          {companies.map((company) => <MenuItem key={company} value={`company:${company}`}>{company}</MenuItem>)}
          {probes.map((probe) => <MenuItem key={probe.id} value={`probe:${probe.id}`}>{probe.site ? `${probe.site} · ` : "Probe · "}{probe.name}</MenuItem>)}
        </TextField>
      </Stack>
      {filtered.length === 0 ? (
        <Alert severity="info">{devices.length ? "No devices match these filters." : "No devices in inventory."}</Alert>
      ) : (
        <Paper variant="outlined">
          <List disablePadding aria-label="Devices">
            {filtered.map((device, index) => (
              <ListItem key={device.id} disablePadding divider={index < filtered.length - 1}>
                <ListItemButton onClick={() => setSelected(device)} sx={{ gap: 1.5, py: 1.25 }}>
                  <DevicesOutlined fontSize="small" color="action" />
                  <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    <Typography variant="subtitle2">{deviceName(device)}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[device.companyName, device.ipAddress, providerLabel(device.source)].filter(Boolean).join(" · ")}
                    </Typography>
                  </Box>
                  <Chip label={device.status} size="small" color={device.status === "online" ? "success" : "default"} variant="outlined" />
                  <ChevronRight fontSize="small" color="action" />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        </Paper>
      )}
      {selected && (
        <DeviceDetailsDialog
          device={selected}
          onClose={() => setSelected(null)}
          onOpenTicket={(id) => { setSelected(null); onOpenTicket(id); }}
        />
      )}
    </Stack>
  );
}

function DeviceDetailsDialog({ device, onClose, onOpenTicket }: {
  device: InventoryDevice;
  onClose: () => void;
  onOpenTicket: (ticketId: number) => void;
}) {
  const isPhone = useIsPhone();
  const [details, setDetails] = useState<DeviceDetails | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.getDevice(device.id)
      .then((row) => { if (active) setDetails(row); })
      .catch((reason) => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [device.id]);

  const row = details ?? device;
  const references = externalReferencesForDevice(row);
  const ports = devicePorts(row.openPorts);
  const tickets = details?.ticketLinks?.map(({ ticket }) => ticket) ?? [];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" fullScreen={isPhone} aria-labelledby="inventory-device-title">
      <DialogTitle id="inventory-device-title" sx={{ overflowWrap: "anywhere" }}>{deviceName(row)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            <Chip size="small" label={row.status} />
            {row.companyName && <Chip size="small" label={row.companyName} />}
            <Chip size="small" variant="outlined" label={providerLabel(row.source)} />
          </Stack>
          {(row.ipAddress || row.macAddress || row.deviceType || row.vendor) && (
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {[row.ipAddress, row.macAddress, row.deviceType, row.vendor].filter(Boolean).join(" · ")}
            </Typography>
          )}
          {references.length > 0 && (
            <Box>
              <Typography variant="subtitle2" gutterBottom>External references</Typography>
              {references.map((ref) => (
                <Typography key={`${ref.provider}:${ref.externalId}`} variant="body2" sx={{ overflowWrap: "anywhere" }}>
                  {providerLabel(ref.provider)} · {ref.externalId}
                </Typography>
              ))}
            </Box>
          )}
          {ports.length > 0 && (
            <Box>
              <Typography variant="subtitle2" gutterBottom>Observed open ports</Typography>
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: "wrap" }}>
                {ports.map((port) => <Chip key={port} size="small" variant="outlined" label={port} />)}
              </Stack>
            </Box>
          )}
          <Divider />
          <Typography variant="subtitle2">Linked tickets</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {!details && !error && <CircularProgress size={20} aria-label="Loading linked tickets" />}
          {details && (tickets.length === 0 ? (
            <Typography variant="body2" color="text.secondary">No linked tickets.</Typography>
          ) : (
            <List disablePadding>
              {tickets.map((ticket) => (
                <ListItem key={ticket.id} disablePadding>
                  <ListItemButton onClick={() => onOpenTicket(ticket.id)} sx={{ gap: 1, px: 0 }}>
                    <StatusChip status={ticket.status} />
                    <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>#{ticket.ticketNumber ?? ticket.id} {ticket.title}</Typography>
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
