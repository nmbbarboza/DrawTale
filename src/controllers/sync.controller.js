'use strict'

const crypto = require('node:crypto')

const asyncHandler = require('../utils/asyncHandler').asyncHandler
const ApiResponse = require('../utils/ApiResponse').ApiResponse
const { getPrisma } = require('../lib/prisma')
const blobService = require('../services/blob.service')
const { httpError } = require('../utils/httpError')
const { assertUniqueTitleForAuthor } = require('../utils/novelTitleUnique')

function parseBigIntId(value, label) {
  try {
    if (value == null) throw new Error('missing')
    const s = String(value).trim()
    return BigInt(s)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

function coerceSceneType(rawType) {
  const t = typeof rawType === 'string' ? rawType.trim().toLowerCase() : ''
  if (t === 'manga') return 'illustration'
  if (t === 'cover' || t === 'text' || t === 'illustration' || t === 'vn') return t
  return 'vn'
}

function coerceOrientation(rawOrientation) {
  const o =
    typeof rawOrientation === 'string'
      ? rawOrientation.trim().toLowerCase()
      : ''
  if (o === 'vertical' || o === 'horizontal' || o === 'square' || o === 'free') {
    return o
  }
  return null
}

function coerceDimension(rawDimension) {
  if (typeof rawDimension !== 'number' || Number.isNaN(rawDimension)) {
    return undefined
  }
  const n = Math.floor(rawDimension)
  if (n < 32 || n > 8192) return undefined
  return n
}

function normalizeLocalId(rawId) {
  if (typeof rawId !== 'string') return `slide_${crypto.randomUUID()}`
  const id = rawId.trim()
  return id ? id : `slide_${crypto.randomUUID()}`
}

function makeStableSceneCode(novelId, localId) {
  const nid = typeof novelId === 'bigint' ? novelId.toString(36) : String(novelId)
  const raw = `${nid}:${localId}`
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 32)
  return `sc2_${nid}_${hash}`.slice(0, 50)
}

function getSlideTextContent(slide) {
  const legacyManga =
    slide?.mangaData && typeof slide.mangaData === 'object'
      ? slide.mangaData
      : null
  const legacyPanels = Array.isArray(legacyManga?.panels)
    ? legacyManga.panels
    : []
  const legacyNodes = legacyPanels.flatMap((panel) =>
    Array.isArray(panel?.nodes) ? panel.nodes : [],
  )

  const chunk =
    slide?.textData ??
    slide?.illustrationData ??
    slide?.coverData ??
    (legacyManga
      ? {
          intentNotes: 'Converted from legacy manga payload',
          backgroundColor: '#FFFFFF',
          layers: [
            {
              id: `legacy_${crypto.randomUUID()}`,
              name: 'Legacy layer',
              color: '#a78bfa',
              visible: true,
              locked: false,
              opacity: 1,
              blendMode: 'source-over',
              layerKind: 'paint',
              nodes: legacyNodes,
            },
          ],
        }
      : null) ??
    slide?.vnData ??
    null

  // Keep backward compatibility with the existing frontend parser:
  // store the raw slide payload chunk as JSON.
  return JSON.stringify(chunk ?? {})
}

async function findOwnedNovel(prisma, novelId, userId) {
  return prisma.visualNovel.findFirst({
    where: { id: novelId, authorId: userId },
    select: { id: true },
  })
}

/**
 * Create or update a novel by title when novelId is missing or stale (local file from another env).
 */
async function upsertNovelByTitle(
  prisma,
  userId,
  title,
  description,
  orientationFromSlides,
) {
  const existingByTitle = await prisma.visualNovel.findFirst({
    where: { authorId: userId, title },
    select: { id: true },
  })
  if (existingByTitle) {
    return prisma.visualNovel.update({
      where: { id: existingByTitle.id },
      data: {
        title,
        description,
        updatedAt: new Date(),
        orientation: orientationFromSlides ?? undefined,
      },
    })
  }
  return prisma.visualNovel.create({
    data: {
      title,
      description,
      authorId: userId,
      status: 'draft',
      orientation: orientationFromSlides ?? 'vertical',
    },
  })
}

async function assertSceneOwned(prisma, sceneId, userId) {
  const scene = await prisma.scene.findFirst({
    where: { id: sceneId },
    include: { vn: { select: { authorId: true } } },
  })
  if (!scene || scene.vn?.authorId !== userId) {
    throw httpError('Scene not found', 404)
  }
  return scene
}

// POST /api/sync/project
// Receives the full project JSON from Desktop, syncs to DB.
const syncProject = asyncHandler(async (req, res) => {
  try {
    console.log('[SyncController] Received sync request')
    console.log('[SyncController] User:', req.user?.id, req.user?.username)

    const prisma = getPrisma()
    const { project } = req.body ?? {}
    const userId = req.user?.id

    console.log('[SyncController] Project:', {
      title: project?.title,
      slideCount: project?.slides?.length,
      novelId: project?.novelId,
    })

    if (!project || typeof project !== 'object' || !project.title) {
      return res.status(400).json(ApiResponse.error('Invalid project data'))
    }
    if (!Array.isArray(project.slides)) {
      return res.status(400).json(ApiResponse.error('Invalid project slides'))
    }
    if (project.slides.length > 1000) {
      return res.status(400).json(ApiResponse.error('Too many slides'))
    }

    if (!userId || typeof userId !== 'number') {
      return res.status(401).json(ApiResponse.error('Authorization required'))
    }

    const title =
      typeof project.title === 'string' && project.title.trim()
        ? project.title.trim().slice(0, 200)
        : 'Untitled'

    const description =
      typeof project.description === 'string' ? project.description : ''

    const pNovelId =
      typeof project.novelId === 'string' && project.novelId.trim()
        ? project.novelId.trim()
        : null

    const orientationFromSlides = coerceOrientation(project.slides[0]?.orientation)

    let novel
    if (pNovelId && /^\d+$/.test(pNovelId)) {
      const novelId = BigInt(pNovelId)
      const owned = await findOwnedNovel(prisma, novelId, userId)
      if (owned) {
        await assertUniqueTitleForAuthor(prisma, userId, title, novelId)
        novel = await prisma.visualNovel.update({
          where: { id: novelId },
          data: {
            title,
            description,
            updatedAt: new Date(),
            orientation: orientationFromSlides ?? undefined,
          },
        })
      } else {
        console.warn(
          `[SyncController] Stale novelId ${pNovelId} for user ${userId} — upserting by title`,
        )
        novel = await upsertNovelByTitle(
          prisma,
          userId,
          title,
          description,
          orientationFromSlides,
        )
      }
    } else {
      novel = await upsertNovelByTitle(
        prisma,
        userId,
        title,
        description,
        orientationFromSlides,
      )
    }

    const novelId = novel.id
    console.log('[SyncController] Novel upserted:', novel.id.toString())

    const syncedSlides = []
    const seenLocalIds = new Set()

    const slides = project.slides
    console.log('[SyncController] Syncing', slides.length, 'slides...')
    for (let index = 0; index < slides.length; index++) {
      const slide = slides[index]
      if (!slide || typeof slide !== 'object') continue

      const localId = normalizeLocalId(slide.id)
      if (seenLocalIds.has(localId)) {
        return res.status(400).json(
          ApiResponse.error(`Duplicate slide id in payload: ${localId}`),
        )
      }
      seenLocalIds.add(localId)
      const sceneOrder =
        typeof slide.order === 'number' && !Number.isNaN(slide.order)
          ? Math.max(0, Math.floor(slide.order))
          : index
      const sceneWidth = coerceDimension(slide.width)
      const sceneHeight = coerceDimension(slide.height)

      const normalizedSceneType = coerceSceneType(slide.type)
      const orientation = coerceOrientation(slide.orientation)

      const textContent = getSlideTextContent(slide)

      const slideBackendId =
        typeof slide.backendId === 'string' && slide.backendId.trim()
          ? slide.backendId.trim()
          : null

      let scene
      const sceneIdForUpdate =
        slideBackendId && /^\d+$/.test(slideBackendId)
          ? BigInt(slideBackendId)
          : null
      const ownedScene =
        sceneIdForUpdate != null
          ? await prisma.scene.findFirst({
              where: { id: sceneIdForUpdate },
              include: { vn: { select: { authorId: true, id: true } } },
            })
          : null
      const canUpdateExistingScene =
        ownedScene &&
        ownedScene.vn?.authorId === userId &&
        ownedScene.vnId === novelId

      if (canUpdateExistingScene && sceneIdForUpdate != null) {
        scene = await prisma.scene.update({
          where: { id: sceneIdForUpdate },
          data: {
            vnId: novelId,
            title:
              typeof slide.name === 'string' && slide.name.trim()
                ? slide.name.trim().slice(0, 150)
                : null,
            orderNumber: sceneOrder,
            sceneType: normalizedSceneType,
            orientation: orientation ?? undefined,
            width: sceneWidth ?? undefined,
            height: sceneHeight ?? undefined,
            textContent,
          },
        })
      } else {
        if (slideBackendId && !canUpdateExistingScene) {
          console.warn(
            `[SyncController] Ignoring stale slide backendId ${slideBackendId} for novel ${novelId}`,
          )
        }
        const sceneCode = makeStableSceneCode(novelId, localId)
        const sceneData = {
          vnId: novelId,
          sceneCode,
          title:
            typeof slide.name === 'string' && slide.name.trim()
              ? slide.name.trim().slice(0, 150)
              : null,
          orderNumber: sceneOrder,
          sceneType: normalizedSceneType,
          orientation: orientation ?? undefined,
          width: sceneWidth ?? undefined,
          height: sceneHeight ?? undefined,
          textContent,
        }

        const existing = await prisma.scene.findUnique({
          where: { sceneCode },
          select: { id: true, vnId: true },
        })
        if (existing) {
          if (existing.vnId !== novelId) {
            throw httpError(
              `Scene code collision detected for ${localId}. Retry after regenerating slide id.`,
              409,
            )
          }
          scene = await prisma.scene.update({
            where: { id: existing.id },
            data: sceneData,
          })
        } else {
          try {
            scene = await prisma.scene.create({ data: sceneData })
          } catch (err) {
            if (!(err && typeof err === 'object' && err.code === 'P2002')) {
              throw err
            }
            // Race-safe recovery: another request created same sceneCode.
            const raced = await prisma.scene.findUnique({
              where: { sceneCode },
              select: { id: true, vnId: true },
            })
            if (!raced || raced.vnId !== novelId) {
              throw httpError(
                `Scene code collision detected for ${localId}. Retry after regenerating slide id.`,
                409,
              )
            }
            scene = await prisma.scene.update({
              where: { id: raced.id },
              data: sceneData,
            })
          }
        }
      }

      syncedSlides.push({ localId, backendId: scene.id.toString() })
    }

    const syncedSceneIds = syncedSlides.map((s) => BigInt(s.backendId))
    const existingScenes = await prisma.scene.findMany({
      where: { vnId: novelId },
      select: { id: true },
    })
    const orphanIds = existingScenes
      .map((s) => s.id)
      .filter((id) => !syncedSceneIds.some((sid) => sid === id))

    if (orphanIds.length > 0) {
      await prisma.choice.updateMany({
        where: { nextSceneId: { in: orphanIds } },
        data: { nextSceneId: null },
      })
      const removed = await prisma.scene.deleteMany({
        where: { id: { in: orphanIds }, vnId: novelId },
      })
      console.log(
        '[SyncController] Removed orphaned scenes:',
        orphanIds.map((id) => id.toString()),
        `count=${removed.count}`,
      )
    }

    console.log('[SyncController] All slides synced:', syncedSlides)

    return res.json(
      ApiResponse.success({
        novelId: novelId.toString(),
        syncedSlides,
        syncedAt: new Date().toISOString(),
      }),
    )
  } catch (err) {
    console.error('[SyncController] Error:', err?.message)
    console.error('[SyncController] Stack:', err?.stack)
    console.error('Sync error details:', err)
    const status =
      err && typeof err === 'object' && typeof err.statusCode === 'number'
        ? err.statusCode
        : 500
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? String(err.message)
        : 'Unknown error'
    return res.status(status).json(
      ApiResponse.error(status === 500 ? `Sync failed: ${msg}` : msg),
    )
  }
})

// POST /api/sync/thumbnail/:slideId
// Receives a thumbnail image, uploads to Azure, then stores its URL in scene.textContent.
const uploadSlideThumbnail = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const file = req.file
  const userId = req.user?.id
  const slideId = req.params?.slideId

  if (!file?.buffer) {
    return res.status(400).json(ApiResponse.error('No thumbnail provided'))
  }
  if (!slideId || !/^\d+$/.test(String(slideId))) {
    return res.status(400).json(ApiResponse.error('Invalid slideId'))
  }
  if (!userId || typeof userId !== 'number') {
    return res.status(401).json(ApiResponse.error('Authorization required'))
  }

  console.log('[SyncController] Uploading thumbnail for slide:', slideId)
  console.log('[SyncController] File size:', file.size, 'bytes')

  const sceneId = BigInt(slideId)
  await assertSceneOwned(prisma, sceneId, userId)

  try {
    const upload = await blobService.uploadBuffer(file.buffer, {
      originalName: `thumbnail-${slideId}.jpg`,
      mimeType: file.mimetype || 'image/jpeg',
      folder: 'thumbnails',
      userId: userId.toString(),
    })

    console.log('[SyncController] Thumbnail uploaded:', upload.url)

    const scene = await prisma.scene.findUnique({
      where: { id: sceneId },
      select: { textContent: true },
    })

    const raw = scene?.textContent
    let payload = {}
    if (raw && typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          payload = parsed
        }
      } catch {
        // Ignore parse errors: we'll overwrite with a new minimal payload.
      }
    }

    payload.thumbnailUrl = upload.url

    await prisma.scene.update({
      where: { id: sceneId },
      data: { textContent: JSON.stringify(payload) },
    })

    return res.json(
      ApiResponse.success({
        thumbnailUrl: upload.url,
        blobName: upload.blobName,
        slideId: slideId.toString(),
      }),
    )
  } catch (err) {
    console.error('[SyncController] Thumbnail upload error:', err)
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? String(err.message)
        : String(err)
    return res.status(500).json(ApiResponse.error(`Thumbnail upload failed: ${msg}`))
  }
})

module.exports = {
  syncProject,
  uploadSlideThumbnail,
}

