import { Note } from "../kit/note";

export function SuspendedBanner() {
  return (
    <div className="px-4 pt-3">
      <Note variant="error" fill role="status">
        Workspace suspended
      </Note>
    </div>
  );
}
