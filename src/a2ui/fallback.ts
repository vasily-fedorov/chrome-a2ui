export interface FallbackContext {
  knownTypes: ReadonlySet<string>;
  usedIds: ReadonlySet<string>;
}

const FENCE = "```";

function idCandidates(
  id: string,
  used: ReadonlySet<string>,
): { inner: string; title: string; json: string } {
  let suffix = "";
  for (let attempt = 2; ; attempt += 1) {
    const candidate = {
      inner: `${id}__inner${suffix}`,
      title: `${id}__title${suffix}`,
      json: `${id}__json${suffix}`,
    };
    const taken = used.has(candidate.inner) || used.has(candidate.title) || used.has(candidate.json);
    if (!taken) return candidate;
    suffix = `__${attempt}`;
  }
}

function escapeFence(json: string): string {
  return json.split(FENCE).join("``\\`");
}

function jsonBlock(type: string, props: Record<string, unknown>): string {
  const payload = JSON.stringify({ component: type, ...props }, null, 2);
  return `${FENCE}json\n${escapeFence(payload)}\n${FENCE}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function flatType(component: unknown): string | undefined {
  return typeof component === "string" ? component : undefined;
}

function nestedType(
  component: unknown,
): { type: string; props: Record<string, unknown> } | undefined {
  if (!isRecord(component)) return undefined;
  const keys = Object.keys(component);
  if (keys.length !== 1) return undefined;
  const type = keys[0]!;
  const props = component[type];
  return { type, props: isRecord(props) ? props : {} };
}

function flatReplacement(
  id: string,
  type: string,
  props: Record<string, unknown>,
  used: ReadonlySet<string>,
): Record<string, unknown>[] {
  const ids = idCandidates(id, used);
  return [
    { id, component: "Card", child: ids.inner },
    { id: ids.inner, component: "Column", children: [ids.title, ids.json] },
    { id: ids.title, component: "Text", text: `**Неизвестный компонент:** \`${type}\`` },
    { id: ids.json, component: "Text", text: jsonBlock(type, props) },
  ];
}

function nestedReplacement(
  id: string,
  type: string,
  props: Record<string, unknown>,
  used: ReadonlySet<string>,
): Record<string, unknown>[] {
  const ids = idCandidates(id, used);
  return [
    { id, component: { Card: { child: ids.inner } } },
    { id: ids.inner, component: { Column: { children: { explicitList: [ids.title, ids.json] } } } },
    {
      id: ids.title,
      component: { Text: { text: { literalString: `**Неизвестный компонент:** \`${type}\`` } } },
    },
    { id: ids.json, component: { Text: { text: { literalString: jsonBlock(type, props) } } } },
  ];
}

function rewriteComponents(
  components: unknown,
  context: FallbackContext,
  used: Set<string>,
  nested: boolean,
): unknown[] {
  if (!Array.isArray(components)) return [];
  const out: unknown[] = [];

  for (const entry of components) {
    if (!isRecord(entry)) {
      out.push(entry);
      continue;
    }
    const id = typeof entry.id === "string" ? entry.id : undefined;
    if (!id) {
      out.push(entry);
      continue;
    }

    const flat = flatType(entry.component);
    const nestedInfo = flat ? undefined : nestedType(entry.component);
    const type = flat ?? nestedInfo?.type;

    if (!type || context.knownTypes.has(type)) {
      out.push(entry);
      used.add(id);
      continue;
    }

    const extra: Record<string, unknown> = { ...entry };
    delete extra.id;
    delete extra.component;
    const original = nestedInfo ? { ...nestedInfo.props, ...extra } : extra;

    const replacement = nested
      ? nestedReplacement(id, type, original, used)
      : flatReplacement(id, type, original, used);

    for (const generated of replacement) {
      if (typeof generated.id === "string") used.add(generated.id);
    }
    out.push(...replacement);
  }

  return out;
}

/**
 * Заменяет компоненты с типом вне `knownTypes` поддеревом из базовых компонентов
 * (`Card` + `Column` + `Text`), чтобы рендерер не терял содержимое.
 */
export function preprocessMessages(messages: unknown[], context: FallbackContext): unknown[] {
  const used = new Set(context.usedIds);

  return messages.map((message) => {
    if (!isRecord(message)) return message;

    if (isRecord(message.updateComponents)) {
      const block = message.updateComponents;
      return {
        ...message,
        updateComponents: { ...block, components: rewriteComponents(block.components, context, used, false) },
      };
    }

    if (isRecord(message.surfaceUpdate)) {
      const block = message.surfaceUpdate;
      return {
        ...message,
        surfaceUpdate: { ...block, components: rewriteComponents(block.components, context, used, true) },
      };
    }

    if (isRecord(message.createSurface) && Array.isArray(message.createSurface.components)) {
      const block = message.createSurface;
      return {
        ...message,
        createSurface: { ...block, components: rewriteComponents(block.components, context, used, false) },
      };
    }

    return message;
  });
}
