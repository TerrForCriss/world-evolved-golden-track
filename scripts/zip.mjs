// Упаковывает собранное расширение (папку dist) в ZIP для загрузки в Chrome.
// Запуск: npm run build && npm run zip
import { createWriteStream, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZipArchive } from 'archiver'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const distDir = resolve(root, 'dist')
const outFile = resolve(root, 'world-evolved-golden-track.zip')

if (!existsSync(distDir)) {
  console.error('Папка dist не найдена. Сначала выполни: npm run build')
  process.exit(1)
}

const output = createWriteStream(outFile)
const archive = new ZipArchive({ zlib: { level: 9 } })

output.on('close', () => {
  console.log(`✓ ${outFile} (${archive.pointer()} байт)`)
})
archive.on('error', (err) => {
  throw err
})

archive.pipe(output)
archive.directory(distDir, false)
await archive.finalize()
