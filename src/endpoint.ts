export interface ResolveEndpointInput {
  saved?: { endpoint?: string };
  cardUrl?: string;
  href: string;
}

export function resolveEndpoint(input: ResolveEndpointInput): string {
  const candidates = [input.saved?.endpoint, input.cardUrl];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return input.href;
}
