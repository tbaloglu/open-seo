import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { SeoTasksPage } from "@/client/features/seo-tasks/SeoTasksPage";
import { pageHead } from "@/client/lib/pageHead";
import {
  SEO_TASK_PRIORITIES,
  SEO_TASK_SIZES,
  SEO_TASK_STATUSES,
} from "@/shared/seo-tasks";

const tasksSearchSchema = z.object({
  status: z.enum(SEO_TASK_STATUSES).optional().catch(undefined),
  priority: z.enum(SEO_TASK_PRIORITIES).optional().catch(undefined),
  size: z.enum(SEO_TASK_SIZES).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/p/$projectId/tasks")({
  head: () => pageHead("Tasks"),
  validateSearch: tasksSearchSchema,
  component: TasksRoute,
});

function TasksRoute() {
  const { projectId } = Route.useParams();
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <SeoTasksPage
      projectId={projectId}
      filters={filters}
      onFiltersChange={(next) =>
        void navigate({ search: (prev) => ({ ...prev, ...next }) })
      }
    />
  );
}
