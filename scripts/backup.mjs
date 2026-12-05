// Бэкап текущей версии проекта в backups/world-evolved-golden-track-v<версия>.zip
// В архив входят исходники и собранный dist (без node_modules и старых архивов).
// Запуск: npm run backup
import { createWriteStream, readFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZipArchive } from 'archiver'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const version = pkg.version

const outDir = resolve(root, 'backups')
mkdirSync(outDir, { recursive: true })
const outFile = join(outDir, `world-evolved-golden-track-v${version}.zip`)

const output = createWriteStream(outFile)
const archive = new ZipArchive({ zlib: { level: 9 } })

output.on('close', () => {
  console.log(`✓ ${outFile} (${archive.pointer()} байт), версия ${version}`)
})
archive.on('error', (err) => {
  console.error('Ошибка бэкапа:', err)
  process.exitCode = 1
  output.destroy()
})

archive.pipe(output)
archive.glob('**/*', {
  cwd: root,
  dot: true,
  ignore: ['node_modules/**', 'backups/**', '.git/**', '**/*.zip'],
})
await archive.finalize()
