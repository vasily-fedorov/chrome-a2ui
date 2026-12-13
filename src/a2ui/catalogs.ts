import { basicCatalog as basicV09 } from "@a2ui/web_core/v0_9/basic_catalog";
import { basicCatalog as basicV08 } from "@a2ui/web_core/v0_8/basic_catalog";
import { basicCatalog as basicV10 } from "@a2ui/web_core/catalogs/basic/v1";

/**
 * Минимальный вид каталога, который нужен расширению.
 *
 * `MessageProcessor` сопоставляет входящее сообщение каталогу по
 * `protocolVersion`, поэтому три версии регистрируются вместе: v0.9, v0.8 (legacy)
 * и v1.0. Один каталог вместо трёх отвергает сообщения остальных версий.
 */
interface CatalogLike {
  readonly id: string;
  readonly components: ReadonlyMap<string, unknown>;
}

export const CATALOGS = [basicV09, basicV08, basicV10] as const;

export const CATALOG_IDS: readonly string[] = CATALOGS.map(
  (catalog) => (catalog as unknown as CatalogLike).id,
);

export const KNOWN_TYPES: ReadonlySet<string> = new Set(
  CATALOGS.flatMap((catalog) => [...(catalog as unknown as CatalogLike).components.keys()]),
);

export const V09_CATALOG_ID = CATALOG_IDS[0]!;
