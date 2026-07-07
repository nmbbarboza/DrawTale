'use strict'

const { Prisma } = require('@prisma/client')

/**
 * Deletes a visual novel and dependent rows that lack ON DELETE CASCADE in the database.
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {bigint} novelId
 */
async function deleteVisualNovelById(prisma, novelId) {
  const id =
    typeof novelId === 'bigint' ? novelId : BigInt(String(novelId))

  await prisma.$transaction(async (tx) => {
    // Social / engagement first (FKs without ON DELETE CASCADE in SQL Server).
    await tx.$executeRaw(
      Prisma.sql`DELETE FROM novel_reactions WHERE novel_id = ${id}`,
    )
    await tx.$executeRaw(
      Prisma.sql`DELETE FROM novel_favorites WHERE novel_id = ${id}`,
    )
    await tx.$executeRaw(
      Prisma.sql`DELETE FROM novel_ratings WHERE novel_id = ${id}`,
    )
    await tx.$executeRaw(
      Prisma.sql`DELETE FROM novel_views WHERE novel_id = ${id}`,
    )
    await tx.novelComment.updateMany({
      where: { novelId: id },
      data: { parentId: null },
    })
    await tx.novelComment.deleteMany({ where: { novelId: id } })
    await tx.downloadOffline.deleteMany({ where: { vnId: id } })
    await tx.report.deleteMany({ where: { targetVnId: id } })
    await tx.notification.updateMany({
      where: { novelId: id },
      data: { novelId: null },
    })
    await tx.editorialPost.updateMany({
      where: { novelId: id },
      data: { novelId: null },
    })
    await tx.visualNovel.updateMany({
      where: { forkedFromId: id },
      data: { forkedFromId: null },
    })

    const scenes = await tx.scene.findMany({
      where: { vnId: id },
      select: { id: true },
    })
    const sceneIds = scenes.map((s) => s.id)

    if (sceneIds.length > 0) {
      await tx.condition.deleteMany({
        where: {
          OR: [
            { choice: { sceneId: { in: sceneIds } } },
            { variable: { vnId: id } },
          ],
        },
      })
      await tx.choice.deleteMany({
        where: {
          OR: [
            { sceneId: { in: sceneIds } },
            { nextSceneId: { in: sceneIds } },
          ],
        },
      })
      await tx.dialogue.deleteMany({ where: { sceneId: { in: sceneIds } } })
      await tx.vnProgress.deleteMany({
        where: {
          OR: [{ vnId: id }, { currentSceneId: { in: sceneIds } }],
        },
      })
      await tx.scene.deleteMany({ where: { vnId: id } })
    } else {
      await tx.vnProgress.deleteMany({ where: { vnId: id } })
    }

    await tx.character.updateMany({
      where: { vnId: id },
      data: { defaultSpriteId: null },
    })

    await tx.visualNovel.delete({ where: { id } })
  })
}

module.exports = { deleteVisualNovelById }
