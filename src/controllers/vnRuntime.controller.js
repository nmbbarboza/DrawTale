'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const {
  serializeVisualNovel,
  serializeVariable,
  serializeCharacter,
} = require('../utils/serializePrisma')

const MAX_SLOTS = 12
const MAX_HISTORY_ITEMS = 120
const MAX_READ_SCENES = 300

function parseBigIntId(param, label = 'id') {
  try {
    return BigInt(param)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

function parseJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

function toBool(v, fallback = false) {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') return v.toLowerCase() === 'true'
  return fallback
}

function coerceValue(raw, typeHint) {
  if (typeHint === 'boolean') return toBool(raw, false)
  if (typeHint === 'integer' || typeHint === 'number') {
    const n = Number(raw)
    return Number.isFinite(n) ? n : 0
  }
  if (raw == null) return ''
  return String(raw)
}

function parseConditionText(expr, vars) {
  if (typeof expr !== 'string') return true
  const t = expr.trim()
  if (!t) return true
  const ops = ['>=', '<=', '==', '!=', '>', '<']
  for (const op of ops) {
    const idx = t.indexOf(op)
    if (idx <= 0) continue
    const left = t.slice(0, idx).trim()
    const rightRaw = t.slice(idx + op.length).trim()
    if (!left || rightRaw === '') continue
    const cur = vars[left]
    const rightNum = Number(rightRaw)
    const right =
      rightRaw === 'true'
        ? true
        : rightRaw === 'false'
          ? false
          : !Number.isNaN(rightNum) && String(rightNum) === rightRaw
            ? rightNum
            : rightRaw.replace(/^["']|["']$/g, '')
    if (op === '==') return String(cur) === String(right)
    if (op === '!=') return String(cur) !== String(right)
    if (op === '>') return Number(cur) > Number(right)
    if (op === '<') return Number(cur) < Number(right)
    if (op === '>=') return Number(cur) >= Number(right)
    if (op === '<=') return Number(cur) <= Number(right)
  }
  return true
}

function normalizeStringArray(raw) {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean))]
}

function normalizeUnlockRules(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry, i) => {
      if (!entry || typeof entry !== 'object') return null
      const r = entry
      const typeRaw = typeof r.type === 'string' ? r.type.trim() : ''
      if (!typeRaw) return null
      if (typeRaw === 'readScene') {
        const sceneId = typeof r.sceneId === 'string' ? r.sceneId.trim() : ''
        if (!sceneId) return null
        return { id: `unlock_${i}`, type: 'readScene', sceneId }
      }
      if (typeRaw === 'choice') {
        const choiceId = typeof r.choiceId === 'string' ? r.choiceId.trim() : ''
        if (!choiceId) return null
        return { id: `unlock_${i}`, type: 'choice', choiceId }
      }
      if (typeRaw === 'ending') {
        const endingId = typeof r.endingId === 'string' ? r.endingId.trim() : ''
        if (!endingId) return null
        return { id: `unlock_${i}`, type: 'ending', endingId }
      }
      if (typeRaw === 'routeRead') {
        const routeTag = typeof r.routeTag === 'string' ? r.routeTag.trim() : ''
        if (!routeTag) return null
        return { id: `unlock_${i}`, type: 'routeRead', routeTag }
      }
      if (typeRaw === 'variable') {
        const variableName = typeof r.variableName === 'string' ? r.variableName.trim() : ''
        if (!variableName) return null
        return {
          id: `unlock_${i}`,
          type: 'variable',
          variableName,
          operator: typeof r.operator === 'string' ? r.operator : '==',
          value: r.value ?? '',
        }
      }
      return null
    })
    .filter(Boolean)
}

function normalizeDialogue(raw, i) {
  if (!raw || typeof raw !== 'object') return null
  const row = raw
  return {
    id: typeof row.id === 'string' ? row.id : `dlg_${i}`,
    speakerName:
      typeof row.speakerName === 'string'
        ? row.speakerName
        : typeof row.speaker === 'string'
          ? row.speaker
          : 'Narrador',
    text: typeof row.text === 'string' ? row.text : '',
    expression: typeof row.expression === 'string' ? row.expression : '',
    position: typeof row.position === 'string' ? row.position : 'center',
  }
}

function normalizePosition(raw) {
  const p = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (p === 'left' || p === 'right' || p === 'center') return p
  return 'center'
}

function normalizeExpression(raw) {
  if (typeof raw !== 'string') return null
  const e = raw.trim()
  return e ? e.toLowerCase() : null
}

function extractSpriteNodes(nodes, charactersById, charactersByName) {
  if (!Array.isArray(nodes)) return []
  return nodes
    .map((raw, i) => {
      if (!raw || typeof raw !== 'object') return null
      const n = raw
      const type = typeof n.type === 'string' ? n.type : ''
      const role = typeof n.role === 'string' ? n.role : ''
      const isSprite = type === 'sprite' || (type === 'image' && role === 'sprite')
      if (!isSprite) return null
      const src = typeof n.src === 'string' ? n.src : null
      if (!src) return null
      const characterId =
        typeof n.characterId === 'string' ? n.characterId : null
      const speakerNameRaw =
        typeof n.speakerName === 'string' ? n.speakerName : null
      const characterFromId = characterId ? charactersById.get(characterId) : null
      const characterFromName = speakerNameRaw
        ? charactersByName.get(speakerNameRaw.toLowerCase())
        : null
      const speakerName =
        speakerNameRaw ??
        characterFromId?.name ??
        characterFromName?.name ??
        null
      return {
        id: typeof n.id === 'string' ? n.id : `sprite_${i}`,
        src,
        characterId: characterId ?? characterFromName?.id ?? null,
        speakerName,
        expression: normalizeExpression(n.expression),
        position: normalizePosition(n.position),
        x: Number.isFinite(Number(n.x)) ? Number(n.x) : null,
        y: Number.isFinite(Number(n.y)) ? Number(n.y) : null,
        width: Number.isFinite(Number(n.width)) ? Number(n.width) : null,
        height: Number.isFinite(Number(n.height)) ? Number(n.height) : null,
        opacity: Number.isFinite(Number(n.opacity))
          ? Math.max(0, Math.min(1, Number(n.opacity)))
          : 1,
      }
    })
    .filter(Boolean)
}

function findSpriteForDialogue(dialogue, spriteNodes, charactersByName) {
  if (!dialogue || typeof dialogue !== 'object') return null
  const speakerName =
    typeof dialogue.speakerName === 'string' ? dialogue.speakerName.trim() : ''
  const speakerKey = speakerName ? speakerName.toLowerCase() : ''
  const expression = normalizeExpression(dialogue.expression)
  const position = normalizePosition(dialogue.position)
  const speakerCharacter = speakerKey ? charactersByName.get(speakerKey) : null

  const score = (sprite) => {
    let s = 0
    if (speakerKey) {
      const spriteSpeakerKey =
        typeof sprite.speakerName === 'string'
          ? sprite.speakerName.trim().toLowerCase()
          : ''
      if (spriteSpeakerKey && spriteSpeakerKey === speakerKey) s += 7
      if (speakerCharacter?.id && sprite.characterId === speakerCharacter.id) s += 6
    }
    if (expression && sprite.expression === expression) s += 4
    if (position && sprite.position === position) s += 3
    if (!expression && !sprite.expression) s += 1
    return s
  }

  const ranked = [...spriteNodes]
    .map((sprite) => ({ sprite, score: score(sprite) }))
    .sort((a, b) => b.score - a.score)
  const best = ranked[0]
  if (!best || best.score <= 0) return null
  return best.sprite
}

const VN_END_TARGET = '__end__'

function normalizeRuntimeSceneTarget(target, knownSceneIds) {
  if (typeof target !== 'string' || !target.trim()) return null
  if (target === VN_END_TARGET) return VN_END_TARGET
  return knownSceneIds.has(target) ? target : null
}

function normalizeChoice(raw, i, variablesById, variablesByName) {
  if (!raw || typeof raw !== 'object') return null
  const choice = raw
  const choiceConds = Array.isArray(choice.conditions) ? choice.conditions : []
  const choiceEffects = Array.isArray(choice.effects) ? choice.effects : []
  return {
    id: typeof choice.id === 'string' ? choice.id : `choice_${i}`,
    text: typeof choice.text === 'string' ? choice.text : '',
    nextSceneId:
      typeof choice.nextSceneId === 'string'
        ? choice.nextSceneId
        : typeof choice.nextSlideId === 'string'
          ? choice.nextSlideId
          : null,
    conditionText:
      typeof choice.conditionText === 'string' ? choice.conditionText : '',
    conditions: choiceConds
      .map((cond, ci) => {
        if (!cond || typeof cond !== 'object') return null
        const c = cond
        const variableId =
          typeof c.variableId === 'string' ? c.variableId : null
        const variableNameRaw =
          typeof c.variableName === 'string' ? c.variableName : null
        const variableName =
          variableNameRaw ??
          (variableId ? variablesById.get(variableId)?.name ?? null : null)
        if (!variableName || !variablesByName.has(variableName)) return null
        return {
          id: typeof c.id === 'string' ? c.id : `cond_${ci}`,
          variableId: variableId ?? variablesByName.get(variableName).id,
          variableName,
          operator: typeof c.operator === 'string' ? c.operator : '==',
          value: c.value ?? '',
        }
      })
      .filter(Boolean),
    effects: choiceEffects
      .map((effect, ei) => {
        if (!effect || typeof effect !== 'object') return null
        const e = effect
        const variableId =
          typeof e.variableId === 'string' ? e.variableId : null
        const variableNameRaw =
          typeof e.variableName === 'string' ? e.variableName : null
        const variableName =
          variableNameRaw ??
          (variableId ? variablesById.get(variableId)?.name ?? null : null)
        if (!variableName || !variablesByName.has(variableName)) return null
        return {
          id: typeof e.id === 'string' ? e.id : `fx_${ei}`,
          variableId: variableId ?? variablesByName.get(variableName).id,
          variableName,
          value: e.value ?? '',
        }
      })
      .filter(Boolean),
  }
}

function normalizeRuntimeFromScene(
  scene,
  variablesById,
  variablesByName,
  charactersById,
  charactersByName,
) {
  const payload = parseJsonObject(scene.textContent)
  const dialoguesRaw = Array.isArray(payload?.dialogues) ? payload.dialogues : []
  const choicesRaw = Array.isArray(payload?.choices) ? payload.choices : []
  const rawNodes = Array.isArray(payload?.nodes) ? payload.nodes : []
  const spriteNodes = extractSpriteNodes(rawNodes, charactersById, charactersByName)
  const sceneId = scene.id.toString()
  const normalizedDialogues = dialoguesRaw
    .map((d, i) => normalizeDialogue(d, i))
    .filter(Boolean)
    .map((d) => {
      const sprite = findSpriteForDialogue(d, spriteNodes, charactersByName)
      return {
        ...d,
        spriteUrl: sprite?.src ?? null,
        spritePosition: sprite?.position ?? normalizePosition(d.position),
      }
    })
  const musicUrlFromModel =
    scene?.music?.originalUrl ??
    scene?.music?.url ??
    scene?.music?.watermarkedUrl ??
    scene?.music?.thumbnailUrl ??
    null
  const musicUrlFromPayload =
    typeof payload?.musicUrl === 'string' ? payload.musicUrl : null
  const musicAssetIdFromPayload =
    typeof payload?.musicAssetId === 'string' ? payload.musicAssetId : null
  const backgroundUrlFromModel =
    scene?.background?.originalUrl ??
    scene?.background?.url ??
    scene?.background?.watermarkedUrl ??
    scene?.background?.thumbnailUrl ??
    null
  const unlockRulesRaw = normalizeUnlockRules(payload?.unlockRules)
  const legacyUnlockRules = normalizeStringArray(payload?.unlockAfterSceneIds).map(
    (sceneId, i) => ({
      id: `legacy_scene_${i}`,
      type: 'readScene',
      sceneId,
    }),
  )
  const unlockRules = [...unlockRulesRaw, ...legacyUnlockRules]
  const unlockPolicyRaw = typeof payload?.unlockPolicy === 'string' ? payload.unlockPolicy : ''
  const unlockPolicy = unlockPolicyRaw === 'any' ? 'any' : 'all'
  const endingId = typeof payload?.endingId === 'string' ? payload.endingId : null
  return {
    id: sceneId,
    sceneCode: scene.sceneCode,
    title: scene.title ?? '',
    type: scene.sceneType ?? 'vn',
    orderNumber: scene.orderNumber,
    orientation: scene.orientation ?? null,
    width: scene.width ?? null,
    height: scene.height ?? null,
    backgroundAssetId:
      typeof payload?.backgroundAssetId === 'string'
        ? payload.backgroundAssetId
        : scene.backgroundAssetId != null
          ? scene.backgroundAssetId.toString()
          : null,
    backgroundUrl:
      typeof payload?.backgroundUrl === 'string'
        ? payload.backgroundUrl
        : backgroundUrlFromModel,
    musicAssetId:
      musicAssetIdFromPayload ??
      (scene.musicAssetId != null ? scene.musicAssetId.toString() : null),
    musicUrl: musicUrlFromPayload ?? musicUrlFromModel,
    routeTag: typeof payload?.routeTag === 'string' ? payload.routeTag : null,
    unlockAfterSceneIds: normalizeStringArray(payload?.unlockAfterSceneIds),
    unlockRules,
    unlockPolicy,
    endingId,
    nextSceneId:
      typeof payload?.nextSceneId === 'string'
        ? payload.nextSceneId
        : typeof payload?.nextSlideId === 'string'
          ? payload.nextSlideId
          : null,
    nodes: rawNodes,
    spriteNodes,
    dialogues: normalizedDialogues,
    choices: choicesRaw
      .map((c, i) => normalizeChoice(c, i, variablesById, variablesByName))
      .filter(Boolean),
  }
}

function buildVariableDefaults(variables) {
  const vars = {}
  for (const v of variables ?? []) {
    const key = v?.name
    if (!key) continue
    vars[key] = coerceValue(v.defaultValue, v.type)
  }
  return vars
}

function evaluateChoiceVisible(choice, vars) {
  if (!choice || typeof choice !== 'object') return false
  const textPass = parseConditionText(choice.conditionText ?? '', vars)
  const conds = Array.isArray(choice.conditions) ? choice.conditions : []
  if (!conds.length) return textPass
  const condPass = conds.every((cond) => {
    const name = cond?.variableName
    if (!name) return true
    const cur = vars[name]
    const val = cond?.value
    const op = typeof cond?.operator === 'string' ? cond.operator : '=='
    if (op === '==') return String(cur) === String(val)
    if (op === '!=') return String(cur) !== String(val)
    if (op === '>') return Number(cur) > Number(val)
    if (op === '<') return Number(cur) < Number(val)
    if (op === '>=') return Number(cur) >= Number(val)
    if (op === '<=') return Number(cur) <= Number(val)
    return true
  })
  return textPass && condPass
}

function applyChoiceEffects(choice, vars, variablesByName) {
  const effects = Array.isArray(choice?.effects) ? choice.effects : []
  for (const effect of effects) {
    const name = effect?.variableName
    if (!name) continue
    const variable = variablesByName.get(name)
    vars[name] = coerceValue(effect.value, variable?.type)
  }
}

function compactRuntimeState(inputState, runtime, variablesByName) {
  const safe = inputState && typeof inputState === 'object' ? inputState : {}
  const allSceneIds = new Set((runtime?.scenes ?? []).map((s) => s.id))
  const currentSceneId =
    typeof safe.currentSceneId === 'string' && allSceneIds.has(safe.currentSceneId)
      ? safe.currentSceneId
      : runtime?.startSceneId ?? null
  const currentScene = (runtime?.scenes ?? []).find((s) => s.id === currentSceneId)
  const maxDialogueIndex =
    currentScene && Array.isArray(currentScene.dialogues) && currentScene.dialogues.length > 0
      ? currentScene.dialogues.length - 1
      : 0
  const dialogueIndex = Number.isFinite(Number(safe.dialogueIndex))
    ? Math.max(0, Math.min(maxDialogueIndex, Math.floor(Number(safe.dialogueIndex))))
    : 0
  const rawVars =
    safe.variables && typeof safe.variables === 'object' ? safe.variables : {}
  const vars = {}
  for (const [name, variable] of variablesByName.entries()) {
    vars[name] = coerceValue(rawVars[name], variable?.type)
  }
  const historyRaw = Array.isArray(safe.history) ? safe.history : []
  const history = historyRaw
    .map((h) => {
      if (!h || typeof h !== 'object') return null
      return {
        sceneId:
          typeof h.sceneId === 'string' && allSceneIds.has(h.sceneId)
            ? h.sceneId
            : null,
        dialogueIndex: Number.isFinite(Number(h.dialogueIndex))
          ? Math.max(0, Math.floor(Number(h.dialogueIndex)))
          : 0,
        lineId: typeof h.lineId === 'string' ? h.lineId : null,
        ts:
          typeof h.ts === 'string' && h.ts.trim()
            ? h.ts
            : new Date().toISOString(),
      }
    })
    .filter((h) => h?.sceneId)
    .slice(-MAX_HISTORY_ITEMS)
  const readScenesRaw = Array.isArray(safe.readScenes) ? safe.readScenes : []
  const readScenes = [
    ...new Set(
      readScenesRaw
        .map((s) => (typeof s === 'string' ? s : ''))
        .filter((s) => s && allSceneIds.has(s)),
    ),
  ].slice(-MAX_READ_SCENES)
  const checkpointsRaw = Array.isArray(safe.checkpoints) ? safe.checkpoints : []
  const checkpoints = checkpointsRaw
    .map((cp) => {
      if (!cp || typeof cp !== 'object') return null
      const sceneId =
        typeof cp.sceneId === 'string' && allSceneIds.has(cp.sceneId)
          ? cp.sceneId
          : null
      if (!sceneId) return null
      return {
        id: typeof cp.id === 'string' ? cp.id : `cp_${Date.now().toString(36)}`,
        label:
          typeof cp.label === 'string' && cp.label.trim()
            ? cp.label.trim().slice(0, 50)
            : 'Checkpoint',
        sceneId,
        dialogueIndex: Number.isFinite(Number(cp.dialogueIndex))
          ? Math.max(0, Math.floor(Number(cp.dialogueIndex)))
          : 0,
        ts:
          typeof cp.ts === 'string' && cp.ts.trim()
            ? cp.ts
            : new Date().toISOString(),
      }
    })
    .filter(Boolean)
    .slice(-MAX_HISTORY_ITEMS)

  return {
    currentSceneId,
    dialogueIndex,
    variables: vars,
    history,
    readScenes,
    checkpoints,
    lastChoiceId:
      typeof safe.lastChoiceId === 'string' ? safe.lastChoiceId : null,
  }
}

function parseProgressState(rawVariablesState, rawUnlockedEndings) {
  const parsedVars = parseJsonObject(rawVariablesState)
  const parsedEnds = parseJsonObject(rawUnlockedEndings)
  if (!parsedVars?.slots || typeof parsedVars.slots !== 'object') {
    return {
      version: 1,
      activeSlotKey: 'autosave',
      slots: {},
      unlockedEndings: Array.isArray(parsedEnds?.unlockedEndings)
        ? parsedEnds.unlockedEndings
        : [],
    }
  }
  return {
    version: Number.isFinite(Number(parsedVars.version))
      ? Number(parsedVars.version)
      : 1,
    activeSlotKey:
      typeof parsedVars.activeSlotKey === 'string'
        ? parsedVars.activeSlotKey
        : 'autosave',
    slots: parsedVars.slots,
    unlockedEndings: Array.isArray(parsedEnds?.unlockedEndings)
      ? parsedEnds.unlockedEndings
      : [],
  }
}

function slotSummary(slot) {
  return {
    slotKey: slot.slotKey,
    label: slot.label,
    isCheckpoint: Boolean(slot.isCheckpoint),
    updatedAt: slot.updatedAt,
    currentSceneId: slot.state?.currentSceneId ?? null,
    dialogueIndex:
      Number.isFinite(Number(slot.state?.dialogueIndex))
        ? Number(slot.state.dialogueIndex)
        : 0,
  }
}

async function assertNovelProgressReadable(prisma, novelId, user) {
  const row = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { id: true, status: true, authorId: true },
  })
  if (!row) throw httpError('Visual novel not found', 404)
  const isOwner = user && user.id === row.authorId
  if (row.status !== 'published' && !isOwner) {
    throw httpError('Visual novel not found', 404)
  }
  return row
}

function compactStoredState(inputState) {
  const safe = inputState && typeof inputState === 'object' ? inputState : {}
  const rawVars = safe.variables && typeof safe.variables === 'object' ? safe.variables : {}
  const vars = {}
  for (const [k, v] of Object.entries(rawVars)) {
    if (typeof k !== 'string' || !k.trim()) continue
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
      vars[k] = v
    }
  }
  const historyRaw = Array.isArray(safe.history) ? safe.history : []
  const history = historyRaw
    .map((h) => {
      if (!h || typeof h !== 'object') return null
      const sceneId = typeof h.sceneId === 'string' ? h.sceneId.trim() : ''
      if (!sceneId) return null
      return {
        sceneId,
        dialogueIndex: Number.isFinite(Number(h.dialogueIndex))
          ? Math.max(0, Math.floor(Number(h.dialogueIndex)))
          : 0,
        lineId: typeof h.lineId === 'string' ? h.lineId : null,
        ts: typeof h.ts === 'string' && h.ts.trim() ? h.ts : new Date().toISOString(),
      }
    })
    .filter(Boolean)
    .slice(-MAX_HISTORY_ITEMS)
  const readScenes = [
    ...new Set(
      (Array.isArray(safe.readScenes) ? safe.readScenes : [])
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean),
    ),
  ].slice(-MAX_READ_SCENES)
  const checkpoints = (Array.isArray(safe.checkpoints) ? safe.checkpoints : [])
    .map((cp) => {
      if (!cp || typeof cp !== 'object') return null
      const sceneId = typeof cp.sceneId === 'string' ? cp.sceneId.trim() : ''
      if (!sceneId) return null
      return {
        id: typeof cp.id === 'string' ? cp.id : `cp_${Date.now().toString(36)}`,
        label:
          typeof cp.label === 'string' && cp.label.trim()
            ? cp.label.trim().slice(0, 50)
            : 'Checkpoint',
        sceneId,
        dialogueIndex: Number.isFinite(Number(cp.dialogueIndex))
          ? Math.max(0, Math.floor(Number(cp.dialogueIndex)))
          : 0,
        ts: typeof cp.ts === 'string' && cp.ts.trim() ? cp.ts : new Date().toISOString(),
      }
    })
    .filter(Boolean)
    .slice(-MAX_HISTORY_ITEMS)

  return {
    currentSceneId: typeof safe.currentSceneId === 'string' ? safe.currentSceneId : null,
    dialogueIndex: Number.isFinite(Number(safe.dialogueIndex))
      ? Math.max(0, Math.floor(Number(safe.dialogueIndex)))
      : 0,
    variables: vars,
    history,
    readScenes,
    checkpoints,
    lastChoiceId: typeof safe.lastChoiceId === 'string' ? safe.lastChoiceId : null,
  }
}

async function getReadableNovelWithRuntime(prisma, novelId, user) {
  const row = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    include: {
      scenes: {
        orderBy: { orderNumber: 'asc' },
        include: {
          background: true,
          music: true,
        },
      },
      variables: { orderBy: { name: 'asc' } },
      characters: {
        orderBy: { name: 'asc' },
        include: {
          defaultSprite: true,
        },
      },
    },
  })
  if (!row) throw httpError('Visual novel not found', 404)
  const isOwner = user && user.id === row.authorId
  if (row.status !== 'published' && !isOwner) {
    throw httpError('Visual novel not found', 404)
  }

  const variableList = (row.variables ?? []).map(serializeVariable)
  const variablesById = new Map(variableList.map((v) => [v.id, v]))
  const variablesByName = new Map(variableList.map((v) => [v.name, v]))
  const runtimeCharacters = (row.characters ?? []).map((character) => ({
    ...serializeCharacter(character),
    defaultSpriteUrl:
      character?.defaultSprite?.originalUrl ??
      character?.defaultSprite?.url ??
      character?.defaultSprite?.watermarkedUrl ??
      character?.defaultSprite?.thumbnailUrl ??
      null,
  }))
  const charactersById = new Map(runtimeCharacters.map((c) => [c.id, c]))
  const charactersByName = new Map(
    runtimeCharacters
      .filter((c) => typeof c.name === 'string' && c.name.trim())
      .map((c) => [c.name.trim().toLowerCase(), c]),
  )
  const runtimeScenes = (row.scenes ?? [])
    .filter((scene) => (scene.sceneType ?? 'vn') === 'vn')
    .map((scene) =>
      normalizeRuntimeFromScene(
        scene,
        variablesById,
        variablesByName,
        charactersById,
        charactersByName,
      ),
    )
  const knownSceneIds = new Set(runtimeScenes.map((scene) => scene.id))
  const hardenedScenes = runtimeScenes.map((scene) => ({
    ...scene,
    nextSceneId: normalizeRuntimeSceneTarget(scene.nextSceneId, knownSceneIds),
    unlockAfterSceneIds: normalizeStringArray(scene.unlockAfterSceneIds).filter((id) =>
      knownSceneIds.has(id),
    ),
    unlockRules: Array.isArray(scene.unlockRules)
      ? scene.unlockRules.filter((rule) => {
          if (!rule || typeof rule !== 'object') return false
          if (rule.type === 'readScene') return knownSceneIds.has(rule.sceneId)
          return true
        })
      : [],
    choices: (scene.choices ?? []).map((choice) => ({
      ...choice,
      nextSceneId: normalizeRuntimeSceneTarget(choice.nextSceneId, knownSceneIds),
    })),
  }))

  const startSceneId = hardenedScenes[0]?.id ?? null
  const variableDefaults = buildVariableDefaults(variableList)
  return {
    row,
    runtime: {
      startSceneId,
      variablesDefaults: variableDefaults,
      scenes: hardenedScenes.map((scene) => ({
        ...scene,
        choices: (scene.choices ?? []).map((choice) => ({
          ...choice,
          isVisibleByDefault: evaluateChoiceVisible(choice, variableDefaults),
          previewVariablesAfterPick: (() => {
            const v = { ...variableDefaults }
            applyChoiceEffects(choice, v, variablesByName)
            return v
          })(),
        })),
      })),
      variablesByName,
      variablesList: variableList,
      charactersList: runtimeCharacters,
    },
  }
}

const getRuntime = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  const { row, runtime } = await getReadableNovelWithRuntime(prisma, novelId, req.user)

  const { scenes, variablesList, charactersList, startSceneId } = runtime
  const { variablesByName: _mapA, variablesDefaults, ...restRuntime } = runtime
  res.json(
    ApiResponse.success({
      novel: serializeVisualNovel(row),
      runtime: {
        ...restRuntime,
        scenes,
        variables: variablesList,
        variableDefaults: variablesDefaults,
        characters: charactersList,
        startSceneId,
        generatedAt: new Date().toISOString(),
      },
    }),
  )
})

const getProgress = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  await assertNovelProgressReadable(prisma, novelId, req.user)

  const row = await prisma.vnProgress.findUnique({
    where: {
      userId_vnId: {
        userId: req.user.id,
        vnId: novelId,
      },
    },
  })
  const parsed = parseProgressState(row?.variablesState, row?.unlockedEndings)
  const slotKeys = Object.keys(parsed.slots ?? {}).slice(0, MAX_SLOTS)
  const slots = slotKeys
    .map((slotKey) => {
      const slot = parsed.slots[slotKey]
      if (!slot || typeof slot !== 'object') return null
      const compacted = compactStoredState(slot.state)
      return {
        slotKey,
        label:
          typeof slot.label === 'string' ? slot.label.slice(0, 60) : slotKey,
        isCheckpoint: Boolean(slot.isCheckpoint),
        updatedAt:
          typeof slot.updatedAt === 'string'
            ? slot.updatedAt
            : row?.lastSavedAt?.toISOString() ?? new Date().toISOString(),
        state: compacted,
      }
    })
    .filter(Boolean)
  const activeSlotKey =
    typeof parsed.activeSlotKey === 'string' && parsed.activeSlotKey
      ? parsed.activeSlotKey
      : slots[0]?.slotKey ?? 'autosave'
  const activeSlot = slots.find((s) => s.slotKey === activeSlotKey) ?? null
  res.json(
    ApiResponse.success({
      activeSlotKey,
      activeSlot: activeSlot ? slotSummary(activeSlot) : null,
      slots: slots.map(slotSummary),
      fullSlots: slots,
      unlockedEndings: parsed.unlockedEndings,
      hasProgress: Boolean(slots.length),
      lastSavedAt: row?.lastSavedAt ?? null,
    }),
  )
})

const saveProgress = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  await assertNovelProgressReadable(prisma, novelId, req.user)
  const b = req.body ?? {}
  const slotKeyRaw = typeof b.slotKey === 'string' ? b.slotKey.trim() : ''
  const slotKey = slotKeyRaw || 'autosave'
  if (!/^[a-zA-Z0-9._:-]{1,32}$/.test(slotKey)) {
    throw httpError('Invalid slotKey', 400)
  }

  const row = await prisma.vnProgress.findUnique({
    where: {
      userId_vnId: {
        userId: req.user.id,
        vnId: novelId,
      },
    },
  })
  const parsed = parseProgressState(row?.variablesState, row?.unlockedEndings)
  const slotsObj =
    parsed.slots && typeof parsed.slots === 'object' ? { ...parsed.slots } : {}
  const currentKeys = Object.keys(slotsObj)
  if (!currentKeys.includes(slotKey) && currentKeys.length >= MAX_SLOTS) {
    const oldestKey = currentKeys
      .map((k) => ({
        k,
        t: Date.parse(slotsObj[k]?.updatedAt ?? ''),
      }))
      .sort((a, b) => (Number.isFinite(a.t) ? a.t : 0) - (Number.isFinite(b.t) ? b.t : 0))[0]?.k
    if (oldestKey) delete slotsObj[oldestKey]
  }

  const compactedState = compactStoredState(b.state)
  const nowIso = new Date().toISOString()
  slotsObj[slotKey] = {
    slotKey,
    label:
      typeof b.label === 'string' && b.label.trim()
        ? b.label.trim().slice(0, 60)
        : slotKey,
    isCheckpoint: Boolean(b.isCheckpoint),
    updatedAt: nowIso,
    state: compactedState,
  }
  const activeSlotKey =
    typeof b.activeSlotKey === 'string' && b.activeSlotKey.trim()
      ? b.activeSlotKey.trim()
      : slotKey
  const unlockedEndings = Array.isArray(b.unlockedEndings)
    ? b.unlockedEndings
        .map((x) => (x == null ? '' : String(x)))
        .filter(Boolean)
        .slice(0, 200)
    : parsed.unlockedEndings
  const payloadVars = {
    version: 1,
    activeSlotKey,
    slots: slotsObj,
  }
  const payloadEnds = {
    unlockedEndings,
  }

  const data = {
    currentSceneId: compactedState.currentSceneId
      ? BigInt(compactedState.currentSceneId)
      : null,
    variablesState: JSON.stringify(payloadVars),
    unlockedEndings: JSON.stringify(payloadEnds),
    lastSavedAt: new Date(nowIso),
  }

  await prisma.vnProgress.upsert({
    where: {
      userId_vnId: {
        userId: req.user.id,
        vnId: novelId,
      },
    },
    create: {
      userId: req.user.id,
      vnId: novelId,
      ...data,
    },
    update: data,
  })

  res.json(
    ApiResponse.success({
      saved: true,
      slot: slotSummary(slotsObj[slotKey]),
      activeSlotKey,
      lastSavedAt: nowIso,
    }),
  )
})

const loadProgressSlot = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  await assertNovelProgressReadable(prisma, novelId, req.user)
  const slotKeyRaw = typeof req.body?.slotKey === 'string' ? req.body.slotKey.trim() : ''
  if (!slotKeyRaw) throw httpError('slotKey is required', 400)

  const row = await prisma.vnProgress.findUnique({
    where: {
      userId_vnId: {
        userId: req.user.id,
        vnId: novelId,
      },
    },
  })
  if (!row) throw httpError('No progress found', 404)
  const parsed = parseProgressState(row.variablesState, row.unlockedEndings)
  const slot = parsed?.slots?.[slotKeyRaw]
  if (!slot || typeof slot !== 'object') throw httpError('Slot not found', 404)
  const compacted = compactStoredState(slot.state)
  res.json(
    ApiResponse.success({
      slotKey: slotKeyRaw,
      slot: {
        slotKey: slotKeyRaw,
        label: typeof slot.label === 'string' ? slot.label : slotKeyRaw,
        isCheckpoint: Boolean(slot.isCheckpoint),
        updatedAt:
          typeof slot.updatedAt === 'string'
            ? slot.updatedAt
            : row.lastSavedAt?.toISOString() ?? new Date().toISOString(),
        state: compacted,
      },
    }),
  )
})

const deleteProgressSlot = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  await assertNovelProgressReadable(prisma, novelId, req.user)
  const slotKeyRaw = typeof req.body?.slotKey === 'string' ? req.body.slotKey.trim() : ''
  if (!slotKeyRaw) throw httpError('slotKey is required', 400)
  const row = await prisma.vnProgress.findUnique({
    where: {
      userId_vnId: {
        userId: req.user.id,
        vnId: novelId,
      },
    },
  })
  if (!row) throw httpError('No progress found', 404)
  const parsed = parseProgressState(row.variablesState, row.unlockedEndings)
  const slotsObj =
    parsed.slots && typeof parsed.slots === 'object' ? { ...parsed.slots } : {}
  if (!slotsObj[slotKeyRaw]) throw httpError('Slot not found', 404)
  delete slotsObj[slotKeyRaw]
  const nextKeys = Object.keys(slotsObj)
  const activeSlotKey = nextKeys.includes(parsed.activeSlotKey)
    ? parsed.activeSlotKey
    : nextKeys[0] ?? 'autosave'
  const payloadVars = {
    version: 1,
    activeSlotKey,
    slots: slotsObj,
  }
  await prisma.vnProgress.update({
    where: {
      userId_vnId: {
        userId: req.user.id,
        vnId: novelId,
      },
    },
    data: {
      variablesState: JSON.stringify(payloadVars),
      lastSavedAt: new Date(),
    },
  })
  res.json(
    ApiResponse.success({
      deleted: true,
      slotKey: slotKeyRaw,
      activeSlotKey,
    }),
  )
})

module.exports = {
  getRuntime,
  getProgress,
  saveProgress,
  loadProgressSlot,
  deleteProgressSlot,
}

