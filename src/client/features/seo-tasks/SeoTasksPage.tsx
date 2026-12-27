import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ListChecksIcon, WarningIcon } from "@phosphor-icons/react";
import {
  Btn,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
  SkeletonRows,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { TaskRow } from "@/client/features/seo-tasks/TaskRow";
import { useReadOnly } from "@/client/features/team/readOnly";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { listSeoTasks, updateSeoTask } from "@/serverFunctions/seo-tasks";
import {
  SEO_TASK_PRIORITIES,
  SEO_TASK_PRIORITY_LABELS,
  SEO_TASK_SIZES,
  SEO_TASK_STATUS_LABELS,
  SEO_TASK_STATUSES,
  type SeoTaskPriority,
  type SeoTaskSize,
  type SeoTaskStatus,
} from "@/shared/seo-tasks";

type SeoTaskFilters = {
  status?: SeoTaskStatus;
  priority?: SeoTaskPriority;
  size?: SeoTaskSize;
};

// Groups in working order: what is underway first, closed work last.
const GROUP_ORDER: SeoTaskStatus[] = [
  "in_progress",
  "selected",
  "proposed",
  "done",
  "dropped",
];

const ALL = "all";

const seoTasksKey = (projectId: string) => ["seo-tasks", projectId] as const;

function FilterSelect<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: readonly T[];
  labels?: Record<T, string>;
  onChange: (value: T | undefined) => void;
}) {
  const items = [
    { value: ALL, label: `All ${label.toLowerCase()}` },
    ...options.map((option) => ({
      value: option,
      label: labels?.[option] ?? option,
    })),
  ];
  return (
    <Select
      items={items}
      value={value ?? ALL}
      onValueChange={(next) => {
        if (next == null) return;
        onChange(options.find((option) => option === next));
      }}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SeoTasksPage({
  projectId,
  filters,
  onFiltersChange,
}: {
  projectId: string;
  filters: SeoTaskFilters;
  onFiltersChange: (filters: Partial<SeoTaskFilters>) => void;
}) {
  return (
    <div className="o-area-tasks">
      <PageFrame
        head={
          <PageHead
            title="Tasks"
            description="SEO work your agents proposed, and what came of it."
            actions={
              <>
                <FilterSelect
                  label="Statuses"
                  value={filters.status}
                  options={SEO_TASK_STATUSES}
                  labels={SEO_TASK_STATUS_LABELS}
                  onChange={(status) => onFiltersChange({ status })}
                />
                <FilterSelect
                  label="Priorities"
                  value={filters.priority}
                  options={SEO_TASK_PRIORITIES}
                  labels={SEO_TASK_PRIORITY_LABELS}
                  onChange={(priority) => onFiltersChange({ priority })}
                />
                <FilterSelect
                  label="Sizes"
                  value={filters.size}
                  options={SEO_TASK_SIZES}
                  onChange={(size) => onFiltersChange({ size })}
                />
              </>
            }
          />
        }
      >
        <TaskGroups projectId={projectId} filters={filters} />
      </PageFrame>
    </div>
  );
}

function TaskGroups({
  projectId,
  filters,
}: {
  projectId: string;
  filters: SeoTaskFilters;
}) {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const tasksQuery = useQuery({
    queryKey: [...seoTasksKey(projectId), filters],
    queryFn: () =>
      listSeoTasks({
        data: {
          projectId,
          statuses: filters.status ? [filters.status] : undefined,
          priorities: filters.priority ? [filters.priority] : undefined,
          sizes: filters.size ? [filters.size] : undefined,
        },
      }),
    // Agents add tasks over MCP; show the list as it is now.
    staleTime: 0,
  });
  // One task shows its details at a time.
  const [openId, setOpenId] = useState<string | null>(null);
  const updateMutation = useMutation({
    mutationFn: (input: {
      taskId: string;
      status?: SeoTaskStatus;
      outcomeNote?: string | null;
    }) => updateSeoTask({ data: { projectId, ...input } }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: seoTasksKey(projectId) }),
    onError: (error) =>
      toast.error(getStandardErrorMessage(error, "Couldn't update the task.")),
  });

  const data = tasksQuery.data;
  if (!data) {
    return (
      <Panel>
        {tasksQuery.isError ? (
          <SectionMessage
            icon={WarningIcon}
            tone="bad"
            title="Couldn't load the tasks"
            actions={
              <Btn
                size="sm"
                pending={tasksQuery.isFetching}
                onClick={() => void tasksQuery.refetch()}
              >
                Try again
              </Btn>
            }
          >
            {getStandardErrorMessage(
              tasksQuery.error,
              "Something went wrong. Try again in a moment.",
            )}
          </SectionMessage>
        ) : (
          <SkeletonRows label="Loading tasks" />
        )}
      </Panel>
    );
  }

  if (data.tasks.length === 0) {
    const filtered = filters.status || filters.priority || filters.size;
    return (
      <Panel>
        {filtered ? (
          <SectionMessage
            icon={ListChecksIcon}
            title="No tasks match these filters"
          />
        ) : (
          <SectionMessage
            icon={ListChecksIcon}
            size="page"
            title="No tasks yet"
          >
            Agents add them with the save_seo_tasks tool when they write a
            report.
          </SectionMessage>
        )}
      </Panel>
    );
  }

  return (
    <>
      {GROUP_ORDER.map((status) => {
        const tasks = data.tasks.filter((task) => task.status === status);
        if (tasks.length === 0) return null;
        return (
          <Panel key={status} labelledBy={`tasks-${status}`}>
            <PanelHead
              id={`tasks-${status}`}
              title={SEO_TASK_STATUS_LABELS[status]}
              count={data.countsByStatus[status] ?? tasks.length}
            />
            {tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                projectId={projectId}
                open={openId === task.id}
                onToggle={() =>
                  setOpenId((current) => (current === task.id ? null : task.id))
                }
                updating={
                  updateMutation.isPending &&
                  updateMutation.variables.taskId === task.id
                }
                onUpdate={
                  readOnly
                    ? undefined
                    : (fields) =>
                        updateMutation.mutate({ taskId: task.id, ...fields })
                }
              />
            ))}
          </Panel>
        );
      })}
      {data.hasMore ? (
        <p className="o-hint">
          Showing the first {data.tasks.length} of {data.total} tasks. Narrow
          the filters to see the rest.
        </p>
      ) : null}
    </>
  );
}
