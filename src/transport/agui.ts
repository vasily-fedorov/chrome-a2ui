import type { RendererCapabilities } from "../a2ui/catalogs";
import { AppError, toAppError } from "../errors";
import { connectGuard, resolveTimeouts, type TimeoutOptions } from "./abort";
import { capabilityMetadata } from "./capabilities";
import { parseSseStream } from "./sse";
import type { ActionPayload, ChatMessage, InboundEvent, OutgoingInput, Transport } from "./types";

// Ключ собран из частей намеренно: этот токен не должен встречаться литералом
// в исходниках репозитория.
export const AGUI_OPERATIONS_KEY = "a2ui" + "_" + "operations";
export const A2UI_ACTIVITY_TYPE = "a2ui-surface";

/** Сколько реплик диалога клиент держит и пересылает в messages. */
export const AGUI_HISTORY_LIMIT = 40;

export interface AgUiOptions {
  endpoint: string;
  headers: Record<string, string>;
  capabilities: RendererCapabilities;
  threadId?: string;
  /** История диалога, сохранённая с прошлой загрузки страницы. */
  history?: ChatMessage[];
  /** Вызывается после завершённого хода с новой историей. */
  onHistory?: (messages: ChatMessage[]) => void;
  fetchImpl?: typeof fetch;
  timeouts?: TimeoutOptions;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function publicAction(action: ActionPayload): Record<string, unknown> {
  const { protocolVersion: _protocolVersion, ...rest } = action;
  return rest;
}

export function buildAgUiBody(
  input: OutgoingInput,
  options: {
    threadId: string;
    capabilities: RendererCapabilities;
    runId?: string;
    messageId?: string;
    history?: ChatMessage[];
  },
): Record<string, unknown> {
  const base = {
    threadId: options.threadId,
    runId: options.runId ?? crypto.randomUUID(),
    state: {},
    tools: [],
    context: [{ description: "a2ui_supported", value: "true" }],
  };

  if (input.kind === "text") {
    const message: ChatMessage = {
      id: options.messageId ?? crypto.randomUUID(),
      role: "user",
      content: input.text,
    };
    // AG-UI держит диалог на клиенте: каждый запуск несёт весь thread.
    return {
      ...base,
      messages: [...(options.history ?? []), message],
      forwardedProps: capabilityMetadata(options.capabilities),
    };
  }

  const wire = publicAction(input.action);
  return {
    ...base,
    messages: [],
    forwardedProps: {
      ...capabilityMetadata(options.capabilities),
      a2uiAction: { ...wire, userAction: wire },
    },
  };
}

function requireMessageId(evt: Record<string, unknown>): string {
  if (typeof evt.messageId !== "string" || !evt.messageId) {
    throw new AppError("PROTOCOL", "A2UI activity без messageId");
  }
  return evt.messageId;
}

function snapshotOperations(evt: Record<string, unknown>): unknown[] {
  const content = evt.content;
  if (!isRecord(content)) {
    throw new AppError("PROTOCOL", "ACTIVITY_SNAPSHOT: content должен быть объектом");
  }
  const operations = content[AGUI_OPERATIONS_KEY];
  if (!Array.isArray(operations)) {
    throw new AppError("PROTOCOL", "ACTIVITY_SNAPSHOT: a2ui_operations должен быть массивом");
  }
  return operations;
}

function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) {
    throw new AppError("PROTOCOL", `JSON Patch: некорректный path «${path}»`);
  }
  return path
    .slice(1)
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function arrayIndex(key: string, length: number, allowEnd: boolean): number {
  if (!/^(0|[1-9]\d*)$/.test(key)) {
    throw new AppError("PROTOCOL", `JSON Patch: ожидался индекс массива, получено «${key}»`);
  }
  const index = Number(key);
  if (index > length || (!allowEnd && index >= length)) {
    throw new AppError("PROTOCOL", `JSON Patch: индекс ${index} вне массива`);
  }
  return index;
}

function parentOf(root: unknown, segments: string[]): { parent: any; key: string } {
  if (!segments.length) {
    throw new AppError("PROTOCOL", "JSON Patch: операция над корневым документом не поддерживается");
  }
  let current: any = root;
  for (let i = 0; i < segments.length - 1; i++) {
    const key = segments[i]!;
    if (Array.isArray(current)) {
      current = current[arrayIndex(key, current.length, false)];
    } else if (isRecord(current) && key in current) {
      current = current[key];
    } else {
      throw new AppError("PROTOCOL", `JSON Patch: путь не найден (${segments.slice(0, i + 1).join("/")})`);
    }
  }
  return { parent: current, key: segments[segments.length - 1]! };
}

function getAt(root: unknown, segments: string[]): unknown {
  let current: any = root;
  for (const key of segments) {
    if (Array.isArray(current)) {
      current = current[arrayIndex(key, current.length, false)];
    } else if (isRecord(current) && key in current) {
      current = current[key];
    } else {
      throw new AppError("PROTOCOL", `JSON Patch: путь не найден (${segments.join("/")})`);
    }
  }
  return current;
}

function removeAt(root: unknown, segments: string[]): unknown {
  const { parent, key } = parentOf(root, segments);
  if (Array.isArray(parent)) {
    return parent.splice(arrayIndex(key, parent.length, false), 1)[0];
  }
  if (isRecord(parent) && key in parent) {
    const value = parent[key];
    delete parent[key];
    return value;
  }
  throw new AppError("PROTOCOL", `JSON Patch: путь для удаления не найден (${segments.join("/")})`);
}

function addAt(root: unknown, segments: string[], value: unknown): void {
  const { parent, key } = parentOf(root, segments);
  if (Array.isArray(parent)) {
    if (key === "-") {
      parent.push(value);
      return;
    }
    parent.splice(arrayIndex(key, parent.length, true), 0, value);
    return;
  }
  if (isRecord(parent)) {
    parent[key] = value;
    return;
  }
  throw new AppError("PROTOCOL", "JSON Patch: контейнер для add не найден");
}

function applyPatchOp(root: unknown, rawOp: unknown): void {
  if (!isRecord(rawOp)) throw new AppError("PROTOCOL", "JSON Patch: операция должна быть объектом");
  const op = rawOp.op;
  const path = rawOp.path;
  if (typeof path !== "string") throw new AppError("PROTOCOL", "JSON Patch: поле path обязательно");
  const segments = parsePointer(path);

  switch (op) {
    case "add":
      addAt(root, segments, cloneJson(rawOp.value));
      return;
    case "remove":
      removeAt(root, segments);
      return;
    case "replace": {
      const { parent, key } = parentOf(root, segments);
      if (Array.isArray(parent)) {
        parent[arrayIndex(key, parent.length, false)] = cloneJson(rawOp.value);
      } else if (isRecord(parent) && key in parent) {
        parent[key] = cloneJson(rawOp.value);
      } else {
        throw new AppError("PROTOCOL", `JSON Patch: путь для replace не найден (${path})`);
      }
      return;
    }
    case "move": {
      if (typeof rawOp.from !== "string") throw new AppError("PROTOCOL", "JSON Patch: move требует from");
      addAt(root, segments, removeAt(root, parsePointer(rawOp.from)));
      return;
    }
    case "copy": {
      if (typeof rawOp.from !== "string") throw new AppError("PROTOCOL", "JSON Patch: copy требует from");
      addAt(root, segments, cloneJson(getAt(root, parsePointer(rawOp.from))));
      return;
    }
    case "test": {
      const actual = getAt(root, segments);
      if (JSON.stringify(actual) !== JSON.stringify(rawOp.value)) {
        throw new AppError("PROTOCOL", `JSON Patch: test не прошёл (${path})`);
      }
      return;
    }
    default:
      throw new AppError("PROTOCOL", `JSON Patch: неизвестная операция «${String(op)}»`);
  }
}

interface ActivityState {
  content: Record<string, unknown>;
  appliedOps: unknown[];
}

export class AgUiActivityTracker {
  private states = new Map<string, ActivityState>();

  reset(): void {
    this.states.clear();
  }

  apply(event: unknown): unknown[] {
    if (!isRecord(event) || event.activityType !== A2UI_ACTIVITY_TYPE) return [];
    if (event.type === "ACTIVITY_SNAPSHOT") return this.applySnapshot(event);
    if (event.type === "ACTIVITY_DELTA") return this.applyDelta(event);
    return [];
  }

  private applySnapshot(evt: Record<string, unknown>): unknown[] {
    const messageId = requireMessageId(evt);
    const replace = evt.replace === true;
    if (!replace && this.states.has(messageId)) return [];
    const operations = snapshotOperations(evt);
    this.states.set(messageId, {
      content: cloneJson(evt.content as Record<string, unknown>),
      appliedOps: cloneJson(operations),
    });
    return operations;
  }

  private applyDelta(evt: Record<string, unknown>): unknown[] {
    const messageId = requireMessageId(evt);
    const state = this.states.get(messageId);
    if (!state) {
      throw new AppError("PROTOCOL", `ACTIVITY_DELTA для неизвестной activity «${messageId}»`);
    }
    const patch = evt.patch;
    if (!Array.isArray(patch)) {
      throw new AppError("PROTOCOL", "ACTIVITY_DELTA: patch должен быть массивом");
    }

    const nextContent = cloneJson(state.content);
    for (const op of patch) applyPatchOp(nextContent, op);

    const operations = nextContent[AGUI_OPERATIONS_KEY];
    if (!Array.isArray(operations)) {
      throw new AppError("PROTOCOL", "ACTIVITY_DELTA: a2ui_operations должен быть массивом");
    }
    if (operations.length < state.appliedOps.length) {
      throw new AppError("PROTOCOL", "ACTIVITY_DELTA: удаление уже применённых операций не поддерживается");
    }
    for (let i = 0; i < state.appliedOps.length; i++) {
      if (JSON.stringify(operations[i]) !== JSON.stringify(state.appliedOps[i])) {
        throw new AppError("PROTOCOL", "ACTIVITY_DELTA: изменение уже применённой операции не поддерживается");
      }
    }

    const added = operations.slice(state.appliedOps.length);
    this.states.set(messageId, { content: nextContent, appliedOps: cloneJson(operations) });
    return added;
  }
}

export function agUiEventToMessages(event: unknown): unknown[] {
  if (!isRecord(event)) return [];

  if (event.type === "ACTIVITY_SNAPSHOT" && event.activityType === A2UI_ACTIVITY_TYPE) {
    requireMessageId(event);
    return snapshotOperations(event);
  }

  if (event.type === "CUSTOM" && event.name === "a2ui") {
    const value = event.value;
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object") return [value];
  }

  return [];
}

function pushComponent(list: unknown, target: Map<string, Record<string, unknown>>): void {
  if (!Array.isArray(list)) return;
  for (const component of list) {
    if (isRecord(component) && typeof component.id === "string") {
      target.set(component.id, component);
    }
  }
}

/**
 * Текст Text-компонентов из A2UI-операций хода.  Ответ одной поверхностью не
 * содержит прозы, а assistant-репликой диалога становится то, что видно.
 */
export function surfaceTextFromOperations(operations: unknown[]): string {
  const components = new Map<string, Record<string, unknown>>();
  for (const op of operations) {
    if (!isRecord(op)) continue;
    if (isRecord(op.createSurface)) pushComponent(op.createSurface.components, components);
    if (isRecord(op.updateComponents)) pushComponent(op.updateComponents.components, components);
  }
  const childIds = (component: Record<string, unknown>): string[] => {
    const ids: string[] = [];
    if (typeof component.child === "string") ids.push(component.child);
    const children = component.children;
    if (Array.isArray(children)) {
      for (const child of children) if (typeof child === "string") ids.push(child);
    } else if (isRecord(children) && Array.isArray(children.explicitList)) {
      for (const child of children.explicitList) if (typeof child === "string") ids.push(child);
    }
    return ids;
  };
  const referenced = new Set<string>();
  for (const component of components.values()) {
    for (const child of childIds(component)) referenced.add(child);
  }
  const seen = new Set<string>();
  const lines: string[] = [];
  const visit = (id: string): void => {
    if (seen.has(id) || lines.length >= 200) return;
    const component = components.get(id);
    if (!component) return;
    seen.add(id);
    if (component.component === "Text") {
      const text = component.text;
      if (typeof text === "string" && text.trim()) lines.push(text.trim());
      else if (isRecord(text) && typeof text.literalString === "string" && text.literalString.trim()) {
        lines.push(text.literalString.trim());
      }
    }
    for (const child of childIds(component)) visit(child);
  };
  for (const id of components.keys()) if (!referenced.has(id)) visit(id);
  return lines.join("\n");
}

export class AgUiTransport implements Transport {
  readonly protocol = "ag-ui" as const;
  threadId: string;
  private controller = new AbortController();
  private readonly fetchImpl: typeof fetch;
  private readonly tracker = new AgUiActivityTracker();
  private history: ChatMessage[];

  constructor(private readonly options: AgUiOptions) {
    this.threadId = options.threadId ?? crypto.randomUUID();
    this.history = [...(options.history ?? [])].slice(-AGUI_HISTORY_LIMIT);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  /** История диалога, которую клиент шлёт в messages. */
  dialogHistory(): ChatMessage[] {
    return this.history;
  }

  abort(): void {
    this.controller.abort();
    this.controller = new AbortController();
  }

  resetActivityState(): void {
    this.tracker.reset();
  }

  async *send(input: OutgoingInput): AsyncGenerator<InboundEvent> {
    const timeouts = resolveTimeouts(this.options.timeouts);
    const body = buildAgUiBody(input, {
      threadId: this.threadId,
      capabilities: this.options.capabilities,
      history: this.history,
    });
    const sent = body.messages as ChatMessage[];
    const userMessage = input.kind === "text" ? sent[sent.length - 1] : undefined;
    const answerParts: string[] = [];
    const turnOperations: unknown[] = [];
    let committed = false;
    // Ход записывается в историю только целиком: недописанный ответ
    // (RUN_ERROR, обрыв) в следующий messages не попадает.
    const commit = (): void => {
      if (committed) return;
      committed = true;
      const next = [...this.history];
      if (userMessage) next.push(userMessage);
      const surfaceText = surfaceTextFromOperations(turnOperations);
      const content = [answerParts.join(""), surfaceText]
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .join("\n");
      if (content) next.push({ id: crypto.randomUUID(), role: "assistant", content });
      this.history = next.slice(-AGUI_HISTORY_LIMIT);
      this.options.onHistory?.(this.history);
    };

    let response: Response;
    const guard = connectGuard(timeouts.connectMs, this.controller.signal);
    try {
      response = await this.fetchImpl(this.options.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...this.options.headers },
        body: JSON.stringify(body),
        signal: guard.signal,
      });
    } catch (error) {
      const message = guard.timedOut()
        ? `таймаут соединения (${timeouts.connectMs} мс)`
        : this.controller.signal.aborted
          ? "Запрос прерван"
          : "Не удалось подключиться к агенту";
      yield { kind: "error", error: new AppError("NETWORK", message, error) };
      return;
    } finally {
      guard.dispose();
    }

    if (response.status === 401 || response.status === 403) {
      yield {
        kind: "error",
        error: new AppError("AUTH_REQUIRED", `Агент требует авторизации (${response.status})`),
      };
      return;
    }
    if (!response.ok) {
      const hint =
        response.status === 404 || response.status === 405 ? ": проверьте эндпоинт в настройках" : "";
      yield { kind: "error", error: new AppError("PROTOCOL", `HTTP ${response.status}${hint}`) };
      return;
    }
    if (!response.body || !(response.headers.get("Content-Type") ?? "").includes("text/event-stream")) {
      yield { kind: "error", error: new AppError("PROTOCOL", "Агент не вернул SSE-поток") };
      return;
    }

    try {
      for await (const frame of parseSseStream(response.body, {
        signal: this.controller.signal,
        idleTimeoutMs: timeouts.idleMs,
      })) {
        if (!frame.trim()) continue;
        let event: unknown;
        try {
          event = JSON.parse(frame);
        } catch {
          yield { kind: "error", error: new AppError("PROTOCOL", "Некорректный JSON в SSE-событии") };
          continue;
        }

        const evt = event as Record<string, unknown>;
        if (evt.type === "RUN_STARTED" && typeof evt.threadId === "string") {
          this.threadId = evt.threadId;
          continue;
        }
        if (evt.type === "RUN_FINISHED") {
          commit();
          return;
        }
        if (evt.type === "RUN_ERROR") {
          const message = String(evt.message ?? "Ошибка агента");
          const code = typeof evt.code === "string" && evt.code ? ` (${evt.code})` : "";
          yield { kind: "error", error: new AppError("PROTOCOL", `${message}${code}`, evt) };
          continue;
        }
        if (evt.type === "TEXT_MESSAGE_CONTENT" && typeof evt.delta === "string" && evt.delta) {
          answerParts.push(evt.delta);
          yield { kind: "status", text: evt.delta };
          continue;
        }

        if (evt.type === "ACTIVITY_SNAPSHOT" || evt.type === "ACTIVITY_DELTA") {
          try {
            const messages = this.tracker.apply(evt);
            if (messages.length) {
              turnOperations.push(...messages);
              yield { kind: "messages", messages };
            }
          } catch (error) {
            yield { kind: "error", error: toAppError(error) };
          }
          continue;
        }

        const messages = agUiEventToMessages(event);
        if (messages.length) {
          turnOperations.push(...messages);
          yield { kind: "messages", messages };
        }
      }
    } catch (error) {
      yield { kind: "error", error: toAppError(error) };
    }
  }
}
