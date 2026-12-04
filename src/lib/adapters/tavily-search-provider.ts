import { Clock, systemClock } from "../temporal/clock";
import { SearchProvider } from "../ports";
import { SearchOptions, SearchResult, searchWeb } from "../tavily";

export class TavilySearchProvider implements SearchProvider {
  constructor(
    private readonly clock: Clock = systemClock,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  searchWeb(
    query: string,
    options: SearchOptions,
    apiKeyOverride?: string
  ): Promise<SearchResult> {
    return searchWeb(query, options, apiKeyOverride, {
      clock: this.clock,
      fetchFn: this.fetchFn,
    });
  }
}

