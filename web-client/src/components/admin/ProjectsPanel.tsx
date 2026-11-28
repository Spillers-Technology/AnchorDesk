import { useCallback, useEffect, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, MenuItem, Stack, Switch, TextField, Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import FolderOutlined from "@mui/icons-material/FolderOutlined";
import TimerOutlined from "@mui/icons-material/TimerOutlined";
import * as api from "../../api/client";
import { useIsPhone } from "../../theme/useIsPhone";
import { AdminPage, SectionCard, useAdminToast } from "./kit";

export default function ProjectsPanel() {
  const [projects, setProjects] = useState<api.Project[]>([]);
  const [contracts, setContracts] = useState<api.Contract[]>([]);
  const [technicians, setTechnicians] = useState<api.Assignee[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editProject, setEditProject] = useState<api.Project | null>();
  const [editContract, setEditContract] = useState<api.Contract | null>();
  const toast = useAdminToast();

  const reload = useCallback(async () => {
    setError("");
    try {
      const [nextProjects, nextContracts, nextTechnicians] = await Promise.all([
        api.listProjects(), api.listContracts(), api.listAssignees(),
      ]);
      setProjects(nextProjects);
      setContracts(nextContracts);
      setTechnicians(nextTechnicians);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  return (
    <AdminPage icon={FolderOutlined} title="Projects & contracts" subtitle="Group tickets by project and set the service expectations they inherit.">
      {error && <Alert severity="error" action={<Button color="inherit" onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      <SectionCard
        icon={FolderOutlined}
        title="Projects"
        action={<Button size="small" startIcon={<AddOutlined />} onClick={() => setEditProject(null)} disabled={loading || !!error}>New project</Button>}
      >
        {loading && <Typography color="text.secondary">Loading projects…</Typography>}
        {!loading && !error && projects.length === 0 && <Typography color="text.secondary">Create a project to group tickets and assign technicians.</Typography>}
        <Stack spacing={1} divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
          {projects.map((project) => (
            <Stack key={project.id} direction="row" spacing={1.5} sx={{ alignItems: "flex-start", justifyContent: "space-between" }}>
              <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography variant="subtitle2">{project.name} {project.archived && <Chip label="Archived" size="small" />}</Typography>
                <Typography variant="body2" color="text.secondary">{project.contract?.name ?? "No contract"}</Typography>
                {project.members.length > 0 && (
                  <Typography variant="body2" color="text.secondary">
                    {project.members.map(({ user }) => user.displayName || user.username).join(", ")}
                  </Typography>
                )}
              </Box>
              <Button size="small" onClick={() => setEditProject(project)} aria-label={`Edit project ${project.name}`}>Edit</Button>
            </Stack>
          ))}
        </Stack>
      </SectionCard>

      <SectionCard
        icon={TimerOutlined}
        title="Contracts"
        action={<Button size="small" startIcon={<AddOutlined />} onClick={() => setEditContract(null)} disabled={loading || !!error}>New contract</Button>}
      >
        {!loading && !error && contracts.length === 0 && <Typography color="text.secondary">Create a contract to set expectations and SLA targets for one or more projects.</Typography>}
        <Stack spacing={1} divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
          {contracts.map((contract) => (
            <Stack key={contract.id} direction="row" spacing={1.5} sx={{ alignItems: "flex-start", justifyContent: "space-between" }}>
              <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography variant="subtitle2">{contract.name}</Typography>
                {contract.slaPolicy?.enabled && (
                  <Typography variant="body2" color="text.secondary">
                    {contract.slaPolicy.responseMinutes} min response · {contract.slaPolicy.resolutionMinutes} min resolution
                  </Typography>
                )}
                {contract.expectations && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-wrap" }}>{contract.expectations}</Typography>}
              </Box>
              <Button size="small" onClick={() => setEditContract(contract)} aria-label={`Edit contract ${contract.name}`}>Edit</Button>
            </Stack>
          ))}
        </Stack>
      </SectionCard>
      {editProject !== undefined && (
        <ProjectEditor
          project={editProject}
          contracts={contracts}
          technicians={technicians}
          onClose={() => setEditProject(undefined)}
          onSave={async (input) => {
            await api.saveProject(editProject?.id, input);
            setEditProject(undefined);
            toast.notify(true, "Project saved");
            await reload();
          }}
        />
      )}
      {editContract !== undefined && (
        <ContractEditor
          contract={editContract}
          onClose={() => setEditContract(undefined)}
          onSave={async (input) => {
            await api.saveContract(editContract?.id, input);
            setEditContract(undefined);
            toast.notify(true, "Contract saved");
            await reload();
          }}
        />
      )}
    </AdminPage>
  );
}

function EditorDialog({ title, onClose, onSave, children }: {
  title: string;
  onClose: () => void;
  onSave: () => Promise<void>;
  children: React.ReactNode;
}) {
  const isPhone = useIsPhone();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={isPhone}
      slotProps={{ paper: { component: "form", onSubmit: async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        try { await onSave(); }
        catch (error) { setError((error as Error).message); }
        finally { setSaving(false); }
      } } }}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {children}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" variant="contained" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}

function ProjectEditor({ project, contracts, technicians, onClose, onSave }: {
  project: api.Project | null;
  contracts: api.Contract[];
  technicians: api.Assignee[];
  onClose: () => void;
  onSave: (input: api.ProjectInput) => Promise<void>;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [contractId, setContractId] = useState(project?.contract?.id.toString() ?? "");
  const [members, setMembers] = useState(project?.members.map(({ user }) => user) ?? []);
  const options = [...technicians, ...members.filter((member) => !technicians.some((tech) => tech.id === member.id))];
  const [archived, setArchived] = useState(project?.archived ?? false);
  return (
    <EditorDialog
      title={project ? "Edit project" : "New project"}
      onClose={onClose}
      onSave={() => onSave({ name: name.trim(), contractId: contractId === "" ? null : Number(contractId), archived, memberIds: members.map((user) => user.id) })}
    >
      <TextField autoFocus required label="Project name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
      <TextField
        select
        label="Contract"
        value={contractId}
        onChange={(e) => setContractId(e.target.value)}
        helperText={project ? "Tickets inherit this contract when added to the project." : undefined}
        slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
      >
        <MenuItem value="">No contract</MenuItem>
        {contracts.map((contract) => <MenuItem key={contract.id} value={String(contract.id)}>{contract.name}</MenuItem>)}
      </TextField>
      <Autocomplete
        multiple
        options={options}
        value={members}
        onChange={(_, users) => setMembers(users)}
        isOptionEqualToValue={(option, user) => option.id === user.id}
        getOptionLabel={(user) => user.displayName || user.username}
        renderInput={(params) => <TextField {...params} label="Technicians" />}
      />
      {project && <FormControlLabel control={<Switch checked={archived} onChange={(e) => setArchived(e.target.checked)} />} label="Archive project" />}
    </EditorDialog>
  );
}

function ContractEditor({ contract, onClose, onSave }: {
  contract: api.Contract | null;
  onClose: () => void;
  onSave: (input: api.ContractInput) => Promise<void>;
}) {
  const [name, setName] = useState(contract?.name ?? "");
  const [expectations, setExpectations] = useState(contract?.expectations ?? "");
  const [applySla, setApplySla] = useState(contract?.slaPolicy?.enabled ?? false);
  const [response, setResponse] = useState(contract?.slaPolicy?.responseMinutes.toString() ?? "");
  const [resolution, setResolution] = useState(contract?.slaPolicy?.resolutionMinutes.toString() ?? "");
  return (
    <EditorDialog
      title={contract ? "Edit contract" : "New contract"}
      onClose={onClose}
      onSave={() => onSave({
        name: name.trim(),
        expectations: expectations.trim() || null,
        sla: applySla ? { responseMinutes: Number(response), resolutionMinutes: Number(resolution) } : null,
      })}
    >
      <TextField autoFocus required label="Contract name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
      <TextField
        label="Service expectations"
        multiline
        minRows={3}
        value={expectations}
        onChange={(e) => setExpectations(e.target.value)}
        slotProps={{ htmlInput: { maxLength: 10_000 } }}
      />
      <FormControlLabel
        control={<Switch checked={applySla} onChange={(e) => setApplySla(e.target.checked)} />}
        label="Use contract SLA targets"
      />
      {applySla && (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField required type="number" label="Response (minutes)" value={response} onChange={(e) => setResponse(e.target.value)} slotProps={{ htmlInput: { min: 1, step: 1 } }} />
          <TextField required type="number" label="Resolution (minutes)" value={resolution} onChange={(e) => setResolution(e.target.value)} slotProps={{ htmlInput: { min: Number(response) || 1, step: 1 } }} />
        </Stack>
      )}
    </EditorDialog>
  );
}
