import { useId } from "react";
import { Box, FormControl, InputLabel, MenuItem, Select, Typography } from "@mui/material";
import CheckRounded from "@mui/icons-material/CheckRounded";
import PersonOutlineRounded from "@mui/icons-material/PersonOutlineRounded";
import type { Assignee } from "../api/client";
import UserAvatar from "./UserAvatar";

type Assignment = number | "";
type Props = {
  people: Assignee[];
  currentUserId?: number;
  disabled?: boolean;
  savedName?: string;
} & (
  | { bulk?: false; value: Assignment; onChange: (id: Assignment) => void }
  | { bulk: true; value: Assignment | "unchanged"; onChange: (id: Assignment | "unchanged") => void }
);

const nameOf = (person: Assignee) => person.displayName?.trim() || person.username;
const roleNames: Record<string, string> = { admin: "Admin", technician: "Technician", workspace_owner: "Workspace owner" };

function Person({ person, compact, me }: { person: Assignee; compact?: boolean; me: boolean }) {
  const name = nameOf(person);
  const role = roleNames[person.role] ?? person.role;
  return (
    <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 1, flex: 1, minWidth: 0 }}>
      <UserAvatar name={name} src={person.avatarUrl} size={compact ? 24 : 34} />
      <Box component="span" sx={{ minWidth: 0 }}>
        <Typography component="span" variant="body2" noWrap title={name} sx={{ display: "block", fontWeight: 600 }}>
          {name}
        </Typography>
        {!compact && (
          <Typography component="span" variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
            {role}{name !== person.username && ` · ${person.username}`}
          </Typography>
        )}
      </Box>
      {me && <Typography component="span" variant="caption" sx={{ fontWeight: 600, color: "primary.main" }}>You</Typography>}
    </Box>
  );
}

export default function AssigneeSelect(props: Props) {
  const label = useId();
  const { value, people, currentUserId } = props;
  const selected = people.find(person => person.id === value);
  // Keep the saved owner visible while the directory loads or if the account is inactive.
  const missing = typeof value === "number" && !selected;
  const fallback = props.savedName || "Current assignee";
  const unassigned = (
    <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 1, color: "text.secondary", typography: "body2" }}>
      <PersonOutlineRounded sx={{ width: 24 }} />Unassigned
    </Box>
  );
  return (
    <FormControl fullWidth size={props.bulk ? "medium" : "small"} disabled={props.disabled} sx={{ minWidth: 0 }}>
      <InputLabel id={label} shrink>Assignee</InputLabel>
      <Select<Assignment | "unchanged">
        labelId={label} label="Assignee" displayEmpty notched value={value}
        onChange={event => {
          const next = event.target.value;
          if (next === "unchanged") {
            if (props.bulk) props.onChange(next);
          } else props.onChange(next === "" ? "" : Number(next));
        }}
        renderValue={() => {
          if (value === "unchanged") return "Leave unchanged";
          if (missing) return fallback;
          return selected ? <Person person={selected} compact me={selected.id === currentUserId} /> : unassigned;
        }}
        MenuProps={{ slotProps: { paper: { sx: { maxHeight: "min(360px, 60dvh)" } } } }}
      >
        {props.bulk && <MenuItem value="unchanged">Leave unchanged</MenuItem>}
        <MenuItem value="" sx={{ minHeight: 44 }}>{unassigned}</MenuItem>
        {missing && <MenuItem value={value} disabled>{fallback}</MenuItem>}
        {people.map(person => (
          <MenuItem key={person.id} value={person.id} sx={{ gap: 1.25, minHeight: 52 }}>
            <Person person={person} me={person.id === currentUserId} />
            {person.id === value && <CheckRounded color="primary" fontSize="small" />}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
