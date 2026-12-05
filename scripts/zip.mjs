// Упаковывает собранное расширение (папку dist) в ZIP для загрузки в Chrome.
// Имя архива содержит версию из package.json; sourcemap-файлы в релиз не попадают.
// Запуск: npm run build && npm run zip
import { createWriteStream, existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZipArchive } from 'archiver'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const distDir = resolve(root, 'dist')

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const outFile = resolve(root, `world-evolved-golden-track-v${pkg.version}.zip`)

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
  console.error('Ошибка упаковки:', err)
  process.exitCode = 1
  output.destroy()
})

archive.pipe(output)
archive.glob('**/*', { cwd: distDir, dot: true, ignore: ['**/*.map'] })
await archive.finalize()
