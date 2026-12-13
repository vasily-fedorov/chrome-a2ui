export function isDataPart(part: unknown): part is { kind: "data"; data: unknown } {
  return !!part && typeof part === "object" && (part as { kind?: unknown }).kind === "data";
}

export function partsToMessages(parts: unknown): unknown[] {
  if (!Array.isArray(parts)) return [];
  const out: unknown[] = [];
  for (const part of parts) {
    if (!isDataPart(part)) continue;
    const data = part.data;
    if (Array.isArray(data)) out.push(...data);
    else if (data !== undefined && data !== null) out.push(data);
  }
  return out;
}

export function textFromParts(parts: unknown): string | undefined {
  if (!Array.isArray(parts)) return undefined;
  const texts = parts
    .filter((part) => !!part && typeof part === "object" && (part as { kind?: unknown }).kind === "text")
    .map((part) => String((part as { text?: unknown }).text ?? ""))
    .filter(Boolean);
  return texts.length ? texts.join("\n") : undefined;
}

export function a2aPayloadToMessages(payload: unknown): unknown[] {
  if (!payload || typeof payload !== "object") return [];
  const envelope = payload as Record<string, unknown>;
  if (envelope.error) return [];
  const result = (envelope.result ?? payload) as Record<string, unknown> | undefined;
  if (!result || typeof result !== "object") return [];

  const out: unknown[] = [];
  const push = (parts: unknown) => out.push(...partsToMessages(parts));

  switch (result.kind) {
    case "task": {
      const status = result.status as Record<string, unknown> | undefined;
      const message = status?.message as Record<string, unknown> | undefined;
      push(message?.parts);
      const artifacts = result.artifacts;
      if (Array.isArray(artifacts)) {
        for (const artifact of artifacts) push((artifact as Record<string, unknown>)?.parts);
      }
      break;
    }
    case "message":
      push(result.parts);
      break;
    case "status-update": {
      const status = result.status as Record<string, unknown> | undefined;
      const message = status?.message as Record<string, unknown> | undefined;
      push(message?.parts);
      break;
    }
    case "artifact-update": {
      const artifact = result.artifact as Record<string, unknown> | undefined;
      push(artifact?.parts);
      break;
    }
    default:
      break;
  }
  return out;
}
