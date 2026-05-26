'use strict'

/**
 * Smoke: login (cliente não-Studio) → GET /novels/mine → PATCH metadados → POST /novels/publish
 * Usa variáveis do .env: TEST_EMAIL, TEST_PASSWORD, PORT (opcional)
 */
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') })

const base =
  process.argv[2] ||
  process.env.SMOKE_API_BASE ||
  `http://127.0.0.1:${Number(process.env.PORT) || 3000}`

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
    console.error('[smoke] login HTTP', loginRes.status, loginBody)
    process.exit(1)
  }
  const token = loginBody?.data?.accessToken
  if (!token) {
    console.error('[smoke] sem accessToken', loginBody)
    process.exit(1)
  }
  console.log('[smoke] login OK user', loginBody?.data?.user?.username)

  const mineRes = await fetch(`${base}/api/novels/mine`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const mineBody = await j(mineRes)
  if (!mineRes.ok) {
    console.error('[smoke] novels/mine HTTP', mineRes.status, mineBody)
    process.exit(1)
  }
  const items = mineBody?.data?.items ?? []
  if (!items.length) {
    console.error(
      '[smoke] Nenhuma novel em /novels/mine — cria uma no Studio/sync ou POST /api/novels antes de correr este script.',
    )
    process.exit(2)
  }
  const novelId = items[0].id
  console.log('[smoke] usando novel id', novelId)

  const patchRes = await fetch(`${base}/api/novels/${novelId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      tags: ['smoke', 'api'],
      ageRating: '12+',
      language: 'pt-PT',
      visibility: 'public',
      localProjectId: 'smoke-local-project-001',
    }),
  })
  const patchBody = await j(patchRes)
  if (!patchRes.ok) {
    console.error('[smoke] PATCH novel HTTP', patchRes.status, patchBody)
    process.exit(1)
  }
  if (!patchBody?.success) {
    console.error('[smoke] PATCH novel resposta', patchBody)
    process.exit(1)
  }
  console.log('[smoke] PATCH novel OK', {
    tags: patchBody?.data?.novel?.tags,
    ageRating: patchBody?.data?.novel?.ageRating,
    language: patchBody?.data?.novel?.language,
    visibility: patchBody?.data?.novel?.visibility,
    localProjectId: patchBody?.data?.novel?.localProjectId,
  })

  const publishRes = await fetch(`${base}/api/novels/publish`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: patchBody?.data?.novel?.title || 'Smoke publish',
      description: 'Smoke test publish metadata',
      novelId,
      projectId: 'smoke-local-project-001',
      status: 'draft',
      genre: 'Outro',
      tags: ['smoke', 'publish'],
      ageRating: 'all',
      language: 'pt-PT',
      visibility: 'public',
      publishMode: 'full',
      slideIds: ['a', 'b'],
    }),
  })
  const publishBody = await j(publishRes)
  if (!publishRes.ok) {
    console.error('[smoke] POST publish HTTP', publishRes.status, publishBody)
    process.exit(1)
  }
  if (!publishBody?.success) {
    console.error('[smoke] POST publish resposta', publishBody)
    process.exit(1)
  }
  console.log('[smoke] POST /novels/publish OK', publishBody?.data)
  console.log('[smoke] concluído com sucesso')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
