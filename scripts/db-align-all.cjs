'use strict'
/**
 * Alinha schema recente (ratings + reactions) e verifica estado.
 * Ordem: reading_structure/scene_ratings → novel_reactions → verify.
 */
const { spawnSync } = require('node:child_process')
const path = require('node:path')

const root = path.join(__dirname, '..')
const node = process.execPath

function run(script) {
  const res = spawnSync(node, [path.join(__dirname, script)], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

run('apply-ratings-schema.cjs')
run('apply-reactions-schema.cjs')
run('apply-community-comment-replies.cjs')
run('apply-social-schema.cjs')
run('verify-recent-schema.cjs')
console.log('\n[db] align-all complete')
