import { Autocomplete, TextField } from "@mui/material";

type ProjectOption = { id: number; name: string; archived: boolean };

interface Props {
  projects: ProjectOption[];
  value: ProjectOption | null;
  onChange: (project: ProjectOption | null) => void;
  disabled?: boolean;
}

export default function ProjectPicker({ projects, value, onChange, disabled }: Props) {
  return (
    <Autocomplete
      size="small"
      disabled={disabled}
      options={value && !projects.some((p) => p.id === value.id) ? [...projects, value] : projects}
      value={value}
      onChange={(_, project) => onChange(project)}
      getOptionLabel={(p) => p.archived ? `${p.name} (archived)` : p.name}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      getOptionDisabled={(p) => p.archived}
      renderInput={(params) => <TextField {...params} label="Project" placeholder="No project" />}
    />
  );
}
