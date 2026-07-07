'use strict'

/**
 * Extract plain text from scene text content (JSON or string).
 * @param {unknown} textData
 */
function extractPlainText(textData) {
  if (textData == null) return ''
  if (typeof textData === 'string') return textData.trim()
  if (typeof textData === 'object' && textData !== null) {
    if (typeof textData.text === 'string') return textData.text.trim()
    if (typeof textData.content === 'string') return textData.content.trim()
    try {
      return JSON.stringify(textData)
    } catch {
      return ''
    }
  }
  return String(textData).trim()
}

/**
 * Parse illustration layers from scene row.
 * @param {import('@prisma/client').Scene} scene
 */
function getIllustrationLayers(scene) {
  const raw = scene.textContent
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (parsed?.layers && Array.isArray(parsed.layers)) return parsed.layers
    if (parsed?.illustrationData?.layers) return parsed.illustrationData.layers
  } catch {
    /* plain text scene */
  }
  return []
}

/**
 * @param {unknown} choice
 * @returns {string}
 */
function resolveChoiceDestination(choice) {
  if (!choice || typeof choice !== 'object') return ''
  const c = /** @type {Record<string, unknown>} */ (choice)
  for (const key of ['nextSceneId', 'next_scene_id', 'nextSlideId', 'next_slide_id']) {
    const val = c[key]
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return ''
}

/**
 * @param {unknown} choice
 */
function hasValidChoiceDestination(choice) {
  return Boolean(resolveChoiceDestination(choice))
}

/**
 * Parse VN dialogues/choices from scene.
 * @param {import('@prisma/client').Scene} scene
 */
function getVnData(scene) {
  const raw = scene.textContent
  if (!raw) return { dialogues: [], choices: [] }
  try {
    const parsed = JSON.parse(raw)
    return {
      dialogues: parsed?.dialogues ?? parsed?.vnData?.dialogues ?? [],
      choices: parsed?.choices ?? parsed?.vnData?.choices ?? [],
    }
  } catch {
    return { dialogues: [], choices: [] }
  }
}

/**
 * @param {import('@prisma/client').Scene | null | undefined} scene
 * @returns {string | null}
 */
function extractSceneThumbnailUrl(scene) {
  const raw = scene?.textContent
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    const url = parsed?.thumbnailUrl
    if (typeof url !== 'string' || !url.trim()) return null
    const s = url.trim()
    if (
      s.startsWith('http://') ||
      s.startsWith('https://') ||
      s.startsWith('/')
    ) {
      return s
    }
  } catch {
    /* ignore */
  }
  return null
}

/**
 * Server-side publish validation — never trust the client.
 * @param {import('@prisma/client').VisualNovel | null} novel
 * @param {import('@prisma/client').Scene[]} scenes
 * @param {{ publishMode?: 'single' | 'full' }} [options]
 * @returns {string[]}
 */
function validateNovelForPublish(novel, scenes, options = {}) {
  const errors = []
  const publishMode = options.publishMode === 'single' ? 'single' : 'full'

  if (!novel?.title?.trim()) {
    errors.push('O projeto precisa de um título.')
  }

  const readableScenes = (scenes ?? []).filter(
    (scene) => (scene.sceneType || 'text').toLowerCase() !== 'cover',
  )
  const singleIllustration =
    publishMode === 'single' &&
    readableScenes.length === 1 &&
    (readableScenes[0].sceneType || 'text').toLowerCase() === 'illustration'

  let cover = novel?.coverImageUrl
  if ((!cover || !String(cover).trim()) && readableScenes.length) {
    for (const scene of readableScenes) {
      const sceneThumb = extractSceneThumbnailUrl(scene)
      if (sceneThumb) {
        cover = sceneThumb
        break
      }
    }
  }
  if (!cover || !String(cover).trim()) {
    errors.push(
      singleIllustration
        ? 'É necessária uma imagem do desenho antes de publicar.'
        : 'É necessária uma capa antes de publicar.',
    )
  }

  if (!scenes || scenes.length === 0) {
    errors.push('O projeto precisa de pelo menos um slide.')
  }

  if (scenes?.length && readableScenes.length === 0) {
    errors.push('O projeto precisa de pelo menos um slide de conteúdo.')
  }

  for (const scene of scenes ?? []) {
    const title = scene.title || `Slide ${scene.orderNumber}`
    const type = (scene.sceneType || 'text').toLowerCase()

    // Capa de projeto: metadado (coverImageUrl), não slide de leitura.
    if (type === 'cover') continue

    if (type === 'text') {
      const text = extractPlainText(scene.textContent)
      if (!text || text.length < 10) {
        errors.push(`Slide "${title}" está vazio.`)
      }
    }

    if (type === 'vn') {
      const { dialogues, choices } = getVnData(scene)
      if (!dialogues.length) {
        errors.push(`Cena VN "${title}" não tem diálogos.`)
      }
      const broken = choices.filter((c) => !hasValidChoiceDestination(c))
      if (broken.length) {
        errors.push(
          `Cena "${title}" tem ${broken.length} choice(s) sem destino.`,
        )
      }
    }

    if (type === 'illustration') {
      const layers = getIllustrationLayers(scene)
      if (
        layers.length > 0 &&
        layers.every((l) => l.visible === false)
      ) {
        errors.push(`Ilustração "${title}" tem todas as camadas ocultas.`)
      }
    }
  }

  return errors
}

module.exports = {
  validateNovelForPublish,
  extractPlainText,
  extractSceneThumbnailUrl,
}
