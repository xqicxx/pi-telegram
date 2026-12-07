/**
 * Telegram status menu UI helpers
 * Zones: telegram ui, status controls, menu composition
 * Owns status-menu payloads, status callback handling, and status-menu message rendering
 */
import { type TelegramMenuMessageRuntimeDeps, type TelegramMenuRenderPayload, type TelegramModelMenuState, type TelegramReplyMarkup } from "./menu-model.ts";
import { type MenuModel, type ThinkingLevel } from "./model.ts";
import { type TelegramSectionRegistry } from "./sections.ts";
export interface TelegramStatusMenuCallbackDeps {
    updateModelMenuMessage: () => Promise<void>;
    updateThinkingMenuMessage: () => Promise<void>;
    updateSettingsMenuMessage?: () => Promise<void>;
    answerCallbackQuery: (callbackQueryId: string, text?: string) => Promise<void>;
    isVoiceReplyActive?: () => boolean;
}
export interface TelegramStatusMenuOpenDeps<TModel extends MenuModel = MenuModel> {
    getModelMenuState: () => Promise<TelegramModelMenuState<TModel>>;
    buildStatusHtml: () => string;
    getActiveModel: () => TModel | undefined;
    getThinkingLevel: () => ThinkingLevel;
    getQueueItemCount?: () => number;
    sendStatusMenu: (state: TelegramModelMenuState<TModel>, statusHtml: string, activeModel: TModel | undefined, thinkingLevel: ThinkingLevel, queueItemCount: number) => Promise<number | undefined>;
    storeModelMenuState: (state: TelegramModelMenuState<TModel>) => void;
}
/**
 * A status card answers "what is happening" and "what can I tap next", which a
 * running turn needs as much as an idle one. The card is read-only, so it opens
 * while Pi is busy instead of asking the operator to abort first; only the
 * callers that would mutate work keep an idle gate.
 */
export declare function openTelegramStatusMenu<TModel extends MenuModel = MenuModel>(deps: TelegramStatusMenuOpenDeps<TModel>): Promise<void>;
export declare function handleTelegramStatusMenuCallbackAction(callbackQueryId: string, data: string | undefined, activeModel: MenuModel | undefined, deps: TelegramStatusMenuCallbackDeps): Promise<boolean>;
export declare function buildStatusReplyMarkup(activeModel: MenuModel | undefined, currentThinkingLevel: ThinkingLevel, queueItemCount?: number, sectionRegistry?: TelegramSectionRegistry, isVoiceReplyActive?: boolean, pendingCancellationCount?: number): TelegramReplyMarkup;
export declare function buildTelegramStatusMenuRenderPayload(statusText: string, activeModel: MenuModel | undefined, currentThinkingLevel: ThinkingLevel, queueItemCount?: number, sectionRegistry?: TelegramSectionRegistry, isVoiceReplyActive?: boolean, pendingCancellationCount?: number): TelegramMenuRenderPayload;
export declare function updateTelegramStatusMessage(state: TelegramModelMenuState, statusText: string, activeModel: MenuModel | undefined, currentThinkingLevel: ThinkingLevel, deps: TelegramMenuMessageRuntimeDeps, queueItemCount?: number, sectionRegistry?: TelegramSectionRegistry, isVoiceReplyActive?: boolean, pendingCancellationCount?: number): Promise<void>;
export declare function sendTelegramStatusMessage(state: TelegramModelMenuState, statusText: string, activeModel: MenuModel | undefined, currentThinkingLevel: ThinkingLevel, deps: TelegramMenuMessageRuntimeDeps, queueItemCount?: number, sectionRegistry?: TelegramSectionRegistry, isVoiceReplyActive?: boolean, pendingCancellationCount?: number): Promise<number | undefined>;
