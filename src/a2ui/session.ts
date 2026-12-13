import { MessageProcessor } from "@a2ui/web_core/v0_9";
import { CATALOGS, KNOWN_TYPES } from "./catalogs";
import { preprocessMessages } from "./fallback";
import { toAppError } from "../errors";
import type { ActionPayload } from "../transport/types";

export interface AnySurface {
  readonly id: string;
  readonly componentsModel: { readonly componentsMap: ReadonlyMap<string, unknown> };
  dispatchAction(payload: unknown, sourceComponentId: string): Promise<void>;
  dispose(): void;
}

export interface SessionOptions {
  onAction(action: ActionPayload): void;
  onError(error: unknown): void;
}

interface ProcessorLike {
  processMessages(payload: unknown): void;
  getSurfaces(): ReadonlyMap<string, AnySurface>;
  getRendererCapabilities(options: { versions: string[] }): unknown;
  model: { dispose(): void };
}

export class A2uiSession {
  private processor: ProcessorLike;
  private readonly options: SessionOptions;

  constructor(options: SessionOptions) {
    this.options = options;
    this.processor = this.createProcessor();
  }

  private createProcessor(): ProcessorLike {
    return new MessageProcessor(
      CATALOGS as never,
      (action: ActionPayload) => this.options.onAction(action),
      {
        reportErrorsOnly: true,
        errorHandler: (error: unknown) => this.options.onError(error),
      },
    ) as unknown as ProcessorLike;
  }

  private usedIds(): Set<string> {
    const ids = new Set<string>();
    for (const surface of this.surfaces()) {
      for (const id of surface.componentsModel.componentsMap.keys()) ids.add(id);
    }
    return ids;
  }

  ingest(messages: unknown[]): void {
    if (!messages.length) return;
    const prepared = preprocessMessages(messages, { knownTypes: KNOWN_TYPES, usedIds: this.usedIds() });
    try {
      this.processor.processMessages(prepared);
    } catch (error) {
      this.options.onError(toAppError(error));
    }
  }

  surfaces(): AnySurface[] {
    return [...this.processor.getSurfaces().values()];
  }

  capabilities(): Record<string, unknown> {
    return this.processor.getRendererCapabilities({ versions: ["v0.9"] }) as Record<string, unknown>;
  }

  reset(): void {
    try {
      this.processor.model.dispose();
    } catch {
      // модель могла быть уже освобождена — это не ошибка сброса
    }
    this.processor = this.createProcessor();
  }

  dispose(): void {
    try {
      this.processor.model.dispose();
    } catch {
      // см. reset
    }
  }
}
