import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { DEFAULT_SERP_DEVICE } from "@/types/schemas/keywords";

export type SerpDevice = "desktop" | "mobile";

/**
 * The device a SERP panel reads: the project's default until the user switches.
 * The choice belongs to the project it was made in, so switching projects goes
 * back to that project's default.
 */
export function useSerpDevice(projectId: string) {
  const [chosen, setChosen] = useState<{
    projectId: string;
    device: SerpDevice;
  } | null>(null);
  const chosenDevice = chosen?.projectId === projectId ? chosen.device : null;
  const projectsQuery = useQuery(projectsQueryOptions());
  const project = projectsQuery.data?.find((entry) => entry.id === projectId);
  const chooseDevice = useCallback(
    (device: SerpDevice) => setChosen({ projectId, device }),
    [projectId],
  );
  return {
    serpDevice: chosenDevice ?? project?.defaultDevice ?? DEFAULT_SERP_DEVICE,
    // Every read is billed, so none starts on a guessed device: wait for the
    // project's default unless the user picked one.
    deviceKnown: chosenDevice !== null || !projectsQuery.isPending,
    chooseDevice,
    projectLanguage: project?.languageCode ?? "en",
  };
}
