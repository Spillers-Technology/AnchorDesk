import { Box } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import { initials } from "./initials";

interface Props {
  name: string;
  src?: string | null;
  size?: number;
}

export default function UserAvatar({ name, src, size = 32 }: Props) {
  const { palette } = useTheme();
  const hues = [palette.primary, palette.secondary, palette.success, palette.warning];
  const color = hues[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % hues.length].main;

  // Initials are decorative so keyboard search in a menu starts with the
  // actual name. Use one lazy image per visible row, including on a slow link.
  return (
    <Box component="span" aria-hidden="true" data-initials={initials(name)} sx={{
      display: "grid", placeItems: "center", flexShrink: 0, borderRadius: "50%", position: "relative", overflow: "hidden",
      width: size, height: size, fontSize: size * 0.41, fontWeight: 700,
      bgcolor: alpha(color, 0.16), color: palette.mode === "dark" ? palette.text.primary : palette.grey[900],
      "&::before": { content: "attr(data-initials)" },
      // A transparent PNG must not show the initials through the portrait.
      "& img[data-loaded]": { bgcolor: "background.paper" },
    }}>
      {src && (
        <img key={src} alt="" src={src} loading="lazy" decoding="async"
          onLoad={event => { event.currentTarget.dataset.loaded = "true"; }}
          onError={event => { event.currentTarget.hidden = true; }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      )}
    </Box>
  );
}
