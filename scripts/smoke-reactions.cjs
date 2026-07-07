'use strict'
/**
 * Smoke: login → GET novel → POST like → POST dislike → POST favourite
 */
require('dotenv').config()
const base = `http://127.0.0.1:${Number(process.env.PORT) || 3000}`

async function j(res) {
  const t = await res.text()
  try {
    return JSON.parse(t)
  } catch {
    return { _raw: t }
  }
}

async function main() {
  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: process.env.TEST_EMAIL,
      password: process.env.TEST_PASSWORD,
    }),
  })
  const loginBody = await j(loginRes)
  if (!loginRes.ok) {
    console.error('[smoke] login failed', loginRes.status, loginBody)
    process.exit(1)
  }
  const token = loginBody?.data?.accessToken
  if (!token) {
    console.error('[smoke] no token')
    process.exit(1)
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }

  const listRes = await fetch(`${base}/api/novels?limit=1`, { headers })
  const listBody = await j(listRes)
  const novelId = listBody?.data?.items?.[0]?.id
  if (!novelId) {
    console.error('[smoke] no published novel found')
    process.exit(1)
  }

  const likeRes = await fetch(`${base}/api/novels/${novelId}/like`, {
    method: 'POST',
    headers,
  })
  const likeBody = await j(likeRes)
  console.log('[smoke] like', likeRes.status, likeBody?.data ?? likeBody)

  const dislikeRes = await fetch(`${base}/api/novels/${novelId}/dislike`, {
    method: 'POST',
    headers,
  })
  const dislikeBody = await j(dislikeRes)
  console.log('[smoke] dislike', dislikeRes.status, dislikeBody?.data ?? dislikeBody)

  const favRes = await fetch(`${base}/api/novels/${novelId}/favourite`, {
    method: 'POST',
    headers,
  })
  const favBody = await j(favRes)
  console.log('[smoke] favourite', favRes.status, favBody?.data ?? favBody)

  const detailRes = await fetch(`${base}/api/novels/${novelId}`, { headers })
  const detailBody = await j(detailRes)
  const novel = detailBody?.data?.novel ?? detailBody?.novel
  console.log('[smoke] detail', {
    readingStructure: novel?.readingStructure,
    userReaction: novel?.userReaction,
    isFavourited: novel?.isFavourited,
    likes: novel?._count?.likes,
    dislikes: novel?._count?.dislikes,
    reactionScore: novel?.reactionScore,
  })

  const ok = likeRes.ok && dislikeRes.ok && favRes.ok && detailRes.ok
  console.log(ok ? '\n✓ Reactions API smoke passed' : '\n✗ Reactions API smoke failed')
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
