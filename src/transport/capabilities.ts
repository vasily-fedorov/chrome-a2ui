import type { RendererCapabilities } from "../a2ui/catalogs";

/**
 * Возможности рендерера под двумя ключами сразу: `a2uiRendererCapabilities` —
 * по спеке v1.0, `a2uiClientCapabilities` — по v0.9. Агенты читают тот ключ,
 * который знают, и без записи для своей версии отказывают в рендере
 * (проверено на живом агенте: `RUN_ERROR / no_capabilities`). Возможности нужны
 * в каждом ходе, включая ход с действием: спека v1.0 делает их областью одного
 * сообщения, поэтому их отсутствие отзывает A2UI.
 *
 * Для v0.9 читаются записи `v0.9.1` и `v0.9`; официальный агент проверяет
 * `v0.9.1` первой, поэтому она объявляется вместе с `v0.9`.
 * `inlineCatalogs` не отправляется: собственных каталогов у рендерера нет.
 */
export function capabilityMetadata(
  capabilities: RendererCapabilities,
): Record<string, unknown> {
  const client: Record<string, unknown> = { "v0.9": capabilities["v0.9"] };
  if (capabilities["v0.9.1"]) client["v0.9.1"] = capabilities["v0.9.1"];
  return {
    a2uiRendererCapabilities: { "1.0": capabilities["1.0"] },
    a2uiClientCapabilities: client,
  };
}
