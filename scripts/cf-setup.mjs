#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('..', import.meta.url).pathname
const wrangler = process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler'
const run = (args, options = {}) => execFileSync(wrangler, args, { cwd: root, encoding: 'utf8', stdio: 'pipe', ...options })

function parseJsonOutput(output) {
  const start = output.indexOf('{'); const end = output.lastIndexOf('}')
  return start >= 0 && end >= start ? JSON.parse(output.slice(start, end + 1)) : null
}

try { run(['whoami']) } catch {
  console.error('Cloudflare login is required. Run: pnpm exec wrangler login')
  process.exit(1)
}

let config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
if (config.includes('REPLACE_WITH_D1_DATABASE_ID')) {
  console.log('Creating/checking D1 database sun-panel-db...')
  let databases
  try { databases = parseJsonOutput(run(['d1', 'list', '--json'])) || [] } catch (error) {
    console.error(error.stdout || error.message)
    process.exit(1)
  }
  let existing = databases.find((database) => database.name === 'sun-panel-db')
  if (!existing) {
    let created
    try {
      created = parseJsonOutput(run(['d1', 'create', 'sun-panel-db', '--use-remote', '--binding', 'DB']))
    } catch (error) {
      console.error(error.stdout || error.message)
      process.exit(1)
    }
    existing = created?.d1_databases?.[0]
  }
  const id = existing?.uuid || existing?.database_id
  if (!id) { console.error('Wrangler did not return a D1 database id. Create it and rerun cf:setup.'); process.exit(1) }
  config = config.replace('REPLACE_WITH_D1_DATABASE_ID', id).replace(/\n\s*"remote": true,?/, '')
  writeFileSync(new URL('../wrangler.jsonc', import.meta.url), config)
  console.log(`Saved D1 id ${id} to wrangler.jsonc`)
}

try { run(['r2', 'bucket', 'create', 'sun-panel-uploads']) } catch (error) {
  const output = `${error.stdout || ''}${error.stderr || ''}`
  if (!/already exists|already created|name is already in use/i.test(output)) { console.error(output || error.message); process.exit(1) }
}

try { run(['d1', 'migrations', 'apply', 'sun-panel-db', '--remote'], { stdio: 'inherit' }) } catch { process.exit(1) }
console.log('\nCloudflare resources are ready. Set required secrets before deploy:')
console.log('  pnpm exec wrangler secret put BOOTSTRAP_SECRET')
console.log('  pnpm exec wrangler secret put SSO_GITHUB_CLIENT_SECRET   # only when GitHub SSO is enabled')
console.log('  pnpm exec wrangler secret put SSO_GOOGLE_CLIENT_SECRET   # only when Google SSO is enabled')
console.log('\nThen run: pnpm run cf:deploy')
