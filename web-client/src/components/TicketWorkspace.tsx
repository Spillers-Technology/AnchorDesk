import { useRef, useState, type ReactNode } from "react";
import { Box, Button, Card, IconButton, Stack, Tab, Tabs, Tooltip, Typography, useMediaQuery, useTheme } from "@mui/material";
import AttachFile from "@mui/icons-material/AttachFile";
import Close from "@mui/icons-material/Close";
import MailOutlined from "@mui/icons-material/MailOutlined";
import NoteAddOutlined from "@mui/icons-material/NoteAddOutlined";
import Schedule from "@mui/icons-material/Schedule";
import TicketNote from "./TicketNote";
import TicketTime, { fmtMinutes } from "./TicketTime";
import TicketFiles from "./TicketFiles";
import type { Attachment } from "../api/client";
import type { useTicketActivity } from "./useTicketActivity";

type Section = "activity" | "details" | "hierarchy" | "checklist";
type Action = "note" | "time" | "files";

interface Props {
  ticketId?: number;
  canWrite: boolean;
  mailConfigured: boolean;
  activity: ReturnType<typeof useTicketActivity>;
  attachments: Attachment[];
  filesError: ReactNode;
  onSaveNote: (html: string, visible: boolean) => Promise<void>;
  onTimeChanged: () => void;
  onFilesChanged: () => void;
  onEmail: () => void;
  details: ReactNode;
  hierarchy: ReactNode;
  linkedCount: number;
  checklist: ReactNode;
  description: ReactNode;
  children: ReactNode;
}

export default function TicketWorkspace({
  ticketId, canWrite, mailConfigured, activity, attachments, filesError,
  onSaveNote, onTimeChanged, onFilesChanged, onEmail,
  details, hierarchy, linkedCount, checklist, description, children,
}: Props) {
  const wide = useMediaQuery(useTheme().breakpoints.up("md"));
  const [section, setSection] = useState<Section>("activity");
  const [action, setAction] = useState<Action | null>(null);
  const [noteDraft, setNoteDraft] = useState(false);
  const [timeDraft, setTimeDraft] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const columns = { xs: "minmax(0, 1fr)", md: "minmax(0, 1fr) minmax(345px, 35%)" };
  const showActivity = wide || section === "activity";
  const selected = wide && section === "activity" ? "details" : section;
  const toggle = (next: Action) => {
    if (!wide) setSection("activity");
    setAction(action === next && showActivity ? null : next);
    if (feed.current) feed.current.scrollTop = 0;
  };

  const command = (key: Action | "email", icon: ReactNode, name: string, short: string, meta?: string) => {
    const active = key !== "email" && key === action && showActivity;
    const draft = (key === "note" && noteDraft) || (key === "time" && timeDraft);
    return (
      <Button size="small" aria-label={name} aria-expanded={key === "email" ? undefined : active}
        onClick={() => key === "email" ? onEmail() : toggle(key)}
        variant={key === "note" ? "contained" : active ? "outlined" : "text"}
        color={active || key === "note" ? "primary" : "inherit"}
        sx={{ minWidth: 0, minHeight: 40, px: { xs: 0.5, sm: 1, lg: 1.75 }, fontSize: { xs: 13, lg: 14 }, gap: 0.8, flex: { xs: 1, sm: "0 1 auto" },
          whiteSpace: "nowrap", flexDirection: { xs: "column", sm: "row" }, lineHeight: 1.2 }}>
        {icon}
        <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>{name}</Box>
        <Box component="span" sx={{ display: { sm: "none" } }}>{short}</Box>
        {(draft || meta) && (
          <Box component="span" sx={{ fontSize: 12, bgcolor: "action.hover", px: 0.75, py: 0.25, borderRadius: 1, display: { xs: "none", sm: "inline" } }}>
            {draft ? "· Draft" : meta}
          </Box>
        )}
      </Button>
    );
  };

  const tabs = (
    <Tabs value={selected} onChange={(_, next: Section) => setSection(next)}
      aria-label="Ticket sections" variant="fullWidth"
      sx={{ minHeight: 48, "& .MuiTab-root": { minWidth: 0, px: 0.25, fontSize: { xs: 12, sm: 14 }, textTransform: "none" } }}>
      {!wide && <Tab value="activity" label="Activity" />}
      <Tab value="details" label="Details" />
      <Tab value="hierarchy" label={linkedCount ? `Hierarchy · ${linkedCount}` : "Hierarchy"} />
      <Tab value="checklist" label="Checklist" />
    </Tabs>
  );

  const tools = (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", p: 1, px: { xs: 1, lg: 2 }, minWidth: 0 }}>
      {ticketId != null && <>
        {canWrite && command("note", <NoteAddOutlined fontSize="small" />, "Add note", noteDraft ? "Note •" : "Note")}
        {command("time", <Schedule fontSize="small" />, canWrite ? "Log time" : "Time", timeDraft ? "Time •" : "Time",
          activity.loading || activity.error ? undefined : fmtMinutes(activity.minutes))}
        {command("files", <AttachFile fontSize="small" />, "Files", "Files", filesError ? undefined : String(attachments.length))}
        {canWrite && mailConfigured && command("email", <MailOutlined fontSize="small" />, "Send email", "Email")}
      </>}
    </Stack>
  );

  return (
    <Box sx={{ display: "grid", minHeight: 0, flex: 1, gridTemplateColumns: columns,
      gridTemplateRows: "auto minmax(0, 1fr)", bgcolor: "background.default",
      "@media (pointer: coarse)": { "& .MuiButton-root, & .MuiToggleButton-root, & .MuiIconButton-root": { minHeight: 40, minWidth: 40 } } }}>
      <Box sx={{ gridColumn: "1 / -1", display: "grid", gridTemplateColumns: columns, alignItems: "center",
        bgcolor: "background.paper", borderBottom: 1, borderColor: "divider" }}>
        {tools}
        {tabs}
      </Box>
      <Box ref={feed} role="region" aria-label="Ticket activity" tabIndex={0}
        sx={{ display: showActivity ? "block" : "none", minWidth: 0, overflowY: "auto", overscrollBehavior: "contain", p: { xs: 1, sm: 2 } }}>
        {ticketId != null && (
          <Card sx={{ display: action ? "block" : "none", p: 1.5, mb: 1.5, borderColor: "primary.main" }}>
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
              <Typography variant="subtitle2">
                {action === "note" ? "New note" : action === "time"
                  ? activity.error || activity.loading ? "Time" : `Time logged · ${fmtMinutes(activity.minutes)}`
                  : `Attachments · ${attachments.length}`}
              </Typography>
              <Tooltip title="Collapse and keep draft">
                <IconButton size="small" aria-label="Collapse panel" onClick={() => setAction(null)}><Close fontSize="small" /></IconButton>
              </Tooltip>
            </Stack>
            {canWrite && <TicketNote active={action === "note"} onDirty={setNoteDraft} onSave={onSaveNote}
              onClose={() => setAction((current) => current === "note" ? null : current)} />}
            <Box hidden={action !== "time"}>
              <TicketTime ticketId={ticketId} entries={activity.entries} canWrite={canWrite}
                onChange={onTimeChanged} onDirty={setTimeDraft} />
            </Box>
            <Box hidden={action !== "files"}>
              {filesError}
              <TicketFiles ticketId={ticketId} attachments={attachments} canWrite={canWrite} onChange={onFilesChanged} />
            </Box>
          </Card>
        )}
        {description}
        {children}
      </Box>
      <Box sx={{ display: wide || section !== "activity" ? "flex" : "none", minHeight: 0, flexDirection: "column",
        bgcolor: "background.paper", borderLeft: { md: 1 }, borderColor: { md: "divider" } }}>
        {(["details", "hierarchy", "checklist"] as const).map((key) => (
          <Box key={key} role="tabpanel" aria-label={key} hidden={selected !== key} tabIndex={0}
            sx={{ overflowY: "auto", overscrollBehavior: "contain", flex: 1, p: 2, overflowWrap: "anywhere" }}>
            {key === "details" ? details : key === "hierarchy" ? hierarchy : checklist}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
