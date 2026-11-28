import { marked } from "marked";

export function isRichDescription(value: string): boolean {
  return marked.lexer(value).find((token) => token.type !== "space")?.type === "html";
}

export function renderTicketDescription(value: string): string {
  if (!value.trim()) return "";
  if (isRichDescription(value)) return value;
  return marked.parse(value, { async: false, gfm: true, breaks: true });
}
