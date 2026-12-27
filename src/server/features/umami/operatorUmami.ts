import { dayRangeMs } from "@/server/features/analytics/analyticsDates";
import { numberOrNull } from "@/server/features/analytics/keyProviderReports";
import { ORGANIC_CHANNEL } from "@/server/features/umami/services/umamiReportSupport";
import {
  getOptionalEnvValue,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { createUmamiClient } from "@/server/lib/umamiClient";

// The Umami the operator runs beside this install (UMAMI_HOST and
// UMAMI_API_KEY). It needs no connection per project: a project reads the
// website tracked on its own domain. It is separate from the Umami a member
// connects in the settings, and never becomes the active analytics provider.

/** Enough for every channel Umami knows. */
const CHANNEL_LIMIT = 50;

const bareHost = (domain: string) => domain.toLowerCase().replace(/^www\./, "");

/**
 * Reads organic visits of the website tracked on `domain`. Null when the
 * operator has no Umami here or it tracks no such website.
 */
export async function operatorUmamiSite(domain: string, timeZone: string) {
  const [host, apiKey, hosted] = await Promise.all([
    getOptionalEnvValue("UMAMI_HOST"),
    getOptionalEnvValue("UMAMI_API_KEY"),
    // One key for every organization is only right where one operator owns
    // them all.
    isHostedServerAuthMode(),
  ]);
  if (!host || !apiKey || hosted) return null;
  const client = createUmamiClient({
    host,
    auth: { apiKey },
    operatorHost: true,
  });
  const websites = await client.listWebsites();
  const website = websites.find(
    (site) => site.domain && bareHost(site.domain) === bareHost(domain),
  );
  if (!website) return null;

  /** Visits over the days, from every channel and from organic search. */
  return async (days: { start: string; end: string }) => {
    const channels = await client.metrics(website.id, {
      type: "channel",
      range: {
        ...dayRangeMs({ startDate: days.start, endDate: days.end }, timeZone),
        timeZone,
      },
      limit: CHANNEL_LIMIT,
    });
    let all = 0;
    let organic = 0;
    for (const channel of channels) {
      const visits = numberOrNull(channel.visits) ?? 0;
      all += visits;
      if (channel.name === ORGANIC_CHANNEL) organic += visits;
    }
    return { all, organic };
  };
}
