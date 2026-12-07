/**
 * Telegram model control domain helpers
 * Zones: pi agent model control, telegram controls, queue continuation
 * Owns model identity, thinking levels, scoped resolution, current-model state, and in-flight model switching
 */
import { truncateTelegramQueueSummary, } from "./queue.js";
import { TELEGRAM_PREFIX } from "./turns.js";
export const THINKING_LEVELS = [
    "off",
    "minimal",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
];
export function createCurrentModelStore(getContextModel) {
    let currentModel;
    return {
        get: (ctx) => currentModel ?? getContextModel(ctx),
        getStored: () => currentModel,
        set: (model) => {
            currentModel = model;
        },
    };
}
export function createCurrentModelUpdateRuntime(deps) {
    const setAndUpdate = (model, ctx) => {
        deps.setCurrentModel(model);
        deps.updateStatus(ctx);
    };
    return {
        setCurrentModel: setAndUpdate,
        onModelSelect: (event, ctx) => {
            setAndUpdate(event.model, ctx);
        },
    };
}
export function createCurrentModelRuntime(deps) {
    const store = createCurrentModelStore(deps.getContextModel);
    return {
        ...store,
        ...createCurrentModelUpdateRuntime({
            setCurrentModel: store.set,
            updateStatus: deps.updateStatus,
        }),
    };
}
export function modelsMatch(a, b) {
    return !!a && !!b && a.provider === b.provider && a.id === b.id;
}
export function getCanonicalModelId(model) {
    return `${model.provider}/${model.id}`;
}
export function isThinkingLevel(value) {
    return THINKING_LEVELS.includes(value);
}
/**
 * Telegram-owned height badges for the thinking levels.
 *
 * One short glyph per level lets a chooser or status row say "how high is this"
 * in a single character, which keeps three-level grids legible on a phone.
 * Authored level names stay canonical; the glyph is presentation only.
 */
export const THINKING_LEVEL_BADGES = {
    off: "▁",
    minimal: "▂",
    low: "▃",
    medium: "▄",
    high: "▅",
    xhigh: "▆",
    max: "█",
};
/** Render one authored thinking level as `badge level`, e.g. `▄ medium`. */
export function formatThinkingLevelLabel(level) {
    return `${THINKING_LEVEL_BADGES[level]} ${level}`;
}
/**
 * Render a model as Telegram should show it.
 *
 * The canonical id keeps `provider/id` for routing, callbacks and logs; the
 * display form drops the provider only when the model id already starts with
 * that same namespace, so `openai/gpt-5` and `deepseek/deepseek-v4` stay one
 * readable token instead of repeating themselves.
 */
export function formatModelDisplayId(model) {
    const provider = model.provider.trim().toLowerCase();
    const id = model.id.trim();
    if (!provider)
        return id;
    if (!id.toLowerCase().startsWith(`${provider}/`))
        return id;
    return id.slice(provider.length + 1);
}
export function parseTelegramScopedModelPatternList(value) {
    return value
        .split(",")
        .map((pattern) => pattern.trim())
        .filter(Boolean);
}
export function parseTelegramCliScopedModelPatterns(args) {
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--models") {
            const patterns = parseTelegramScopedModelPatternList(args[i + 1] ?? "");
            return patterns.length > 0 ? patterns : undefined;
        }
        if (arg.startsWith("--models=")) {
            const patterns = parseTelegramScopedModelPatternList(arg.slice("--models=".length));
            return patterns.length > 0 ? patterns : undefined;
        }
    }
    return undefined;
}
function escapeRegex(text) {
    return text.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}
function globMatches(text, pattern) {
    let regex = "^";
    for (let i = 0; i < pattern.length; i++) {
        const char = pattern[i];
        if (char === "*") {
            regex += ".*";
            continue;
        }
        if (char === "?") {
            regex += ".";
            continue;
        }
        if (char === "[") {
            const end = pattern.indexOf("]", i + 1);
            if (end !== -1) {
                const content = pattern.slice(i + 1, end);
                regex += content.startsWith("!")
                    ? `[^${content.slice(1)}]`
                    : `[${content}]`;
                i = end;
                continue;
            }
        }
        regex += escapeRegex(char);
    }
    regex += "$";
    return new RegExp(regex, "i").test(text);
}
function isAliasModelId(id) {
    if (id.endsWith("-latest"))
        return true;
    return !/-\d{8}$/.test(id);
}
function findUniqueModelMatch(availableModels, matches) {
    let model;
    for (const candidate of availableModels) {
        if (!matches(candidate))
            continue;
        if (model)
            return { ambiguous: true };
        model = candidate;
    }
    return { model, ambiguous: false };
}
function findExactModelReferenceMatch(modelReference, availableModels) {
    const trimmedReference = modelReference.trim();
    if (!trimmedReference)
        return undefined;
    const normalizedReference = trimmedReference.toLowerCase();
    const canonicalMatch = findUniqueModelMatch(availableModels, (model) => getCanonicalModelId(model).toLowerCase() === normalizedReference);
    if (canonicalMatch.model || canonicalMatch.ambiguous) {
        return canonicalMatch.model;
    }
    const slashIndex = trimmedReference.indexOf("/");
    if (slashIndex !== -1) {
        const provider = trimmedReference.substring(0, slashIndex).trim();
        const modelId = trimmedReference.substring(slashIndex + 1).trim();
        if (provider && modelId) {
            const normalizedProvider = provider.toLowerCase();
            const normalizedModelId = modelId.toLowerCase();
            const providerMatch = findUniqueModelMatch(availableModels, (model) => model.provider.toLowerCase() === normalizedProvider &&
                model.id.toLowerCase() === normalizedModelId);
            if (providerMatch.model || providerMatch.ambiguous) {
                return providerMatch.model;
            }
        }
    }
    return findUniqueModelMatch(availableModels, (model) => model.id.toLowerCase() === normalizedReference).model;
}
function tryMatchScopedModel(modelPattern, availableModels) {
    const exactMatch = findExactModelReferenceMatch(modelPattern, availableModels);
    if (exactMatch)
        return exactMatch;
    const normalizedPattern = modelPattern.toLowerCase();
    let bestAlias;
    let bestDatedVersion;
    for (const model of availableModels) {
        if (!model.id.toLowerCase().includes(normalizedPattern) &&
            !model.name?.toLowerCase().includes(normalizedPattern)) {
            continue;
        }
        if (isAliasModelId(model.id)) {
            if (!bestAlias || model.id.localeCompare(bestAlias.id) > 0) {
                bestAlias = model;
            }
        }
        else if (!bestDatedVersion ||
            model.id.localeCompare(bestDatedVersion.id) > 0) {
            bestDatedVersion = model;
        }
    }
    return bestAlias ?? bestDatedVersion;
}
function parseScopedModelPattern(pattern, availableModels) {
    const exactMatch = tryMatchScopedModel(pattern, availableModels);
    if (exactMatch) {
        return { model: exactMatch, thinkingLevel: undefined };
    }
    const lastColonIndex = pattern.lastIndexOf(":");
    if (lastColonIndex === -1) {
        return { model: undefined, thinkingLevel: undefined };
    }
    const prefix = pattern.substring(0, lastColonIndex);
    const suffix = pattern.substring(lastColonIndex + 1);
    if (isThinkingLevel(suffix)) {
        const parsedPrefix = parseScopedModelPattern(prefix, availableModels);
        if (parsedPrefix.model) {
            return { model: parsedPrefix.model, thinkingLevel: suffix };
        }
        return parsedPrefix;
    }
    return parseScopedModelPattern(prefix, availableModels);
}
export function resolveScopedModelPatterns(patterns, availableModels) {
    const resolved = [];
    const seen = new Set();
    for (const pattern of patterns) {
        if (pattern.includes("*") ||
            pattern.includes("?") ||
            pattern.includes("[")) {
            const colonIndex = pattern.lastIndexOf(":");
            let globPattern = pattern;
            let thinkingLevel;
            if (colonIndex !== -1) {
                const suffix = pattern.substring(colonIndex + 1);
                if (isThinkingLevel(suffix)) {
                    thinkingLevel = suffix;
                    globPattern = pattern.substring(0, colonIndex);
                }
            }
            const matches = availableModels.filter((model) => globMatches(getCanonicalModelId(model), globPattern) ||
                globMatches(model.id, globPattern));
            for (const model of matches) {
                const key = getCanonicalModelId(model);
                if (seen.has(key))
                    continue;
                seen.add(key);
                resolved.push({ model, thinkingLevel });
            }
            continue;
        }
        const matched = parseScopedModelPattern(pattern, availableModels);
        if (!matched.model)
            continue;
        const key = getCanonicalModelId(matched.model);
        if (seen.has(key))
            continue;
        seen.add(key);
        resolved.push({
            model: matched.model,
            thinkingLevel: matched.thinkingLevel,
        });
    }
    return resolved;
}
export function sortScopedModels(models, currentModel) {
    const sorted = [...models];
    sorted.sort((a, b) => {
        const aIsCurrent = modelsMatch(a.model, currentModel);
        const bIsCurrent = modelsMatch(b.model, currentModel);
        if (aIsCurrent && !bIsCurrent)
            return -1;
        if (!aIsCurrent && bIsCurrent)
            return 1;
        const providerCompare = a.model.provider.localeCompare(b.model.provider);
        if (providerCompare !== 0)
            return providerCompare;
        return a.model.id.localeCompare(b.model.id);
    });
    return sorted;
}
export function createPendingModelSwitchStore() {
    let selection;
    return {
        get: () => selection,
        set: (nextSelection) => {
            selection = nextSelection;
        },
        clear: () => {
            selection = undefined;
        },
        has: () => selection !== undefined,
    };
}
export function canRestartAgentRunForTelegramModelSwitch(state) {
    return !state.isIdle && state.hasAbortHandler;
}
export function shouldTriggerPendingTelegramModelSwitchAbort(state) {
    return (state.hasPendingModelSwitch &&
        state.hasContinuationTurn &&
        state.hasAbortHandler &&
        state.activeToolExecutions === 0);
}
export function restartTelegramModelSwitchContinuation(state) {
    if (!state.activeTurn || !state.abort)
        return false;
    state.queueContinuation(state.activeTurn, state.selection);
    state.abort();
    return true;
}
export function buildTelegramModelSwitchContinuationText(telegramPrefix, model, thinkingLevel) {
    const modelLabel = `${model.provider}/${model.id}`;
    const thinkingSuffix = thinkingLevel ? `; thinking: ${thinkingLevel}` : "";
    return `${telegramPrefix} Continue from the last unfinished step. Model: ${modelLabel}${thinkingSuffix}.`;
}
export function buildTelegramModelSwitchContinuationTurn(options) {
    const modelLabel = `${options.selection.model.provider}/${options.selection.model.id}`;
    const statusLabel = truncateTelegramQueueSummary(`continue on ${options.selection.model.id}`, 4, 32);
    return {
        kind: "prompt",
        chatId: options.turn.chatId,
        ...(options.turn.target ? { target: { ...options.turn.target } } : {}),
        replyToMessageId: options.turn.replyToMessageId,
        sourceMessageIds: [],
        queueOrder: options.queueOrder,
        queueLane: "control",
        laneOrder: options.laneOrder,
        queuedAttachments: [],
        content: [
            {
                type: "text",
                text: buildTelegramModelSwitchContinuationText(options.telegramPrefix ?? TELEGRAM_PREFIX, options.selection.model, options.selection.thinkingLevel),
            },
        ],
        historyText: `Continue interrupted request on ${modelLabel}`,
        statusSummary: `↻ ${statusLabel || "continue"}`,
    };
}
export function createTelegramModelSwitchContinuationTurnBuilder(deps) {
    return (options) => buildTelegramModelSwitchContinuationTurn({
        ...options,
        telegramPrefix: deps.telegramPrefix,
        queueOrder: deps.allocateItemOrder(),
        laneOrder: deps.allocateControlOrder(),
    });
}
export function createTelegramModelSwitchContinuationQueue(deps) {
    return (turn, selection, ctx) => {
        deps.appendQueuedItem(deps.createContinuationTurn({ turn, selection }), ctx);
    };
}
export function createTelegramModelSwitchContinuationQueueRuntime(deps) {
    return createTelegramModelSwitchContinuationQueue({
        createContinuationTurn: createTelegramModelSwitchContinuationTurnBuilder({
            telegramPrefix: deps.telegramPrefix,
            allocateItemOrder: deps.allocateItemOrder,
            allocateControlOrder: deps.allocateControlOrder,
        }),
        appendQueuedItem: deps.appendQueuedItem,
    });
}
export function createTelegramModelSwitchControllerRuntime(deps) {
    return createTelegramModelSwitchController({
        isIdle: deps.isIdle,
        getPendingModelSwitch: deps.getPendingModelSwitch,
        setPendingModelSwitch: deps.setPendingModelSwitch,
        getActiveTurn: deps.getActiveTurn,
        getAbortHandler: deps.getAbortHandler,
        hasAbortHandler: deps.hasAbortHandler,
        getActiveToolExecutions: deps.getActiveToolExecutions,
        queueContinuation: createTelegramModelSwitchContinuationQueueRuntime({
            telegramPrefix: deps.telegramPrefix,
            allocateItemOrder: deps.allocateItemOrder,
            allocateControlOrder: deps.allocateControlOrder,
            appendQueuedItem: deps.appendQueuedItem,
        }),
        updateStatus: deps.updateStatus,
    });
}
export function createTelegramModelSwitchController(deps) {
    let pendingContinuationTurn;
    const triggerPendingAbort = (ctx) => {
        const turn = pendingContinuationTurn ?? deps.getActiveTurn();
        if (!shouldTriggerPendingTelegramModelSwitchAbort({
            hasPendingModelSwitch: !!deps.getPendingModelSwitch(),
            hasContinuationTurn: !!turn,
            hasAbortHandler: deps.hasAbortHandler(),
            activeToolExecutions: deps.getActiveToolExecutions(),
        })) {
            return false;
        }
        const selection = deps.getPendingModelSwitch();
        const abort = deps.getAbortHandler();
        if (!selection || !turn || !abort)
            return false;
        pendingContinuationTurn = undefined;
        deps.setPendingModelSwitch(undefined);
        deps.queueContinuation(turn, selection, ctx);
        abort();
        return true;
    };
    return {
        canOfferInFlightSwitch: (ctx) => canRestartAgentRunForTelegramModelSwitch({
            isIdle: deps.isIdle(ctx),
            hasAbortHandler: deps.hasAbortHandler(),
        }),
        stagePendingSwitch: (selection, ctx, continuationTurn) => {
            pendingContinuationTurn = deps.getActiveTurn() ?? continuationTurn;
            deps.setPendingModelSwitch(selection);
            try {
                deps.updateStatus(ctx);
            }
            finally {
                triggerPendingAbort(ctx);
            }
        },
        clearPendingSwitch: () => {
            pendingContinuationTurn = undefined;
            deps.setPendingModelSwitch(undefined);
        },
        queueContinuation: deps.queueContinuation,
        triggerPendingAbort,
        restartInterruptedTurn: (selection, ctx, continuationTurn) => {
            const restarted = restartTelegramModelSwitchContinuation({
                activeTurn: deps.getActiveTurn() ?? continuationTurn,
                abort: deps.getAbortHandler(),
                selection,
                queueContinuation: (turn, nextSelection) => {
                    deps.queueContinuation(turn, nextSelection, ctx);
                },
            });
            if (restarted)
                pendingContinuationTurn = undefined;
            return restarted;
        },
    };
}
