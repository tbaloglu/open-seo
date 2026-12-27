import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Btn, Seg } from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { Textarea } from "@/client/components/ui/textarea";
import {
  SEO_TASK_PRIORITY_LABELS,
  SEO_TASK_STATUS_LABELS,
  SEO_TASK_STATUSES,
  type SeoTask,
  type SeoTaskStatus,
} from "@/shared/seo-tasks";

type TaskUpdate = { status?: SeoTaskStatus; outcomeNote?: string | null };

/** One task: what to do and why, its status, and the details on demand. */
export function TaskRow({
  task,
  projectId,
  open,
  onToggle,
  updating,
  onUpdate,
}: {
  task: SeoTask;
  projectId: string;
  open: boolean;
  onToggle: () => void;
  updating: boolean;
  /** Missing for a viewer, who sees the task but cannot change it. */
  onUpdate?: (fields: TaskUpdate) => void;
}) {
  return (
    <article className="tk-task">
      <div className="tk-task-head">
        <div>
          <h3>{task.title}</h3>
          <div className="tk-meta">
            {task.code ? <span>{task.code}</span> : null}
            <span data-priority={task.priority}>
              {SEO_TASK_PRIORITY_LABELS[task.priority]}
            </span>
            {task.size ? <span>Size {task.size}</span> : null}
          </div>
        </div>
        {onUpdate ? (
          <Seg
            size="sm"
            label="Status"
            value={task.status}
            onChange={(status) => {
              if (status !== task.status) onUpdate({ status });
            }}
            options={SEO_TASK_STATUSES.map((status) => ({
              value: status,
              label: SEO_TASK_STATUS_LABELS[status],
              disabled: updating,
            }))}
          />
        ) : null}
      </div>
      {task.description ? <p className="tk-text">{task.description}</p> : null}
      <Detail label="Outcome" text={open ? null : task.outcomeNote} />
      <div className="tk-details">
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          aria-expanded={open}
          onClick={onToggle}
        >
          {open ? "Hide details" : "Details"}
        </button>
        {open ? (
          <TaskDetails
            task={task}
            projectId={projectId}
            updating={updating}
            onUpdate={onUpdate}
          />
        ) : null}
      </div>
    </article>
  );
}

function TaskDetails({
  task,
  projectId,
  updating,
  onUpdate,
}: {
  task: SeoTask;
  projectId: string;
  updating: boolean;
  onUpdate?: (fields: TaskUpdate) => void;
}) {
  return (
    <>
      <Detail label="Evidence" text={task.evidence} />
      <Detail label="Expected impact" text={task.expectedImpact} />
      {task.affectedUrls.length > 0 ? (
        <div className="tk-detail">
          <b>Affected URLs</b>
          <ul>
            {task.affectedUrls.map((url) => (
              <li key={url}>
                <SafeExternalLink url={url} label={url} className="tk-link" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {task.sourceReportId ? (
        <Link
          to="/p/$projectId/reports/$reportId"
          params={{ projectId, reportId: task.sourceReportId }}
          className="tk-link"
        >
          Open source report
        </Link>
      ) : null}
      <p className="tk-meta">
        <span>Added {task.createdAt.slice(0, 10)}</span>
        <span>Status changed {task.statusChangedAt.slice(0, 10)}</span>
        {task.doneAt ? <span>Done {task.doneAt.slice(0, 10)}</span> : null}
      </p>
      {onUpdate ? (
        <OutcomeEditor
          // A saved note from elsewhere resets the draft.
          key={task.outcomeNote ?? ""}
          task={task}
          saving={updating}
          onSave={(note) => onUpdate({ outcomeNote: note })}
        />
      ) : (
        <Detail label="Outcome" text={task.outcomeNote} />
      )}
    </>
  );
}

function Detail({ label, text }: { label: string; text: string | null }) {
  if (!text) return null;
  return (
    <div className="tk-detail">
      <b>{label}</b>
      <p className="tk-text">{text}</p>
    </div>
  );
}

function OutcomeEditor({
  task,
  saving,
  onSave,
}: {
  task: SeoTask;
  saving: boolean;
  onSave: (note: string) => void;
}) {
  const [draft, setDraft] = useState(task.outcomeNote ?? "");
  const changed = draft.trim() !== (task.outcomeNote ?? "");
  return (
    <form
      className="tk-detail"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <label className="o-hint" htmlFor={`outcome-${task.id}`}>
        Outcome note
      </label>
      <Textarea
        id={`outcome-${task.id}`}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="What changed after this was done (before/after numbers, dates)."
        rows={3}
      />
      <div>
        <Btn type="submit" size="sm" pending={saving} disabled={!changed}>
          Save note
        </Btn>
      </div>
    </form>
  );
}
