import {
  GSC_DEVICES,
  SEARCH_PERFORMANCE_RANGES,
  SEARCH_PERFORMANCE_TYPES,
  effectiveSearchScope,
  searchTypeSupportsGenerativeAi,
  type SearchPerformanceType,
  type SearchPerformanceDateRange,
  type SearchPerformanceDevice,
  type SearchPerformanceSearch,
} from "@/types/schemas/search-performance";
import type { GscSearchScope } from "@/shared/gsc";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";

export const DATE_RANGE_LABELS: Record<SearchPerformanceDateRange, string> = {
  last_7_days: "Last 7 days",
  last_28_days: "Last 28 days",
  last_3_months: "Last 3 months",
};
const RANGE_OPTIONS = SEARCH_PERFORMANCE_RANGES.map((value) => ({
  value,
  label: DATE_RANGE_LABELS[value],
}));

const TYPE_LABELS: Record<SearchPerformanceType, string> = {
  web: "Web search",
  discover: "Discover",
  googleNews: "Google News",
};
const TYPE_OPTIONS = SEARCH_PERFORMANCE_TYPES.map((value) => ({
  value,
  label: TYPE_LABELS[value],
}));

function isSearchType(value: string): value is SearchPerformanceType {
  return SEARCH_PERFORMANCE_TYPES.some((option) => option === value);
}

const SCOPE_OPTIONS: { value: GscSearchScope; label: string }[] = [
  { value: "overall", label: "All results" },
  { value: "generativeAi", label: "AI search" },
];

const DEVICE_LABELS: Record<SearchPerformanceDevice, string> = {
  DESKTOP: "Desktop",
  MOBILE: "Mobile",
  TABLET: "Tablet",
};
const DEVICE_OPTIONS = GSC_DEVICES.map((value) => ({
  value,
  label: DEVICE_LABELS[value],
}));

// Sentinel for "no filter" in the selects; never written to the URL.
const ALL = "ALL";
const DEVICE_ITEMS = [{ value: ALL, label: "All devices" }, ...DEVICE_OPTIONS];

function isDateRange(value: string): value is SearchPerformanceDateRange {
  return SEARCH_PERFORMANCE_RANGES.some((option) => option === value);
}

function isDevice(value: string): value is SearchPerformanceDevice {
  return GSC_DEVICES.some((option) => option === value);
}

/** Search type, AI search, device, country, and date range selects for the whole page. */
export function SearchPerformanceSelects({
  search,
  countries,
  onSearchChange,
}: {
  search: SearchPerformanceSearch;
  countries: { key: string }[];
  onSearchChange: (update: Partial<SearchPerformanceSearch>) => void;
}) {
  const type = search.type ?? "web";
  const device = search.device ?? ALL;
  const country = search.country ?? ALL;
  const range = search.range ?? "last_28_days";
  const countryItems = [
    { value: ALL, label: "All countries" },
    ...(country !== ALL && !countries.some((row) => row.key === country)
      ? [{ value: country, label: country.toUpperCase() }]
      : []),
    ...countries.map((row) => ({
      value: row.key,
      label: row.key.toUpperCase(),
    })),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        items={TYPE_OPTIONS}
        value={type}
        onValueChange={(value) => {
          if (value == null || !isSearchType(value)) return;
          // Discover and Google News have no queries: drop the query filter
          // and the query tabs along with the switch. Discover has no device
          // filter either.
          onSearchChange({
            type: value === "web" ? undefined : value,
            tab: undefined,
            page: undefined,
            queryText: undefined,
            queryMatch: undefined,
            ...(value === "discover" ? { device: undefined } : {}),
          });
        }}
      >
        <SelectTrigger size="sm" className="w-36" aria-label="Search type">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TYPE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {searchTypeSupportsGenerativeAi(type) ? (
        <Select
          items={SCOPE_OPTIONS}
          value={effectiveSearchScope(type, search.scope)}
          onValueChange={(value) => {
            if (value == null) return;
            // AI search has no queries: drop the query filter and the query
            // tabs along with the switch.
            onSearchChange({
              scope: value === "generativeAi" ? value : undefined,
              tab: undefined,
              page: undefined,
              queryText: undefined,
              queryMatch: undefined,
            });
          }}
        >
          <SelectTrigger size="sm" className="w-36" aria-label="Search results">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SCOPE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {search.type === "discover" ? null : (
        <Select
          items={DEVICE_ITEMS}
          value={device}
          onValueChange={(value) => {
            if (value == null) return;
            onSearchChange({
              page: undefined,
              device: isDevice(value) ? value : undefined,
            });
          }}
        >
          <SelectTrigger size="sm" className="w-36" aria-label="Device filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DEVICE_ITEMS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select
        items={countryItems}
        value={country}
        onValueChange={(value) => {
          if (value == null) return;
          onSearchChange({
            page: undefined,
            country: value === ALL ? undefined : value,
          });
        }}
      >
        <SelectTrigger size="sm" className="w-36" aria-label="Country filter">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {countryItems.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <DateRangeSelect
        value={range}
        onChange={(value) => onSearchChange({ page: undefined, range: value })}
        triggerClassName="w-36"
      />
    </div>
  );
}

export function DateRangeSelect({
  value,
  onChange,
  triggerClassName,
}: {
  value: SearchPerformanceDateRange;
  onChange: (value: SearchPerformanceDateRange) => void;
  triggerClassName?: string;
}) {
  return (
    <Select
      items={RANGE_OPTIONS}
      value={value}
      onValueChange={(next) => {
        if (next != null && isDateRange(next)) onChange(next);
      }}
    >
      <SelectTrigger
        size="sm"
        className={triggerClassName}
        aria-label="Date range"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {RANGE_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
