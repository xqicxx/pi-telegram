/**
 * Telegram status menu UI helpers
 * Zones: telegram ui, status controls, menu composition
 * Owns status-menu payloads, status callback handling, and status-menu message rendering
 */
import { buildTelegramDetailsBlock, buildTelegramParagraphBlock, buildTelegramTableBlock, } from "./rich-blocks.js";
import { splitTelegramStatusCard } from "./status.js";
import { formatTelegramCommandEmojiPrefix } from "./commands.js";
import { refuseUnavailableTelegramThinkingControls } from "./menu-thinking.js";
import { editTelegramMenuMessage, formatStatusButtonLabel, sendTelegramMenuMessage, } from "./menu-model.js";
import { formatModelDisplayId, formatThinkingLevelLabel, getCanonicalModelId, } from "./model.js";
import { getTelegramSectionMainMenuRows, } from "./sections.js";
/**
 * Keep model labels short enough for one Telegram button row.
 *
 * The canonical provider/id can repeat its own namespace twice
 * (`openai-codex/gpt-5.6-sol`), which is hard to scan under a status card, so
 * the status surface renders the collapsed display id while every callback
 * still carries the canonical identity.
 */
function formatStatusModelLabel(activeModel) {
    if (!activeModel)
        return undefined;
    return formatModelDisplayId(activeModel) || getCanonicalModelId(activeModel);
}
function isTelegramStatusMenuCallbackAction(data, action) {
    return data === `menu:${action}` || data === `status:${action}`;
}
/**
 * A status card answers "what is happening" and "what can I tap next", which a
 * running turn needs as much as an idle one. The card is read-only, so it opens
 * while Pi is busy instead of asking the operator to abort first; only the
 * callers that would mutate work keep an idle gate.
 */
export async function openTelegramStatusMenu(deps) {
    const state = await deps.getModelMenuState();
    const messageId = await deps.sendStatusMenu(state, deps.buildStatusHtml(), deps.getActiveModel(), deps.getThinkingLevel(), deps.getQueueItemCount?.() ?? 0);
    if (messageId === undefined)
        return;
    state.messageId = messageId;
    state.mode = "status";
    deps.storeModelMenuState(state);
}
export async function handleTelegramStatusMenuCallbackAction(callbackQueryId, data, activeModel, deps) {
    if (isTelegramStatusMenuCallbackAction(data, "model")) {
        await deps.updateModelMenuMessage();
        await deps.answerCallbackQuery(callbackQueryId);
        return true;
    }
    if (isTelegramStatusMenuCallbackAction(data, "settings")) {
        if (!deps.updateSettingsMenuMessage)
            return false;
        await deps.updateSettingsMenuMessage();
        await deps.answerCallbackQuery(callbackQueryId);
        return true;
    }
    if (!isTelegramStatusMenuCallbackAction(data, "thinking"))
        return false;
    if (await refuseUnavailableTelegramThinkingControls(callbackQueryId, activeModel, deps))
        return true;
    await deps.updateThinkingMenuMessage();
    await deps.answerCallbackQuery(callbackQueryId);
    return true;
}
export function buildStatusReplyMarkup(activeModel, currentThinkingLevel, queueItemCount = 0, sectionRegistry, isVoiceReplyActive, pendingCancellationCount = 0) {
    const rows = [];
    rows.push([
        {
            text: formatStatusButtonLabel(`${formatTelegramCommandEmojiPrefix("model")}Model`, formatStatusModelLabel(activeModel) ?? "unknown"),
            callback_data: "menu:model",
        },
    ]);
    if (activeModel?.reasoning && !isVoiceReplyActive) {
        rows.push([
            {
                text: formatStatusButtonLabel(`${formatTelegramCommandEmojiPrefix("thinking")}Thinking`, formatThinkingLevelLabel(currentThinkingLevel)),
                callback_data: "menu:thinking",
            },
        ]);
    }
    rows.push([
        {
            text: `${queueItemCount === 0 ? "⌛" : "⏳"} Queue: ${queueItemCount}`,
            callback_data: "menu:queue",
        },
    ]);
    if (pendingCancellationCount > 0)
        rows.push([
            {
                text: `❌ Pending cancellations: ${pendingCancellationCount}`,
                callback_data: "reroutecancel:review:open",
            },
        ]);
    if (sectionRegistry) {
        const sectionRows = getTelegramSectionMainMenuRows(sectionRegistry);
        for (const row of sectionRows) {
            rows.push([row]);
        }
    }
    rows.push([
        {
            text: "⚙️ Settings",
            callback_data: "menu:settings",
        },
    ]);
    return { inline_keyboard: rows };
}
export function buildTelegramStatusMenuRenderPayload(statusText, activeModel, currentThinkingLevel, queueItemCount = 0, sectionRegistry, isVoiceReplyActive, pendingCancellationCount = 0) {
    // A card whose rows all match the row shape becomes a native table; anything
    // else keeps the HTML card instead of a half-parsed table.
    const card = splitTelegramStatusCard(statusText);
    const summaryRows = card
        ? card.rows.filter((row) => !card.detailRows.includes(row))
        : [];
    const statusBlocks = card && summaryRows.length > 0
        ? [
            ...(card.prelude
                ? [buildTelegramParagraphBlock(card.prelude)]
                : []),
            buildTelegramTableBlock({
                rows: summaryRows.map((row) => [row.label, row.value]),
                header: false,
                bordered: true,
                striped: true,
                compact: true,
            }),
            ...(card.detailRows.length > 0
                ? [
                    buildTelegramDetailsBlock("📈 Usage", [
                        buildTelegramTableBlock({
                            rows: card.detailRows.map((row) => [
                                row.label,
                                row.value,
                            ]),
                            header: false,
                            bordered: true,
                            striped: true,
                            compact: true,
                        }),
                    ]),
                ]
                : []),
        ]
        : undefined;
    return {
        nextMode: "status",
        text: statusText,
        mode: "html",
        ...(statusBlocks ? { blocks: statusBlocks } : {}),
        replyMarkup: buildStatusReplyMarkup(activeModel, currentThinkingLevel, queueItemCount, sectionRegistry, isVoiceReplyActive, pendingCancellationCount),
    };
}
export async function updateTelegramStatusMessage(state, statusText, activeModel, currentThinkingLevel, deps, queueItemCount = 0, sectionRegistry, isVoiceReplyActive, pendingCancellationCount = 0) {
    await editTelegramMenuMessage(state, buildTelegramStatusMenuRenderPayload(statusText, activeModel, currentThinkingLevel, queueItemCount, sectionRegistry, isVoiceReplyActive, pendingCancellationCount), deps);
}
export function sendTelegramStatusMessage(state, statusText, activeModel, currentThinkingLevel, deps, queueItemCount = 0, sectionRegistry, isVoiceReplyActive, pendingCancellationCount = 0) {
    return sendTelegramMenuMessage(state, buildTelegramStatusMenuRenderPayload(statusText, activeModel, currentThinkingLevel, queueItemCount, sectionRegistry, isVoiceReplyActive, pendingCancellationCount), deps);
}
