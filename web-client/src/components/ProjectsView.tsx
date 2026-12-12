import { useEffect, useState } from "react";
import {
  Alert, Box, Button, Chip, Divider, LinearProgress, MenuItem, Pagination,
  Paper, Stack, TextField, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import RefreshIcon from "@mui/icons-material/Refresh";
import * as api from "../api/client";
import { PrioritySignal, StatusSignal } from "./TicketSignals";

interface Props {
  projects: api.Project[];
  projectsLoading: boolean;
  projectsError: string;
  initialProjectId?: number;
  parentId: number | null;
  onBack: () => void;
  onRefresh: () => void;
  revision: number;
  onOpenTicket: (id: number) => void;
  onCreateTicket?: (projectId: number) => void;
  isAdmin: boolean;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const row = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 } as const;

export default function ProjectsView({
  projects, projectsLoading, projectsError, initialProjectId, parentId, onBack,
  onRefresh, revision, onOpenTicket, onCreateTicket, isAdmin,
}: Props) {
  const [selection, setSelection] = useState(initialProjectId);
  const [refresh, setRefresh] = useState(0);
  const selected = projects.find((p) => p.id === selection) ?? projects.find((p) => !p.archived) ?? projects[0];
  const project = parentId === null ? selected : undefined;
  const scope = parentId !== null ? { parentId } : project && { projectId: project.id };

  return (
    <Stack spacing={2} sx={{ maxWidth: 1200, mx: "auto", overflowWrap: "anywhere" }}>
      <Box sx={row}>
        {parentId !== null ? (
          <>
            <Button startIcon={<ArrowBackIcon />} onClick={onBack}>Projects</Button>
            <Button onClick={() => onOpenTicket(parentId)}>Open parent</Button>
          </>
        ) : (
          <>
            {project && (
              <TextField
                select size="small" label="Project" value={project.id}
                onChange={(e) => setSelection(Number(e.target.value))}
                sx={{ flex: "1 1 240px", maxWidth: { xs: "100%", sm: 420 }, minWidth: 0 }}
              >
                {projects.map((p) => (
                  <MenuItem key={p.id} value={p.id} sx={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>
                    {p.name}{p.archived ? " (archived)" : ""}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {isAdmin && <Button href="?admin=projects">Manage projects</Button>}
            {project && !project.archived && onCreateTicket && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => onCreateTicket(project.id)}>
                New ticket
              </Button>
            )}
          </>
        )}
        <Button
          sx={{ ml: "auto" }} startIcon={<RefreshIcon />}
          onClick={() => { setRefresh((n) => n + 1); onRefresh(); }}
        >
          Refresh
        </Button>
      </Box>
      {projectsError && parentId === null && <Alert severity="error">{projectsError}</Alert>}
      {scope ? (
        <Rollup
          key={parentId === null ? `project-${project?.id}` : `parent-${parentId}`}
          project={project} scope={scope} revision={revision + refresh} onOpenTicket={onOpenTicket}
        />
      ) : projectsLoading ? <LinearProgress /> : !projectsError && (
        <Alert severity="info">No projects yet. An administrator can create one in Projects &amp; contracts.</Alert>
      )}
    </Stack>
  );
}

function Progress({ title, done, total, caption }: {
  title: string; done: number; total: number; caption: string;
}) {
  // Keep 100% reserved for actual completion even when 199/200 rounds up.
  const value = !total ? null : done === total ? 100 : Math.min(99, Math.round(100 * done / total));
  return (
    <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Box sx={{ ...row, justifyContent: "space-between" }}>
        <Typography variant="subtitle2">{title}</Typography>
        <Typography variant="h5" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
          {value === null ? "—" : `${value}%`}
        </Typography>
      </Box>
      {value !== null && (
        <LinearProgress
          variant="determinate" aria-label={title} value={value}
          color={done === total ? "success" : "primary"} sx={{ my: 1, height: 8, borderRadius: 2 }}
        />
      )}
      <Typography variant="body2" color="text.secondary">
        {total ? `${done} of ${total} ${caption}` : "No items to measure"}
      </Typography>
    </Paper>
  );
}

function Rollup({ project, scope, revision, onOpenTicket }: {
  project?: api.Project; scope: api.RollupScope; revision: number; onOpenTicket: Props["onOpenTicket"];
}) {
  const byParent = "parentId" in scope;
  const id = byParent ? scope.parentId : scope.projectId;
  const [filter, setFilter] = useState<api.RollupFilter>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<api.ProjectRollup>();
  const [loadedFilter, setLoadedFilter] = useState<api.RollupFilter>("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setError("");
    setLoading(true);
    const scope = byParent ? { parentId: id } : { projectId: id };
    api.getProjectRollup(scope, page, filter).then((result) => {
      if (!active) return;
      const lastPage = Math.max(1, Math.ceil(result.filteredTotal / result.pageSize));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setData(result);
      setLoadedFilter(filter);
      setLoading(false);
    }).catch((err: Error) => {
      if (!active) return;
      setError(err.message || "Could not load progress.");
      setData(undefined);
      setLoading(false);
    });
    return () => { active = false; };
  }, [byParent, id, filter, page, revision]);

  if (error) return <Alert severity="error">{error} Use Refresh to retry.</Alert>;
  if (!data) return <LinearProgress aria-label="Loading progress" />;

  const filters: [api.RollupFilter, string, number][] = [
    ["all", "All", data.total], ["open", "Open", data.total - data.done],
    ["waiting", "Waiting", data.waiting], ["overdue", "Overdue", data.overdue],
    ["unplanned", "Open without checklist", data.unplanned], ["done", "Done", data.done],
  ];
  const contract = project?.contract;
  return (
    <Stack spacing={2} aria-busy={loading}>
      <Box>
        <Typography variant="overline" color="text.secondary">
          {project ? (project.archived ? "Archived project" : "Project overview") : "Child tickets"}
        </Typography>
        <Typography component="h1" variant="h5" sx={{ fontWeight: 700 }}>{data.name}</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mt: 0.5 }}>
          {project ? "Includes project tickets and their children, counted once each." :
            "Only direct children count, across all projects. The parent is excluded."}
        </Typography>
        {project && (
          <Box sx={{ mt: 1 }}>
            <Typography variant="body2">
              <strong>Team</strong> · {project.members.map(({ user }) => user.displayName || user.username).join(", ") || "No members assigned"}
            </Typography>
            {contract && (
              <Typography variant="body2">
                <strong>{contract.name}</strong>
                {contract.slaPolicy?.enabled && ` · ${contract.slaPolicy.responseMinutes} min response · ${contract.slaPolicy.resolutionMinutes} min resolution`}
              </Typography>
            )}
            {contract?.expectations && (
              <details><summary>Service expectations</summary>
                <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>{contract.expectations}</Typography>
              </details>
            )}
          </Box>
        )}
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
        <Progress title="Ticket progress" done={data.done} total={data.total} caption="resolved or closed" />
        <Progress title="Checklist progress" done={data.checklistDone} total={data.checklistTotal} caption="items checked" />
      </Box>
      <Paper variant="outlined">
        <Box sx={{ p: 2 }}>
          <Typography component="h2" variant="h6">Work queue</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Filters apply to the queue only. Overdue includes missed ticket deadlines and unfinished checklist items past due.
          </Typography>
          <Box role="group" aria-label="Filter tickets" sx={row}>
            {filters.map(([key, label, count]) => (
              <Button
                key={key} size="small" variant={key === filter ? "contained" : "outlined"}
                color={count && key === "overdue" ? "error" : count && key === "waiting" ? "warning" : "primary"}
                aria-pressed={key === filter} onClick={() => { setFilter(key); setPage(1); }}
                sx={{ minHeight: 36 }}
              >
                {label} · {count}
              </Button>
            ))}
          </Box>
        </Box>
        {loading && <LinearProgress aria-label="Updating queue" />}
        {data.page === page && loadedFilter === filter && (
          <>
            {!data.items.length && (
              <Typography sx={{ p: 2 }} color="text.secondary">
                {data.total === 0 ? "No tickets in this group yet." : "No tickets match this filter."}
              </Typography>
            )}
            {data.items.map((item) => (
              <WorkItem key={item.id} item={item} projectId={project?.id} onOpenTicket={onOpenTicket} />
            ))}
            {data.filteredTotal > data.pageSize && (
              <Pagination
                size="small" siblingCount={0} page={page} count={Math.ceil(data.filteredTotal / data.pageSize)}
                onChange={(_event, next) => setPage(next)} sx={{ p: 1, "& ul": { justifyContent: "center" } }}
              />
            )}
          </>
        )}
      </Paper>
    </Stack>
  );
}

function WorkItem({ item, projectId, onOpenTicket }: {
  item: api.ProjectRollup["items"][number]; projectId?: number; onOpenTicket: Props["onOpenTicket"];
}) {
  return (
    <>
      <Divider />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0, 3fr) minmax(0, 2fr)" }, gap: 1, p: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Button
            onClick={() => onOpenTicket(item.id)}
            sx={{ p: 0, minHeight: 36, minWidth: 0, maxWidth: "100%", textTransform: "none", textAlign: "left", justifyContent: "flex-start" }}
          >
            <span>#{item.ticketNumber} · {item.title}</span>
          </Button>
          <Box sx={{ ...row, columnGap: 2 }}>
            <StatusSignal status={item.status} />
            <PrioritySignal priority={item.priority} />
            <Typography variant="body2">{item.assignee || "Unassigned"}</Typography>
            {item.overdue && <Chip color="error" size="small" label="Overdue" />}
            {projectId !== undefined && item.projectId !== projectId && <Chip size="small" label="Linked child" />}
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {item.dueAt && !item.done && `Due ${dateTime.format(new Date(item.dueAt))} · `}
            {item.noteCount} {item.noteCount === 1 ? "note" : "notes"}
            {item.lastNoteAt && ` · Latest ${dateTime.format(new Date(item.lastNoteAt))}`}
          </Typography>
        </Box>
        <Box sx={{ minWidth: 0, alignSelf: "center" }}>
          <Typography variant="subtitle2" color={item.checklistTotal ? "text.primary" : "text.secondary"}>
            {item.checklistTotal ? `${item.checklistDone} of ${item.checklistTotal} checked` : "No checklist"}
          </Typography>
          {item.nextItem && (
            <Typography variant="body2">
              {item.done ? "Unchecked" : "Next"} · {item.nextItem.text}
              {item.nextItem.dueAt && ` · Due ${dateTime.format(new Date(item.nextItem.dueAt))}`}
            </Typography>
          )}
        </Box>
      </Box>
    </>
  );
}
