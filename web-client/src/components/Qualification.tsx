import { Box, Button, Divider, MenuItem, TextField, Typography } from "@mui/material";
import type { CustomFieldDef } from "../api/client";

type Values = Record<string, unknown>;
export function classificationPatch(key: string, value: string) {
  const patch: Record<string, string | null> = { [key]: value || null };
  if (key === "ad_category") patch.ad_subcategory = null;
  if (key === "ad_category" || key === "ad_subcategory") patch.ad_item = null;
  return patch;
}

export function suggestedPriority(values: Values) {
  const levels = ["Low", "Medium", "High"];
  const impact = levels.indexOf(String(values.ad_impact));
  const urgency = levels.indexOf(String(values.ad_urgency));
  if (impact < 0 || urgency < 0) return null;
  return ["Low", "Medium", "Medium", "High", "Critical"][impact + urgency];
}

export default function Qualification({ defs, values, onChange, disabled, onPriority, priority, filter = false }: {
  defs: CustomFieldDef[];
  values: Values;
  onChange: (patch: Record<string, string | null>) => void;
  disabled?: boolean;
  onPriority?: (value: string) => void;
  priority?: string;
  filter?: boolean;
}) {
  const policy = defs.find(d => d.qualification)?.qualification;
  if (!policy) return null;
  const paths = policy.paths.filter(p => p.category === values.ad_category);
  const items = paths.find(p => p.subcategory === values.ad_subcategory)?.items ?? [];
  const suggestion = suggestedPriority(values);
  return (
    <>
      <Divider><Typography variant="overline">Classification</Typography></Divider>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 155px),1fr))" }}>
        {defs.filter(d => d.managed).map(d => {
          const value = String(values[d.key] ?? "");
          let options = d.options ?? [];
          if (d.key === "ad_subcategory" && (!filter || values.ad_category)) options = paths.map(p => p.subcategory);
          if (d.key === "ad_item" && (!filter || values.ad_category)) {
            options = filter && !values.ad_subcategory ? [...new Set(paths.flatMap(p => p.items))] : items;
            if (!options.length && !value) return null;
          }
          return (
            <TextField key={d.key} select size="small" fullWidth label={d.label} value={value}
              disabled={disabled || (!options.length && !value)}
              onChange={e => onChange(classificationPatch(d.key, e.target.value))}>
              <MenuItem value="">{filter ? "Any" : "Unassigned"}</MenuItem>
              {value && !options.includes(value) && <MenuItem disabled value={value}>{value} (previous)</MenuItem>}
              {options.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>)}
            </TextField>
          );
        })}
      </Box>
      {!filter && policy.requireOnResolve && (
        <Typography variant="caption">Local tickets need a category, subcategory and resolution code to resolve or close.</Typography>
      )}
      {suggestion && onPriority && (
        <Button size="small" variant="outlined" disabled={disabled || priority === suggestion}
          onClick={() => onPriority(suggestion)}>
          {priority === suggestion ? "Priority matches" : "Apply suggested priority"} · {suggestion}
        </Button>
      )}
    </>
  );
}
