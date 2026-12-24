#!/usr/bin/env node
import { writeSync } from 'node:fs'

// Node leaves with 0 when it runs out of work and with 1 when it crashes. Neither may look like an answer.
process.exitCode = 2

function fail(error) {
  try {
    const text = String(error?.message ?? error).replace(/[^\x20-\x7e\n]/g, '?')
    writeSync(2, `cascadeflip: ${text}\n`)
  } finally {
    process.exit(2)
  }
}
process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)

import('../src/cli.js')
  .then(({ main }) => main(process.argv.slice(2)))
  .then((code) => { process.exitCode = code }, fail)
