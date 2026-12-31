// ./components/TicketDialog.tsx
import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogActions,
  Typography,
  IconButton,
  Button,
  Box,
  Chip,
  Stack,
  Grid,
  Card,
  CardContent,
  Select,
  MenuItem,
  TextField,
  Alert,
  Tooltip,
  Autocomplete,
  Divider,
  Checkbox,
  FormControlLabel,
  CircularProgress,
} from "@mui/material";
import { Close, Save as SaveIcon, Undo as UndoIcon } from "@mui/icons-material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlined";
import EditIcon from "@mui/icons-material/Edit";
import ComputerIcon from "@mui/icons-material/Computer";
import TerminalIcon from "@mui/icons-material/Terminal";
import BusinessIcon from "@mui/icons-material/Business";
import CalendarTodayIcon from "@mui/icons-material/CalendarToday";
import SyncIcon from "@mui/icons-material/Sync";
import DownloadIcon from "@mui/icons-material/Download";
import HistoryIcon from "@mui/icons-material/History";
import TicketHierarchy from "./TicketHierarchy";
import MergeIcon from "@mui/icons-material/Merge";
import { Ticket, Note } from "../interfaces";
import NotesSection from "./NotesSection";
import ChecklistSection from "./ChecklistSection";
import RichTextEditor from "./RichTextEditor";
import ProjectPicker from "./ProjectPicker";
import { isRichDescription, renderTicketDescription } from "../ticketDescription";
import HtmlContent from "./HtmlContent";
import AttendedSupportCard from "./AttendedSupportCard";
import RunScriptDialog from "./RunScriptDialog";
import SlaChip from "./SlaChip";
import SyncBadges from "./SyncBadges";
import SyncScopeBar from "./SyncScopeBar";
import { SYNC_PROVIDER_LABELS } from "../syncBadges";
import * as api from "../api/client";
import { TICKET_STATUSES, TICKET_PRIORITIES } from "../ticketVocab";
import { PrioritySignal, StatusSignal } from "./TicketSignals";
import { htmlToPlainText, isRichTextEmpty, sanitizeHtml } from "../html";
import { useIsPhone } from "../theme/useIsPhone";
import TicketHistory from "./TicketHistory";
import MergeTicketDialog from "./MergeTicketDialog";
import ConfirmDialog from "./admin/ConfirmDialog";
import TicketWorkspace from "./TicketWorkspace";
import TicketTitle from "./TicketTitle";
import { TicketDrafts, useTicketDraft, useTicketExit } from "./TicketDrafts";
import { useTicketActivity } from "./useTicketActivity";

interface TicketDialogProps {
  ticket: Ticket;
  open: boolean;
  onClose: () => void;
  projects?: api.Project[];
  currentUser: any;
  /** Called after a successful edit so the parent list reflects the change. */
  onUpdated?: (field?: string) => void;
  /** Opens another ticket without leaving the ticket cockpit. */
  onOpenTicket?: (ticketId: number) => void;
  onOpenRollup?: (parentId: number) => void;
}

/** Prefill payload for the email composer (set when replying to a message). */
interface ComposePrefill {
  to?: string;
  subject?: string;
}

const OpenTicket: React.FC<TicketDialogProps> = ({
  ticket,
  open,
  onClose,
  projects = [],
  currentUser,
  onUpdated,
  onOpenTicket,
  onOpenRollup,
}) => {
  const isPhone = useIsPhone();
  const { drafts, leave, confirmation } = useTicketExit();
  const activity = useTicketActivity(open ? ticket.localId : undefined, !currentUser?.hostedWorkspace);
  const close = () => leave(onClose);
  const openRelated = onOpenTicket && ((id: number) => leave(() => onOpenTicket(id)));
  const openRollup = onOpenRollup && ((id: number) => leave(() => onOpenRollup(id)));
  const [title, setTitle] = useState(ticket.ticketTitle);
  const [priority, setPriority] = useState(ticket.priority);
  const [companyName, setCompanyName] = useState(ticket.company.CompanyName);
  const [status, setStatus] = useState(ticket.status);
  const [sortAscending, setSortAscending] = useState(false);
  const [devices, setDevices] = useState<any[]>([]);
  const [scriptDevice, setScriptDevice] = useState<any | null>(null);
  const [full, setFull] = useState<Record<string, any> | null>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [mailConfigured, setMailConfigured] = useState(false);
  const [compose, setCompose] = useState<ComposePrefill | null>(null);
  const [assignees, setAssignees] = useState<api.Assignee[]>([]);
  const [assigneeId, setAssigneeId] = useState<number | "">("");
  const [teams, setTeams] = useState<api.Team[]>([]);
  const [teamId, setTeamId] = useState<number | "">("");
  const [dueAt, setDueAt] = useState("");
  const [customFieldDefs, setCustomFieldDefs] = useState<api.CustomFieldDef[]>([]);
  const [customValues, setCustomValues] = useState<Record<string, unknown>>({});
  const [allDevices, setAllDevices] = useState<any[]>([]);
  const [addDevice, setAddDevice] = useState<any | null>(null);
  const [showAllDevices, setShowAllDevices] = useState(false);
  const [companies, setCompanies] = useState<api.Company[]>([]);
  const [company, setCompany] = useState<api.Company | null>(null);
  const [contacts, setContacts] = useState<api.Contact[]>([]);
  const [contactId, setContactId] = useState<number | "">("");
  const [fileError, setFileError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const filesRequest = React.useRef(0);
  const [attachments, setAttachments] = useState<api.Attachment[]>([]);
  const [allLabels, setAllLabels] = useState<api.Label[]>([]);
  const [liveDevices, setLiveDevices] = useState<
    Record<string, { loading: boolean; data?: api.RmmLiveData; error?: string }>
  >({});
  const [showHistory, setShowHistory] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [confirmUnmerge, setConfirmUnmerge] = useState(false);
  const [unmerging, setUnmerging] = useState(false);
  const [relationError, setRelationError] = useState("");
  const [mergedInto, setMergedInto] = useState<api.MergeTicketSummary | null>(null);

  const reloadAttachments = useCallback(() => {
    if (ticket.localId == null) return;
    const request = ++filesRequest.current;
    api.listAttachments(ticket.localId).then((files) => {
      if (request !== filesRequest.current) return;
      setAttachments(files);
      setFileError(false);
    }).catch(() => { if (request === filesRequest.current) setFileError(true); });
  }, [ticket.localId]);

  const reloadFull = useCallback(() => {
    if (ticket.localId == null) return;
    api.getTicket(ticket.localId).then((t) => {
      const next = t as Record<string, any>;
      setFull(next);
      setCustomValues(
        next.customFields && typeof next.customFields === "object" && !Array.isArray(next.customFields)
          ? next.customFields
          : {}
      );
    }).catch(() => setLoadError(true));
  }, [ticket.localId]);

  const effectiveMergedIntoId =
    full && Object.prototype.hasOwnProperty.call(full, "mergedIntoId")
      ? (full.mergedIntoId == null ? null : Number(full.mergedIntoId))
      : (ticket.mergedIntoId ?? null);

  useEffect(() => {
    if (!open || effectiveMergedIntoId == null) {
      setMergedInto(null);
      return;
    }
    let active = true;
    api.getTicket(effectiveMergedIntoId)
      .then((value) => {
        if (!active || !value || typeof value !== "object") return;
        const row = value as Record<string, unknown>;
        setMergedInto({
          id: Number(row.id),
          ticketNumber: String(row.ticketNumber ?? row.id),
          title: String(row.title ?? ""),
        });
      })
      .catch(() => {
        if (active) setMergedInto(null);
      });
    return () => {
      active = false;
    };
  }, [effectiveMergedIntoId, open]);

  // Two-way sync: reconcile now, or resolve a held conflict by picking a side.
  const [syncing, setSyncing] = useState(false);
  const doSyncNow = async () => {
    if (ticket.localId == null) return;
    setSyncing(true);
    try {
      await api.syncTicket(ticket.localId);
      reloadFull();
      void activity.refresh();
      onUpdated?.("sync");
    } catch {
      /* surfaced via the badge on next reload */
    } finally {
      setSyncing(false);
    }
  };
  const doResolveConflict = async (resolution: "local" | "remote") => {
    if (ticket.localId == null) return;
    setSyncing(true);
    try {
      await api.resolveTicketConflict(ticket.localId, resolution);
      reloadFull();
      void activity.refresh();
      onUpdated?.("sync");
    } catch {
      /* surfaced via the badge on next reload */
    } finally {
      setSyncing(false);
    }
  };

  const addLabel = async (labelId: number) => {
    if (ticket.localId == null) return;
    await api.tagTicket(ticket.localId, labelId).then(() => { reloadFull(); onUpdated?.("labels"); }).catch(() => setSaveState("error"));
  };
  const removeLabel = async (labelId: number) => {
    if (ticket.localId == null) return;
    await api.untagTicket(ticket.localId, labelId).then(() => { reloadFull(); onUpdated?.("labels"); }).catch(() => setSaveState("error"));
  };

  const loadDeviceLive = useCallback(async (deviceId: number, provider?: string) => {
    const key = `${deviceId}:${provider ?? "primary"}`;
    setLiveDevices((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const data = await api.getDeviceLive(deviceId, provider);
      setLiveDevices((prev) => ({ ...prev, [key]: { loading: false, data } }));
    } catch (err) {
      setLiveDevices((prev) => ({
        ...prev,
        [key]: { loading: false, error: (err as Error).message },
      }));
    }
  }, []);

  const reloadDevices = useCallback(() => {
    if (ticket.localId == null) return;
    api.listTicketDevices(ticket.localId).then((d) => {
      const next = d as any[];
      setDevices(next);
      setLiveDevices({});
      next.forEach((device) => {
        rmmExternalRefs(device).forEach((ref) => loadDeviceLive(device.id, ref.provider));
      });
    }).catch(() => {
      setDevices([]);
      setLiveDevices({});
    });
  }, [ticket.localId, loadDeviceLive]);

  // Load the cockpit: full ticket record, linked devices, script jobs, mail,
  // assignable users, and the device pool for linking.
  useEffect(() => {
    if (!open || ticket.localId == null) return;
    setLoadError(false);
    setFull(null);
    setTitle(ticket.ticketTitle);
    setPriority(ticket.priority);
    setCompanyName(ticket.company.CompanyName);
    setStatus(ticket.status);
    setShowHistory(false);
    setMergeOpen(false);
    setConfirmUnmerge(false);
    setRelationError("");
    setMergedInto(null);
    const id = ticket.localId;
    api.getTicket(id).then((t) => {
      const tt = t as any;
      setFull(tt);
      setTitle(String(tt.title ?? ticket.ticketTitle));
      setPriority(String(tt.priority ?? ticket.priority));
      setCompanyName(String(tt.companyName ?? tt.company?.name ?? ticket.company.CompanyName));
      setStatus(String(tt.status ?? ticket.status));
      setAssigneeId((tt.assigneeId as number) ?? "");
      setTeamId((tt.teamId as number) ?? "");
      setDueAt(toDateTimeLocal(tt.dueAt));
      setCustomValues(
        tt.customFields && typeof tt.customFields === "object" && !Array.isArray(tt.customFields)
          ? tt.customFields
          : {}
      );
      setCompany(tt.company ?? null);
      setContactId((tt.contactId as number) ?? "");

    }).catch(() => setLoadError(true));
    if (!currentUser?.hostedWorkspace) {
      reloadDevices();
      api.listTicketScriptJobs(id).then((j) => setJobs(j as any[])).catch(() => setJobs([]));
      api.getMailStatus().then((m) => setMailConfigured(m.configured)).catch(() => setMailConfigured(false));
      api.listDevices({ pageSize: 500 }).then((d) => setAllDevices(d as any[])).catch(() => setAllDevices([]));
    }
    reloadAttachments();
    api.listLabels().then(setAllLabels).catch(() => setAllLabels([]));
    api.listAssignees().then(setAssignees).catch(() => setAssignees([]));
    api.listTeams().then(setTeams).catch(() => setTeams([]));
    api.listCustomFields().then(setCustomFieldDefs).catch(() => setCustomFieldDefs([]));
    api.listCompanies().then(setCompanies).catch(() => setCompanies([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ticket.localId, retry]);

  useEffect(() => {
    let active = true;
    setContacts([]);
    if (company) api.getCompany(company.id)
      .then((result) => { if (active) setContacts(result.contacts ?? []); })
      .catch(() => { if (active) setContacts([]); });
    return () => { active = false; };
  }, [company]);

  // Commit the company before changing contacts or the default email recipient.
  const pickCompany = async (value: api.Company | string | null) => {
    let c: api.Company | null = null;
    if (typeof value === "string") {
      const name = value.trim();
      if (!name) return;
      c = companies.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? (await api.createCompany({ name }).catch(() => null));
      if (!c) { setSaveState("error"); return; }
      if (!companies.some((x) => x.id === c!.id)) setCompanies((prev) => [...prev, c!].sort((a, b) => a.name.localeCompare(b.name)));
    } else {
      c = value;
    }
    if (c?.id === company?.id && (c || !companyName)) return;
    if (!await persist({ companyId: c?.id ?? null, contactId: null })) return;
    setContacts([]);
    setCompany(c);
    setContactId("");
    setCompanyName(c?.name ?? "");
  };

  const pickContact = async (id: number | "") => {
    if (await persist({ contactId: id === "" ? null : id })) setContactId(id);
  };

  const selectedContact = contacts.find((c) => c.id === contactId) ?? null;
  const defaultRecipient = selectedContact?.email
    ?? contacts.find((contact) => contact.isPrimary && contact.email)?.email
    ?? contacts.find((contact) => contact.email)?.email
    ?? "";

  // Unified pick-or-create for the contact field, mirroring pickCompany: a chosen
  // Contact links it, a free-typed name matches an existing contact (case-
  // insensitive) or creates one on the company, and null clears the selection.
  const pickContactValue = async (value: api.Contact | string | null) => {
    if (value == null) {
      pickContact("");
      return;
    }
    if (typeof value !== "string") {
      pickContact(value.id);
      return;
    }
    const name = value.trim();
    if (!name || !company) return;
    const existing = contacts.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      pickContact(existing.id);
      return;
    }
    const c = await api.createContact(company.id, { name }).catch(() => null);
    if (c) {
      const full = await api.getCompany(company.id).catch(() => null);
      setContacts(full?.contacts ?? [...contacts, c]);
      void pickContact(c.id);
    } else setSaveState("error");
  };

  const saveAssignee = async (id: number | "") => {
    const u = assignees.find((a) => a.id === id);
    if (await persist({ assigneeId: id === "" ? null : id, assignee: u ? (u.displayName || u.username) : null })) setAssigneeId(id);
  };

  const saveTeam = async (id: number | "") => {
    if (await persist({ teamId: id === "" ? null : id })) setTeamId(id);
  };

  const saveDueAt = async (value: string) => {
    if (value && Number.isNaN(new Date(value).getTime())) return;
    const ok = await persist({ dueAt: value ? new Date(value).toISOString() : null });
    if (!ok) setDueAt(toDateTimeLocal(full?.dueAt));
  };

  const saveCustomField = async (def: api.CustomFieldDef, value: unknown) => {
    let normalized = value;
    if (def.type === "number" && value !== "" && value != null) normalized = Number(value);
    if (value === "" || value === undefined) normalized = null;
    if (normalized === (full?.customFields?.[def.key] ?? null)) return;
    const ok = await persist({ customFields: { [def.key]: normalized } });
    if (!ok) setCustomValues((values) => ({ ...values, [def.key]: full?.customFields?.[def.key] }));
  };

  const linkDevice = async () => {
    if (ticket.localId == null || !addDevice) return;
    try { await api.linkDevice(ticket.localId, addDevice.id); setAddDevice(null); reloadDevices(); }
    catch (err) { console.error("link device failed", err); }
  };
  const unlinkDevice = async (deviceId: number) => {
    if (ticket.localId == null) return;
    try { await api.unlinkDevice(ticket.localId, deviceId); reloadDevices(); }
    catch (err) { console.error("unlink device failed", err); }
  };

  // Devices available to link. When the ticket has a company, scope the picker to
  // that company's hardware so another company's devices can't be mis-associated.
  // Unassigned devices (no company) stay visible — they're ambiguous, not wrong —
  // and "Show all companies" is an escape hatch so the user is never boxed in.
  const ticketCompanyId = (full?.companyId as number | null | undefined) ?? null;
  const linkableDevices = useMemo(() => {
    const unlinked = allDevices.filter((d) => !devices.some((ld) => ld.id === d.id));
    if (showAllDevices || ticketCompanyId == null) return unlinked;
    return unlinked.filter((d) => d.companyId == null || d.companyId === ticketCompanyId);
  }, [allDevices, devices, showAllDevices, ticketCompanyId]);
  const hiddenByCompany =
    ticketCompanyId != null && !showAllDevices
      ? allDevices.filter(
          (d) => !devices.some((ld) => ld.id === d.id) && d.companyId != null && d.companyId !== ticketCompanyId
        ).length
      : 0;

  const [projectSaving, setProjectSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const persist = useCallback(async (data: Record<string, unknown>): Promise<boolean> => {
    if (ticket.localId == null) return false;
    setSaveState("saving");
    try {
      const updated = await api.updateTicket(ticket.localId, data);
      const returned = updated && typeof updated === "object" ? (updated as Record<string, unknown>) : data;
      setFull((prev) => (prev ? { ...prev, ...returned } : prev));
      onUpdated?.(Object.keys(data)[0]);
      setSaveState("saved");
      // Fade the "Saved" confirmation back to idle so edits stay unobtrusive.
      setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 1500);
      return true;
    } catch (err) {
      console.error("Failed to save ticket edit:", err);
      setSaveState("error");
      return false;
    }
  }, [ticket.localId, onUpdated]);

  const handleStatus = async (s: string) => {
    const previous = status;
    setStatus(s);
    const ok = await persist({ status: s });
    if (!ok) setStatus(previous);
  };
  const handlePriority = async (p: string) => {
    const previous = priority;
    setPriority(p);
    const ok = await persist({ priority: p });
    if (!ok) setPriority(previous);
  };
  const canEditNote = (note: Note) => note.type === "note" && !note.locked && !!currentUser?.canWrite;

  const createTicketNote = async (html: string, visibleToCustomer: boolean) => {
    if (ticket.localId == null) return;
    await api.createNote(ticket.localId, {
      content: htmlToPlainText(html) || "Note",
      htmlContent: html,
      noteType: "note",
      visibility: visibleToCustomer ? "public" : "internal",
    });
    void activity.refresh();
    setShowHistory(false);
    setSortAscending(false);
  };

  const editTicketNote = async (note: Note, html: string) => {
    if (ticket.localId == null) return;
    if (!canEditNote(note)) return;
    await api.updateNote(ticket.localId, Number(note.id), {
      content: htmlToPlainText(html) || "Note",
      htmlContent: html,
    });
    void activity.refresh();
  };

  const source = String(full?.source ?? "local");
  const externalProvider = full?.externalProvider as string | undefined;
  const created = full?.createdAt ? new Date(full.createdAt).toLocaleString() : ticket.dateEntered;
  const description = full?.description ?? ticket.ticketSummary;
  const project = full
    ? (full.project?.id === full.projectId ? full.project : projects.find((option) => option.id === full.projectId))
    : ticket.project && { ...ticket.project, archived: false };
  const contract = full?.contract?.id === full?.contractId
    ? full?.contract
    : projects.find((option) => option.contract?.id === full?.contractId)?.contract;
  const responseDueAt = full ? full.responseDueAt : ticket.responseDueAt;
  const resolutionDueAt = full ? full.dueAt ?? full.resolutionDueAt : ticket.dueAt ?? ticket.resolutionDueAt;
  const formatDeadline = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
  const hasIntegrations = source !== "local" || devices.length > 0 || jobs.length > 0;
  const relationParent = full?.parent ?? null;
  const relationChildren = Array.isArray(full?.children) ? full.children : [];
  const canWrite = !!currentUser?.canWrite && ticket.localId != null;
  const canMutate = canWrite && !!full;
  const fieldDisabled = !canMutate || saveState === "saving";

  const showScopeWarning = full?.syncState === "detached" || !!full?.syncScopePinned;
  const scope = !currentUser?.hostedWorkspace && full && ticket.localId != null && effectiveMergedIntoId == null && (
    <SyncScopeBar
      ticketId={ticket.localId}
      ticket={full}
      canMutate={canMutate}
      onChanged={() => { reloadFull(); void activity.refresh(); onUpdated?.("sync"); }}
    />
  );

  const handleMerged = (updated: api.RelatedTicketRecord, target: api.MergeTicketSummary) => {
    setFull((current) => (current ? { ...current, ...updated } : updated));
    setMergedInto(target);
    setMergeOpen(false);
    void activity.refresh();
    reloadAttachments();
    onUpdated?.("merge");
  };

  const unmerge = async () => {
    if (ticket.localId == null) return;
    setUnmerging(true);
    setRelationError("");
    try {
      const updated = await api.unmergeTicket(ticket.localId);
      setFull((current) => (current ? { ...current, ...updated } : updated));
      setMergedInto(null);
      setConfirmUnmerge(false);
      void activity.refresh();
      reloadAttachments();
      onUpdated?.("unmerge");
    } catch (error) {
      setRelationError(apiErrorMessage(error));
      setConfirmUnmerge(false);
    } finally {
      setUnmerging(false);
    }
  };

  return (
    <TicketDrafts value={drafts}>
    <Dialog open={open} onClose={close} fullWidth maxWidth="lg" fullScreen={isPhone}
      aria-label={`Ticket #${ticket.ticketnumber} · ${title}`}
      slotProps={{ paper: { sx: { height: "100%", minHeight: 0 } } }}>
      {confirmation}
      {/* Header band */}
      <Box sx={(theme) => ({ background: `linear-gradient(135deg, ${theme.palette.primary.dark} 0%, ${theme.palette.primary.main} 58%, ${theme.palette.secondary.main} 100%)`, color: theme.palette.primary.contrastText, px: { xs: 1.5, md: 2.5 }, py: 1.25, maxHeight: "38%", overflowY: "auto", flexShrink: 0 })}>
        <Stack
          direction="row"
          sx={{
            alignItems: "flex-start",
            justifyContent: "space-between",
            position: "relative"
          }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            {/* Wraps: on phones the ticket number, provenance, sync state and SLA
                chips don't fit one line and would otherwise run under the icons. */}
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              sx={{
                alignItems: "center",
                flexWrap: "wrap",
                pr: { xs: 11, sm: 0 },
                "& .MuiChip-outlined": { bgcolor: "background.paper" },
                rowGap: 0.75,
                mb: 0.5
              }}>
              <Chip size="small" label={`#${ticket.ticketnumber}`} sx={{ bgcolor: "rgba(255,255,255,0.2)", color: "inherit", fontWeight: 700 }} />
              <SyncBadges
                ticket={{
                  source,
                  externalProvider,
                  externalId: full?.externalId ? String(full.externalId) : ticket.externalId,
                  syncState: full?.syncState ?? undefined,
                }}
                header
              />
              <SlaChip
                responseDueAt={full?.responseDueAt}
                resolutionDueAt={full?.resolutionDueAt}
                dueAt={full?.dueAt}
                firstRespondedAt={full?.firstRespondedAt}
                status={status}
              />
            </Stack>
            <TicketTitle title={title} onSave={canMutate ? async (value) => {
              const ok = await persist({ title: value });
              if (ok) setTitle(value);
              return ok;
            } : undefined} />
            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Typography variant="body2" sx={{ opacity: 0.9, overflowWrap: "anywhere" }}>{companyName || "No company"}</Typography>
              {(full?.labels ?? []).map((tl: any) => (
                <Chip key={tl.label.id} size="small" label={tl.label.name}
                  sx={{ bgcolor: tl.label.color, color: "#fff", height: 20 }} />
              ))}
            </Stack>
          </Box>
          <Stack direction="row" spacing={1} sx={{
            alignItems: "center", position: { xs: "absolute", sm: "static" }, top: -6, right: -4
          }}>
            <Box role="status" sx={{ display: { xs: "none", sm: "block" } }}><SaveStatus state={saveState} /></Box>
            {ticket.localId != null && (
              <Tooltip title="Download ticket (printable)">
                <IconButton sx={{ color: "inherit" }} onClick={() => window.open(api.ticketExportUrl(ticket.localId!), "_blank")}>
                  <DownloadIcon />
                </IconButton>
              </Tooltip>
            )}
            <IconButton aria-label="Close ticket" onClick={close} sx={{ color: "inherit" }}><Close /></IconButton>
          </Stack>
        </Stack>
      </Box>
      {loadError && (
        <Alert severity="error" action={<Button onClick={() => setRetry((value) => value + 1)}>Retry</Button>}>
          Couldn’t load ticket details.
        </Alert>
      )}
      {saveState === "error" && <Alert severity="error" onClose={() => setSaveState("idle")}>Couldn’t save ticket changes.</Alert>}
      <TicketWorkspace
        ticketId={ticket.localId}
        canWrite={canWrite}
        mailConfigured={mailConfigured}
        activity={activity}
        attachments={attachments}
        filesError={fileError && <Alert severity="error" action={<Button onClick={reloadAttachments}>Retry</Button>}>Couldn’t load attachments.</Alert>}
        onSaveNote={createTicketNote}
        onTimeChanged={() => { void activity.refresh(); onUpdated?.("time"); }}
        onFilesChanged={reloadAttachments}
        onEmail={() => setCompose({ to: defaultRecipient })}
        linkedCount={relationChildren.length + (relationParent ? 1 : 0)}
        hierarchy={
          <>
            {relationError && <Alert severity="error" sx={{ mb: 2 }}>{relationError}</Alert>}
            {ticket.localId != null && effectiveMergedIntoId == null && (
              <TicketHierarchy
                ticketId={ticket.localId}
                parent={relationParent}
                children={relationChildren}
                canWrite={canMutate}
                onOpenTicket={openRelated}
                onOpenRollup={openRollup}
                onChanged={() => {
                  reloadFull();
                  onUpdated?.("parentId");
                }}
                onError={setRelationError}
              />
            )}
            {ticket.localId != null && effectiveMergedIntoId == null && canMutate && (
              <Button color="warning" startIcon={<MergeIcon />} onClick={() => setMergeOpen(true)}>
                Merge
              </Button>
            )}
            {effectiveMergedIntoId != null && <Typography variant="body2">Merged into #{mergedInto?.ticketNumber ?? effectiveMergedIntoId}</Typography>}
          </>
        }
        checklist={ticket.localId != null && <ChecklistSection ticketId={ticket.localId} canWrite={canWrite} />}
        details={
          <>
            <Stack spacing={1.5}>
              {/* Status + priority share a row — both are short and read at a glance. */}
              <Stack direction="row" spacing={1}>
                <TextField disabled={fieldDisabled} select label="Status" size="small" fullWidth value={status}
                  onChange={(e) => handleStatus(e.target.value)}
                  slotProps={{
                    select: { renderValue: (value) => <StatusSignal status={String(value)} /> }
                  }}>
                  {TICKET_STATUSES.map((s) => <MenuItem key={s} value={s}><StatusSignal status={s} /></MenuItem>)}
                </TextField>
                <TextField disabled={fieldDisabled} select label="Priority" size="small" fullWidth value={priority || "Medium"}
                  onChange={(e) => handlePriority(e.target.value)}
                  slotProps={{
                    select: { renderValue: (value) => <PrioritySignal priority={String(value)} /> }
                  }}>
                  {TICKET_PRIORITIES.map((p) => <MenuItem key={p} value={p}><PrioritySignal priority={p} /></MenuItem>)}
                </TextField>
              </Stack>
              <TextField disabled={fieldDisabled}
                select
                label="Assignee"
                size="small"
                fullWidth
                value={assigneeId === "" || assignees.some((assignee) => assignee.id === assigneeId) ? assigneeId : ""}
                onChange={(e) => saveAssignee(e.target.value === "" ? "" : Number(e.target.value))}>
                <MenuItem value="">Unassigned</MenuItem>
                {assignees.map((a) => (
                  <MenuItem key={a.id} value={a.id}>{a.displayName || a.username} · {a.role}</MenuItem>
                ))}
              </TextField>
              <TextField disabled={fieldDisabled}
                select
                label="Team / queue"
                size="small"
                fullWidth
                value={teamId === "" || teams.some((team) => team.id === teamId) ? teamId : ""}
                onChange={(e) => saveTeam(e.target.value === "" ? "" : Number(e.target.value))}>
                <MenuItem value="">No team</MenuItem>
                {teams.map((team) => (
                  <MenuItem key={team.id} value={team.id}>
                    {team.name}{team._count ? ` · ${team._count.tickets} tickets` : ""}
                  </MenuItem>
                ))}
              </TextField>
              <Divider />
              <Autocomplete disabled={fieldDisabled}
                size="small"
                freeSolo
                options={companies}
                getOptionLabel={(c) => (typeof c === "string" ? c : c.name)}
                value={company}
                onChange={(_e, v) => pickCompany(v)}
                renderInput={(params) => <TextField {...params} label="Company" placeholder="Search or type to add…" />}
              />
              {company && (
                <>
                  <Autocomplete disabled={fieldDisabled}
                    size="small"
                    freeSolo
                    options={contacts}
                    value={selectedContact}
                    getOptionLabel={(c) => (typeof c === "string" ? c : c.name)}
                    isOptionEqualToValue={(o, v) => typeof o !== "string" && typeof v !== "string" && o.id === v.id}
                    onChange={(_e, v) => pickContactValue(v)}
                    renderOption={(props, c) => {
                      const { key, ...rest } = props as { key?: React.Key };
                      return (
                        <li key={key ?? c.id} {...rest}>
                          <Box>
                            <Typography variant="body2">
                              {c.name}{c.isPrimary ? " · Primary" : ""}
                            </Typography>
                            {(c.title || c.email) && (
                              <Typography variant="caption" sx={{
                                color: "text.secondary"
                              }}>
                                {[c.title, c.email].filter(Boolean).join(" · ")}
                              </Typography>
                            )}
                          </Box>
                        </li>
                      );
                    }}
                    renderInput={(params) => (
                      <TextField {...params} label="Contact" placeholder="Search or type to add…" />
                    )}
                  />
                  {selectedContact && (selectedContact.email || selectedContact.phone) && (
                    <Typography
                      variant="caption"
                      sx={{
                        color: "text.secondary",
                        mt: -0.75,
                        ml: 0.5
                      }}>
                      {[selectedContact.email, selectedContact.phone].filter(Boolean).join(" · ")}
                    </Typography>
                  )}
                </>
              )}
              <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                <TextField disabled={fieldDisabled}
                  label="Manual deadline"
                  type="datetime-local"
                  size="small"
                  fullWidth
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                  onBlur={() => { if (dueAt !== toDateTimeLocal(full?.dueAt)) void saveDueAt(dueAt); }}
                  helperText="Overrides the SLA resolution target; response SLA is unchanged."
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                {dueAt && !fieldDisabled && (
                  <Button
                    size="small"
                    color="inherit"
                    sx={{ mt: 0.25, px: 0.5, minWidth: 52, whiteSpace: "nowrap" }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setDueAt("");
                      void saveDueAt("");
                    }}
                  >
                    Clear
                  </Button>
                )}
              </Stack>
              <Box>
                {(full?.labels ?? []).length > 0 && (
                  <Stack
                    direction="row"
                    spacing={0.5}
                    useFlexGap
                    sx={{
                      flexWrap: "wrap",
                      mb: 1
                    }}>
                    {(full?.labels ?? []).map((tl: any) => (
                      <Chip key={tl.label.id} size="small" label={tl.label.name}
                        sx={{ bgcolor: tl.label.color, color: "#fff" }}
                        onDelete={fieldDisabled ? undefined : () => removeLabel(tl.label.id)} />
                    ))}
                  </Stack>
                )}
                {(() => {
                  const available = allLabels.filter((l) => !(full?.labels ?? []).some((tl: any) => tl.label.id === l.id));
                  return (
                    <TextField disabled={fieldDisabled}
                      select
                      label="Labels"
                      size="small"
                      fullWidth
                      value=""
                      onChange={(e) => e.target.value !== "" && addLabel(Number(e.target.value))}
                      slotProps={{
                        select: { displayEmpty: true, renderValue: () => (available.length ? "Add a label…" : "No labels available") },
                        inputLabel: { shrink: true }
                      }}>
                      {/* Hidden empty option anchors the value="" so MUI doesn't warn. */}
                      <MenuItem value="" sx={{ display: "none" }} />
                      {available.map((l) => <MenuItem key={l.id} value={l.id}>{l.name}</MenuItem>)}
                    </TextField>
                  );
                })()}
              </Box>
              {customFieldDefs.length > 0 && (
                <>
                  <Divider sx={{ my: 0.5 }} />
                  <Typography variant="caption" sx={{
                    color: "text.secondary"
                  }}>Custom fields</Typography>
                  {customFieldDefs.map((def) => (
                    <CustomFieldControl disabled={fieldDisabled}
                      key={def.id}
                      def={def}
                      value={customValues[def.key]}
                      onChange={(value) => setCustomValues((current) => ({ ...current, [def.key]: value }))}
                      onSave={(value) => saveCustomField(def, value)}
                    />
                  ))}
                </>
              )}
              <Divider sx={{ my: 0.5 }} />
              <MetaRow icon={<BusinessIcon fontSize="small" />} label="Source" value={source} />
              <MetaRow icon={<CalendarTodayIcon fontSize="small" />} label="Created" value={created} />
            </Stack>
            {(project || contract || (canMutate && projects.some((option) => !option.archived))) && (
              <Card variant="outlined" sx={{ mt: 2 }}>
                <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                  <Stack spacing={1.5}>
                    {canMutate ? (
                      <ProjectPicker
                        projects={projects.filter((option) => !option.archived)}
                        value={project ?? null}
                        disabled={!full || projectSaving}
                        onChange={async (option) => {
                          setProjectSaving(true);
                          try {
                            await persist({ projectId: option?.id ?? null });
                          } finally {
                            setProjectSaving(false);
                          }
                        }}
                      />
                    ) : project && <Typography variant="subtitle2">Project · {project.name}</Typography>}
                    {contract && (
                      <Box>
                        <Typography variant="subtitle2">Contract · {contract.name}</Typography>
                        {contract.expectations && (
                          <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                            {contract.expectations}
                          </Typography>
                        )}
                      </Box>
                    )}
                    {(responseDueAt || resolutionDueAt) && (
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 0.5, sm: 2 }}>
                        <Typography variant="body2" color="text.secondary">
                          Response due · {formatDeadline(responseDueAt)}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {full?.dueAt ? "Manual deadline" : "Resolution due"} · {formatDeadline(resolutionDueAt)}
                        </Typography>
                      </Stack>
                    )}
                  </Stack>
                </CardContent>
              </Card>
            )}
            {!showScopeWarning && <Box sx={{ mt: 2 }}>{scope}</Box>}
            <TicketFeedbackCard feedback={Array.isArray(full?.feedback) ? full.feedback : []} />
            {currentUser?.hostedSupport && ticket.localId != null && effectiveMergedIntoId == null && (
              <AttendedSupportCard key={ticket.localId} ticketId={ticket.localId} canRequest={!!currentUser?.attendedScreenView} />
            )}
            {currentUser?.hostedWorkspace && !currentUser?.hostedSupport && currentUser?.attendedScreenView && (
              <Alert severity="info" sx={{ mt: 2 }}>Your workspace owner granted attended screen view. Flyw8t connection pending.</Alert>
            )}
            {/* Linked devices */}
            {!currentUser?.hostedWorkspace && <Card sx={{ mt: 2 }}>
              <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                <Typography variant="subtitle2" gutterBottom sx={{
                  color: "text.secondary"
                }}>
                  Devices {devices.length > 0 && `(${devices.length})`}
                </Typography>
                {devices.length === 0 ? (
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      mb: 1.5
                    }}>No devices linked.</Typography>
                ) : (
                  <Stack spacing={1} sx={{ mb: 1.5 }}>
                    {devices.map((d) => {
                      const refs = rmmExternalRefs(d);
                      return (
                        <Box key={d.id}>
                          <Stack direction="row" spacing={1} sx={{
                            alignItems: "center"
                          }}>
                            <ComputerIcon fontSize="small" color={d.status === "online" ? "success" : "disabled"} />
                            <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                              <Typography variant="body2" noWrap>{d.displayName || d.hostname || d.ipAddress || "device"}</Typography>
                              {d.ipAddress && <Typography variant="caption" sx={{
                                color: "text.secondary"
                              }}>{d.ipAddress}</Typography>}
                            </Box>
                            {refs.length === 0 && <Chip size="small" variant="outlined" label={sourceLabel(d.source)} color={sourceColor(d.source)} />}
                            <Tooltip title="Unlink device">
                              <IconButton disabled={!canMutate} size="small" onClick={() => unlinkDevice(d.id)}><Close fontSize="small" /></IconButton>
                            </Tooltip>
                          </Stack>
                          {refs.map((ref) => {
                            const liveKey = `${d.id}:${ref.provider}`;
                            return (
                              <Box key={`${ref.provider}:${ref.externalId}`} sx={{ ml: { xs: 0, sm: 4 }, mt: 0.75 }}>
                                <Stack
                                  direction="row"
                                  spacing={0.5}
                                  useFlexGap
                                  sx={{
                                    alignItems: "center",
                                    flexWrap: "wrap"
                                  }}>
                                  <Chip size="small" variant="outlined" label={sourceLabel(ref.provider)} color="primary" />
                                  <Typography
                                    variant="caption"
                                    sx={{
                                      color: "text.secondary",
                                      overflowWrap: "anywhere",
                                      flexGrow: 1
                                    }}>
                                    {ref.externalId}
                                  </Typography>
                                  <Tooltip title={`Refresh from ${sourceLabel(ref.provider)}`}>
                                    <IconButton size="small" onClick={() => loadDeviceLive(d.id, ref.provider)}><SyncIcon fontSize="small" /></IconButton>
                                  </Tooltip>
                                  <Tooltip title={`Run script through ${sourceLabel(ref.provider)}`}>
                                    <IconButton disabled={!canMutate} size="small" onClick={() => setScriptDevice({ ...d, scriptProvider: ref.provider })}>
                                      <TerminalIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                </Stack>
                                <RmmLivePanel state={liveDevices[liveKey]} />
                              </Box>
                            );
                          })}
                        </Box>
                      );
                    })}
                  </Stack>
                )}
                {canMutate && <>
                <Stack direction="row" spacing={1} sx={{
                  alignItems: "center"
                }}>
                  <Autocomplete
                    size="small"
                    sx={{ flexGrow: 1 }}
                    options={linkableDevices}
                    getOptionLabel={(d) => `${d.displayName || d.hostname || d.ipAddress || "device"}${d.ipAddress ? ` · ${d.ipAddress}` : ""}`}
                    value={addDevice}
                    onChange={(_e, v) => setAddDevice(v)}
                    renderOption={(props, d) => (
                      <Box component="li" {...props} key={d.id} sx={{ display: "flex", gap: 1 }}>
                        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                          <Typography variant="body2" noWrap>{d.displayName || d.hostname || d.ipAddress || "device"}</Typography>
                          {d.ipAddress && <Typography variant="caption" sx={{
                            color: "text.secondary"
                          }}>{d.ipAddress}</Typography>}
                        </Box>
                        <Chip size="small" variant="outlined" label={sourceLabel(d.source)} color={sourceColor(d.source)} />
                      </Box>
                    )}
                    renderInput={(params) => <TextField {...params} label="Link a device" />}
                  />
                  <Button size="small" variant="outlined" disabled={!addDevice} onClick={linkDevice}>Link</Button>
                </Stack>
                {ticketCompanyId != null && (hiddenByCompany > 0 || showAllDevices) && (
                  <FormControlLabel
                    sx={{ mt: 0.5, ml: 0 }}
                    control={
                      <Checkbox
                        size="small"
                        checked={showAllDevices}
                        onChange={(e) => setShowAllDevices(e.target.checked)}
                      />
                    }
                    label={
                      <Typography variant="caption" sx={{
                        color: "text.secondary"
                      }}>
                        {showAllDevices
                          ? "Showing devices from all companies"
                          : `Scoped to this company — show all companies (${hiddenByCompany} hidden)`}
                      </Typography>
                    }
                  />
                )}
                </>}
              </CardContent>
            </Card>}
            {/* Integration-aware panel */}
            {hasIntegrations && (
              <Card sx={{ mt: 2 }}>
                <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                  <Typography variant="subtitle2" gutterBottom sx={{
                    color: "text.secondary"
                  }}>Integrations</Typography>
                  <Stack spacing={1}>
                    {source !== "local" && (
                      <MetaRow icon={<SyncIcon fontSize="small" />} label="Synced from" value={`${externalProvider ?? source}${full?.externalId ? ` · ${full.externalId}` : ""}`} />
                    )}
                    {jobs.length > 0 && <MetaRow icon={<TerminalIcon fontSize="small" />} label="Script jobs" value={`${jobs.length} run`} />}
                  </Stack>
                </CardContent>
              </Card>
            )}
          </>
        }
        description={
          <>
            {effectiveMergedIntoId != null && relationError && <Alert severity="error">{relationError}</Alert>}
            {effectiveMergedIntoId != null && (
              <Alert
                severity="warning"
                sx={{
                  mb: 2,
                  "& .MuiAlert-message": { width: "100%" },
                }}
              >
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={1}
                  sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between" }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2">
                      Merged into {mergedInto ? `#${mergedInto.ticketNumber}` : "another ticket"}
                    </Typography>
                    {mergedInto?.title && (
                      <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{mergedInto.title}</Typography>
                    )}
                  </Box>
                  <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                    <Button
                      color="inherit"
                      size="small"
                      disabled={!onOpenTicket}
                      onClick={() => openRelated?.(effectiveMergedIntoId)}
                    >
                      Open survivor
                    </Button>
                    {canMutate && (
                      <Button color="inherit" size="small" onClick={() => setConfirmUnmerge(true)}>
                        Unmerge
                      </Button>
                    )}
                  </Stack>
                </Stack>
              </Alert>
            )}
            {showScopeWarning && scope}
            {canMutate && effectiveMergedIntoId == null && full?.externalId && (source !== "local" || ["jira", "connectwise"].includes(full?.externalProvider)) && full?.syncState !== "detached" && (
              <SyncStatusBar
                state={full?.syncState as string | undefined}
                provider={externalProvider ?? source}
                syncing={syncing}
                onSyncNow={doSyncNow}
                onResolve={doResolveConflict}
              />
            )}
            <Card sx={{ p: 1.75, mb: 1.5 }}>
              <DescriptionEditor value={description} onSave={canMutate ? (v) => persist({ description: v }) : undefined} />
            </Card>
          </>
        }
      >
        <Card sx={{ p: { xs: 1.25, sm: 2 }, overflowWrap: "anywhere" }}>
          {activity.error && (
            <Alert severity="error" action={<Button onClick={activity.refresh}>Retry</Button>}>
              Couldn’t refresh activity. Time totals may be out of date.
            </Alert>
          )}
          {activity.loading ? <Typography role="status">Loading activity…</Typography> : (
          <>
            <NotesSection
              notes={activity.notes}
              historyAction={ticket.localId != null && (
                <Tooltip title={showHistory ? "Hide revision history" : "Show revision history"}>
                  <IconButton
                    aria-label={showHistory ? "Hide revision history" : "Show revision history"}
                    aria-expanded={showHistory}
                    color={showHistory ? "primary" : "default"}
                    onClick={() => setShowHistory((value) => !value)}
                  >
                    <HistoryIcon />
                  </IconButton>
                </Tooltip>
              )}
              history={showHistory && ticket.localId != null && <TicketHistory ticketId={ticket.localId} />}
              sortAscending={sortAscending}
              toggleSort={() => setSortAscending((s) => !s)}
              canEditNote={canEditNote}
              currentUser={currentUser}
              onEditNote={editTicketNote}
              onReply={canWrite && mailConfigured ? (n) => setCompose({
                to: n.emailFrom,
                subject: /^re:/i.test(n.subject ?? "") ? n.subject : `Re: ${n.subject ?? title}`,
              }) : undefined}
            />
          </>
          )}
        </Card>
      </TicketWorkspace>
      {scriptDevice && (
        <RunScriptDialog
          open={!!scriptDevice}
          onClose={() => setScriptDevice(null)}
          deviceId={scriptDevice.id}
          deviceName={scriptDevice.displayName || scriptDevice.hostname || `device ${scriptDevice.id}`}
          deviceSource={scriptDevice.scriptProvider ?? scriptDevice.source}
          ticketId={ticket.localId}
        />
      )}
      {compose && ticket.localId != null && (
        <EmailDialog
          ticketId={ticket.localId}
          to={compose.to ?? ""}
          subject={compose.subject ?? `Re: ${title}`}
          contacts={contacts}
          onClose={() => setCompose(null)}
          onSent={() => { void activity.refresh(); reloadAttachments(); }}
        />
      )}
      {ticket.localId != null && (
        <MergeTicketDialog
          open={mergeOpen}
          source={{
            id: ticket.localId,
            ticketNumber: String(full?.ticketNumber ?? ticket.ticketnumber),
            title: String(full?.title ?? title),
          }}
          onClose={() => setMergeOpen(false)}
          onMerged={handleMerged}
        />
      )}
      <ConfirmDialog
        open={confirmUnmerge}
        title={`Unmerge ticket #${String(full?.ticketNumber ?? ticket.ticketnumber)}?`}
        body="Only records moved by the original merge are restored. Work added to the surviving ticket afterward stays there."
        confirmLabel="Unmerge"
        busy={unmerging}
        onCancel={() => setConfirmUnmerge(false)}
        onConfirm={() => void unmerge()}
      />
    </Dialog>
    </TicketDrafts>
  );
};

interface TicketFeedbackDisplayRow {
  id: number;
  rating: string;
  comment: string | null;
  submittedAt: string;
  contact?: { name?: string; email?: string | null };
}

/** Read-only CSAT trail. Feedback is intentionally never editable by staff. */
function TicketFeedbackCard({ feedback }: { feedback: unknown[] }) {
  const rows = feedback.filter((value): value is TicketFeedbackDisplayRow => (
    Boolean(value)
    && typeof value === "object"
    && typeof (value as TicketFeedbackDisplayRow).id === "number"
    && typeof (value as TicketFeedbackDisplayRow).rating === "string"
    && typeof (value as TicketFeedbackDisplayRow).submittedAt === "string"
  ));
  if (rows.length === 0) return null;

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
        <Typography variant="subtitle2" gutterBottom sx={{ color: "text.secondary" }}>
          Customer feedback
        </Typography>
        <Stack spacing={1.25}>
          {rows.map((entry) => (
            <Box key={entry.id} sx={{ overflowWrap: "anywhere" }}>
              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
                <Chip size="small" label={entry.rating} variant="outlined" />
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {entry.contact?.name || entry.contact?.email || "Customer"} · {new Date(entry.submittedAt).toLocaleString()}
                </Typography>
              </Stack>
              {entry.comment && <Typography variant="body2" sx={{ mt: 0.5 }}>{entry.comment}</Typography>}
            </Box>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

function apiErrorMessage(error: unknown): string {
  if (error instanceof api.ApiError) {
    try {
      const body = JSON.parse(error.body) as { error?: string };
      if (body.error) return body.error;
    } catch {
      // Keep the shared client's complete message when the response is not JSON.
    }
  }
  return error instanceof Error ? error.message : "The relationship could not be updated.";
}

/**
 * Two-way sync status bar for an external ticket. Shows the current state and,
 * on a held conflict, the "keep local / keep remote" resolution. "Sync now"
 * reconciles on demand. Local edits already push automatically on save.
 */
function SyncStatusBar({
  state,
  provider,
  syncing,
  onSyncNow,
  onResolve,
}: {
  state?: string;
  provider: string;
  syncing: boolean;
  onSyncNow: () => void;
  onResolve: (r: "local" | "remote") => void;
}) {
  const providerLabel = SYNC_PROVIDER_LABELS[provider] ?? provider;

  if (state === "conflict") {
    return (
      <Alert
        severity="error"
        sx={{ mb: 2 }}
        action={
          <Stack direction="row" spacing={1}>
            <Button color="inherit" size="small" disabled={syncing} onClick={() => onResolve("local")}>
              Keep local
            </Button>
            <Button color="inherit" size="small" disabled={syncing} onClick={() => onResolve("remote")}>
              Keep {providerLabel}
            </Button>
          </Stack>
        }
      >
        This ticket changed here and in {providerLabel} — auto-sync is paused. Choose which version wins.
      </Alert>
    );
  }

  const severity = state === "error" ? "warning" : state === "pending" ? "info" : "success";
  const text =
    state === "error"
      ? `Last sync with ${providerLabel} failed.`
      : state === "pending"
      ? `Local changes are queued to push to ${providerLabel}.`
      : `In sync with ${providerLabel}.`;

  return (
    <Alert
      severity={severity}
      sx={{ mb: 2 }}
      action={
        <Button
          color="inherit"
          size="small"
          disabled={syncing}
          startIcon={syncing ? <CircularProgress size={14} /> : undefined}
          onClick={onSyncNow}
        >
          Sync now
        </Button>
      }
    >
      {text}
    </Alert>
  );
}

function CustomFieldControl({
  disabled,
  def,
  value,
  onChange,
  onSave,
}: {
  disabled: boolean;
  def: api.CustomFieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
  onSave: (value: unknown) => void;
}) {
  if (def.type === "boolean") {
    return (
      <FormControlLabel
        sx={{ ml: 0 }}
        control={
          <Checkbox disabled={disabled}
            checked={value === true}
            onChange={(event) => {
              onChange(event.target.checked);
              onSave(event.target.checked);
            }}
          />
        }
        label={`${def.label}${def.required ? " *" : ""}`}
      />
    );
  }

  if (def.type === "select") {
    return (
      <TextField disabled={disabled}
        select
        size="small"
        fullWidth
        required={def.required}
        label={def.label}
        value={value == null ? "" : String(value)}
        onChange={(event) => {
          onChange(event.target.value);
          onSave(event.target.value);
        }}
      >
        {!def.required && <MenuItem value="">None</MenuItem>}
        {(def.options ?? []).map((option) => <MenuItem key={option} value={option}>{option}</MenuItem>)}
      </TextField>
    );
  }

  return (
    <TextField disabled={disabled}
      size="small"
      fullWidth
      required={def.required}
      label={def.label}
      type={def.type === "number" ? "number" : def.type === "date" ? "date" : "text"}
      value={value == null ? "" : String(value)}
      onChange={(event) => onChange(event.target.value)}
      onBlur={() => onSave(value)}
      slotProps={{
        inputLabel: def.type === "date" ? { shrink: true } : undefined
      }}
    />
  );
}

/** Convert an ISO timestamp to a timezone-correct datetime-local value. */
function toDateTimeLocal(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

const RMM_SOURCES = ["tactical_rmm", "ninjaone", "datto_rmm"];
function isRmmSource(s?: string): boolean {
  return !!s && RMM_SOURCES.includes(s);
}

function rmmExternalRefs(device: {
  source?: string;
  externalId?: string | null;
  externalProvider?: string | null;
  externalRefs?: api.DeviceExternalRef[];
}): { provider: string; externalId: string }[] {
  const refs = Array.isArray(device.externalRefs)
    ? device.externalRefs
        .filter((ref) => isRmmSource(ref.provider) && !!ref.externalId)
        .map((ref) => ({ provider: ref.provider, externalId: ref.externalId }))
    : [];
  if (refs.length > 0) return refs;
  const provider = device.externalProvider ?? device.source;
  return provider && isRmmSource(provider) && device.externalId
    ? [{ provider, externalId: device.externalId }]
    : [];
}

function sourceLabel(s?: string): string {
  switch (s) {
    case "tactical_rmm": return "Tactical";
    case "ninjaone": return "NinjaOne";
    case "datto_rmm": return "Datto";
    case "netviz": return "NetViz";
    case "meshcentral": return "Mesh";
    case "api": return "API";
    default: return "Manual";
  }
}
function sourceColor(s?: string): "primary" | "secondary" | "default" {
  if (isRmmSource(s)) return "primary";
  if (s === "netviz") return "secondary";
  return "default";
}

function RmmLivePanel({
  state,
}: {
  state?: { loading: boolean; data?: api.RmmLiveData; error?: string };
}) {
  if (!state || state.loading) {
    return (
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: "center",
          ml: 4,
          mt: 0.75
        }}>
        <CircularProgress size={12} />
        <Typography variant="caption" sx={{
          color: "text.secondary"
        }}>Loading live RMM data…</Typography>
      </Stack>
    );
  }
  if (state.error) {
    return <Alert severity="warning" sx={{ ml: 4, mt: 0.75, py: 0 }}>{state.error}</Alert>;
  }
  const live = state.data;
  if (!live) return null;

  const facts = [
    ["Status", live.status],
    ["OS", live.operatingSystem],
    ["Local IP", live.localIps.join(", ")],
    ["Public IP", live.publicIp],
    ["Client / site", [live.clientName, live.siteName].filter(Boolean).join(" / ")],
    ["Last seen", live.lastSeen ? new Date(live.lastSeen).toLocaleString() : null],
    ["Hardware", live.makeModel],
    ["CPU", live.cpuModel],
  ].filter(([, value]) => value);

  return (
    <Box sx={{ ml: 4, mt: 0.75, p: 1, borderRadius: 1, bgcolor: "action.hover" }}>
      <Grid container spacing={0.5}>
        {facts.map(([label, value]) => (
          <Grid size={{ xs: 12, sm: 6 }} key={label}>
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>{label}: </Typography>
            <Typography variant="caption">{value}</Typography>
          </Grid>
        ))}
      </Grid>
      <Typography variant="caption" sx={{
        color: "text.disabled"
      }}>
        Live as of {new Date(live.fetchedAt).toLocaleTimeString()}
      </Typography>
    </Box>
  );
}

/** Unobtrusive save-state indicator for the ticket header: shows while a field
 *  edit is in flight, confirms briefly, or flags a failure. */
function SaveStatus({ state }: { state: "idle" | "saving" | "saved" | "error" }) {
  if (state === "idle") return null;
  const common = { color: "inherit", display: "flex", alignItems: "center", gap: 0.5, fontSize: 13 } as const;
  if (state === "saving") return <Box sx={common}><CircularProgress size={14} color="inherit" /> Saving…</Box>;
  if (state === "saved") return <Box sx={common}><CheckCircleIcon sx={{ fontSize: 16 }} /> Saved</Box>;
  return <Box sx={{ ...common, color: "#ffd5d5" }}><ErrorOutlineIcon sx={{ fontSize: 16 }} /> Save failed</Box>;
}

function MetaRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Stack direction="row" spacing={1} sx={{
      alignItems: "center"
    }}>
      <Box sx={{ color: "text.secondary", display: "flex" }}>{icon}</Box>
      <Typography
        variant="caption"
        sx={{
          color: "text.secondary",
          width: 70
        }}>{label}</Typography>
      <Typography variant="body2" sx={{ wordBreak: "break-word" }}>{value}</Typography>
    </Stack>
  );
}

function DescriptionEditor({
  value,
  onSave,
}: {
  value: string;
  onSave?: (value: string) => boolean | void | Promise<boolean | void>;
}) {
  const [editing, setEditing] = useState(false);
  const [richEditor, setRichEditor] = useState(false);
  const [draft, setDraft] = useState("");
  const preview = useMemo(() => renderTicketDescription(value), [value]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = richEditor ? sanitizeHtml(value) : value;
  const dirty = draft !== current;
  useTicketDraft(editing && dirty);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const content = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = content.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setClipped(node.scrollHeight > 112));
    observer.observe(node);
    return () => observer.disconnect();
  }, [editing, preview]);

  const startEdit = () => {
    const rich = isRichDescription(value);
    setRichEditor(rich);
    setDraft(rich ? sanitizeHtml(value) : value);
    setError(null);
    setEditing(true);
  };

  const cancel = () => {
    setError(null);
    setEditing(false);
  };

  const save = async () => {
    if (!dirty || !onSave) return;
    setSaving(true);
    setError(null);
    try {
      const body = richEditor && isRichTextEmpty(draft) ? "" : draft;
      const ok = await onSave(body);
      if (ok === false) {
        setError("Save failed.");
        return;
      }
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <Stack spacing={1.25}>
        {error && <Alert severity="error">{error}</Alert>}
        {richEditor ? (
          <RichTextEditor value={draft} onChange={setDraft} minHeight={190} />
        ) : (
          <TextField label="Description" value={draft} onChange={(event) => setDraft(event.target.value)} multiline minRows={6} helperText="Markdown supported" />
        )}
        <Stack direction="row" spacing={1} sx={{
          justifyContent: "flex-end"
        }}>
          <Button size="small" startIcon={<UndoIcon />} onClick={cancel} disabled={saving}>
            Cancel
          </Button>
          <Button size="small" variant="contained" startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />} disabled={saving || !dirty} onClick={save}>
            {saving ? "Saving" : "Save"}
          </Button>
        </Stack>
      </Stack>
    );
  }

  return (
    <>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
        <Typography variant="subtitle2" color="text.secondary" sx={{ flex: 1 }}>Description</Typography>
        {clipped && (
          <Button size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : "Show more"}
          </Button>
        )}
        {onSave && (
          <IconButton size="small" aria-label="Edit description" onClick={startEdit}>
            <EditIcon fontSize="small" />
          </IconButton>
        )}
      </Stack>
      <Box sx={{ maxHeight: clipped && !expanded ? 112 : undefined, overflow: "hidden" }}>
        <Box ref={content} onFocus={() => setExpanded(true)}>
          <HtmlContent value={preview} emptyText="No description." />
        </Box>
      </Box>
    </>
  );
}

/** Multi-recipient field: contact emails autocomplete + free-typed addresses. */
function RecipientField({ label, value, onChange, options }: {
  label: string; value: string[]; onChange: (v: string[]) => void; options: string[];
}) {
  return (
    <Autocomplete
      multiple freeSolo size="small" options={options} value={value}
      onChange={(_e, v) => onChange(v as string[])}
      renderInput={(params) => <TextField {...params} label={label} placeholder="name@example.com" />}
    />
  );
}

function EmailDialog({
  ticketId,
  to: initialTo,
  subject,
  contacts,
  onClose,
  onSent,
}: {
  ticketId: number;
  to: string;
  subject: string;
  contacts: api.Contact[];
  onClose: () => void;
  onSent?: () => void;
}) {
  const isPhone = useIsPhone();
  const [to, setTo] = useState<string[]>(initialTo ? [initialTo] : []);
  const [cc, setCc] = useState<string[]>([]);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subj, setSubj] = useState(subject);
  const [html, setHtml] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [identities, setIdentities] = useState<api.MailIdentity[]>([]);
  const [fromId, setFromId] = useState<number | "">("");
  const [templates, setTemplates] = useState<api.MailTemplate[]>([]);
  const [hasSignature, setHasSignature] = useState(false);
  const [includeSig, setIncludeSig] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  const contactEmails = contacts.map((c) => c.email).filter(Boolean) as string[];

  useEffect(() => {
    api.listMyMailIdentities().then((ids) => { setIdentities(ids); if (ids[0]) setFromId(ids[0].id); }).catch(() => {});
    api.listMailTemplates().then(setTemplates).catch(() => {});
    api.getMySignature().then((s) => setHasSignature(!!s.signatureHtml)).catch(() => {});
  }, []);

  const insertTemplate = (t: api.MailTemplate) => {
    if (t.subject) setSubj(t.subject);
    setHtml((prev) => (prev && !isRichTextEmpty(prev) ? prev + t.bodyHtml : t.bodyHtml));
  };

  const send = async () => {
    setSending(true);
    setMsg(null);
    try {
      let attachmentIds: number[] | undefined;
      if (files.length) {
        const uploaded = await api.uploadAttachments(ticketId, files);
        attachmentIds = uploaded.map((a) => a.id);
      }
      await api.sendTicketEmail(ticketId, {
        to,
        cc: cc.length ? cc : undefined,
        bcc: bcc.length ? bcc : undefined,
        subject: subj,
        html,
        attachmentIds,
        fromIdentityId: fromId === "" ? undefined : fromId,
        includeSignature: hasSignature && includeSig,
      });
      setMsg({ ok: true, text: "Email sent and recorded on the ticket." });
      onSent?.();
      setTimeout(onClose, 600);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" fullScreen={isPhone}>
      <DialogContent>
        <Typography variant="h6" gutterBottom>Send email from ticket</Typography>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {msg && <Alert severity={msg.ok ? "success" : "error"}>{msg.text}</Alert>}

          {identities.length > 0 && (
            <Box>
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>From</Typography>
              <Select<number | ""> fullWidth size="small" value={fromId} onChange={(e) => setFromId(e.target.value === "" ? "" : Number(e.target.value))}>
                {identities.map((i) => (
                  <MenuItem key={i.id} value={i.id}>
                    {i.displayName ? `${i.displayName} <${i.address}>` : i.address}{i.shared ? " · shared" : ""}
                  </MenuItem>
                ))}
              </Select>
            </Box>
          )}

          <RecipientField label="To" value={to} onChange={setTo} options={contactEmails} />
          {showCcBcc ? (
            <>
              <RecipientField label="Cc" value={cc} onChange={setCc} options={contactEmails} />
              <RecipientField label="Bcc" value={bcc} onChange={setBcc} options={contactEmails} />
            </>
          ) : (
            <Button size="small" sx={{ alignSelf: "flex-start" }} onClick={() => setShowCcBcc(true)}>Add Cc / Bcc</Button>
          )}

          <Stack direction="row" spacing={1} sx={{
            alignItems: "center"
          }}>
            <TextField label="Subject" value={subj} onChange={(e) => setSubj(e.target.value)} fullWidth size="small" />
            {templates.length > 0 && (
              <Select size="small" displayEmpty value="" sx={{ minWidth: 140 }}
                onChange={(e) => { const t = templates.find((x) => x.id === Number(e.target.value)); if (t) insertTemplate(t); }}>
                <MenuItem value="" disabled>Insert template</MenuItem>
                {templates.map((t) => <MenuItem key={t.id} value={t.id}>{t.name}</MenuItem>)}
              </Select>
            )}
          </Stack>

          <RichTextEditor
            value={html}
            onChange={setHtml}
            onImageUpload={async (file) => {
              const [a] = await api.uploadAttachments(ticketId, [file]);
              return api.attachmentDownloadUrl(a.id);
            }}
          />

          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: "center",
              flexWrap: "wrap"
            }}>
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                width: "100%"
              }}>
              Tip: paste or drop an image into the message to embed it inline.
            </Typography>
            <Button component="label" size="small" variant="outlined">
              Attach files
              <input type="file" multiple hidden
                onChange={(e) => setFiles(e.target.files ? Array.from(e.target.files) : [])} />
            </Button>
            {files.map((f, i) => (
              <Chip key={i} size="small" label={f.name} onDelete={() => setFiles((prev) => prev.filter((_, j) => j !== i))} />
            ))}
            <Box sx={{ flexGrow: 1 }} />
            {hasSignature && (
              <FormControlLabel
                control={<Checkbox size="small" checked={includeSig} onChange={(e) => setIncludeSig(e.target.checked)} />}
                label="Signature"
              />
            )}
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" disabled={to.length === 0 || !subj.trim() || isRichTextEmpty(html) || sending} onClick={send}>
          {sending ? "Sending…" : "Send"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// A related ticket is a fresh session. A response or draft from its parent
// must never be applied to the newly selected ticket.
export default function TicketDialog(props: TicketDialogProps) {
  return <OpenTicket key={props.ticket.localId ?? props.ticket.ticketnumber} {...props} />;
}
