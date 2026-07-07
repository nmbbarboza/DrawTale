'use strict'

function normalizePrimaryContentType(sceneType) {
  const t = typeof sceneType === 'string' ? sceneType.trim().toLowerCase() : ''
  if (t === 'manga') return 'illustration'
  if (t === 'cover' || t === 'text' || t === 'illustration' || t === 'vn') return t
  return 'text'
}

/** @param {string[]} sceneTypes */
function inferPrimaryContentTypeFromSceneTypes(sceneTypes) {
  const types = [
    ...new Set(
      (sceneTypes ?? [])
        .map((t) => normalizePrimaryContentType(t))
        .filter((t) => t !== 'cover'),
    ),
  ]
  if (!types.length) return null
  if (types.length === 1) return types[0]
  return 'mixed'
}

function normalizeReadingStructure(value) {
  return value === 'anthology' ? 'anthology' : 'continuous'
}

/** @param {string[]} sceneTypes @param {unknown} storedReadingStructure */
function resolveEffectiveReadingStructureFromSceneTypes(sceneTypes, storedReadingStructure) {
  if (inferPrimaryContentTypeFromSceneTypes(sceneTypes) === 'mixed') {
    return 'anthology'
  }
  return normalizeReadingStructure(storedReadingStructure)
}

/** @param {import('@prisma/client').PrismaClient} prisma @param {bigint[]} novelIds */
async function getNovelSceneMetaMap(prisma, novelIds) {
  if (!novelIds.length) return new Map()
  const scenes = await prisma.scene.findMany({
    where: { vnId: { in: novelIds } },
    orderBy: [{ vnId: 'asc' }, { orderNumber: 'asc' }],
    select: { vnId: true, sceneType: true },
  })
  const byNovel = new Map()
  for (const scene of scenes) {
    const id = scene.vnId.toString()
    if (!byNovel.has(id)) byNovel.set(id, [])
    byNovel.get(id).push(scene.sceneType)
  }
  const result = new Map()
  for (const [id, types] of byNovel) {
    result.set(id, {
      primaryContentType: inferPrimaryContentTypeFromSceneTypes(types),
      sceneTypes: types,
    })
  }
  return result
}

module.exports = {
  normalizePrimaryContentType,
  inferPrimaryContentTypeFromSceneTypes,
  normalizeReadingStructure,
  resolveEffectiveReadingStructureFromSceneTypes,
  getNovelSceneMetaMap,
}
