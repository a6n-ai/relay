import { Note, NoteLabel } from "@foundry/ui/admin/note";

export function SuspendedNotice() {
  return (
    <div className="px-4 pt-3">
      <Note variant="warning">
        <NoteLabel>Workspace suspended.</NoteLabel>
        Members, invites and teams are read-only while the workspace is suspended.
      </Note>
    </div>
  );
}
