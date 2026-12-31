import { createContext, useContext, useEffect, useRef, useState } from "react";
import ConfirmDialog from "./admin/ConfirmDialog";

// Register in memory only. Switching sections preserves work, leaving the
// ticket (including via a parent or child) needs an explicit discard.
const Drafts = createContext<Set<symbol> | null>(null);
export const TicketDrafts = Drafts.Provider;

export function useTicketDraft(dirty: boolean) {
  const drafts = useContext(Drafts);
  useEffect(() => {
    if (!drafts || !dirty) return;
    const key = Symbol();
    drafts.add(key);
    return () => { drafts.delete(key); };
  }, [drafts, dirty]);
}

export function useTicketExit() {
  const drafts = useRef(new Set<symbol>()).current;
  const [pending, setPending] = useState<(() => void) | null>(null);
  const leave = (action: () => void) => {
    if (drafts.size) setPending(() => action);
    else action();
  };
  const confirmation = (
    <ConfirmDialog
      open={!!pending}
      title="Discard unsaved work?"
      body="Leaving this ticket will discard your drafts. Cancel to keep working."
      confirmLabel="Discard and leave"
      onCancel={() => setPending(null)}
      onConfirm={() => {
        setPending(null);
        pending?.();
      }}
    />
  );
  return { drafts, leave, confirmation };
}
