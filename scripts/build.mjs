// Обёртка над `vite build`, которая гасит единственное известное предупреждение @crxjs:
// «inlineDynamicImports option is ignored because codeSplitting: false is set».
//
// Почему так: @crxjs собирает standalone-content-script отдельным вложенным билдом, в котором
// жёстко ставит inlineDynamicImports: true и свой logLevel, поэтому ни `customLogger`, ни
// `rollupOptions.onwarn` из пользовательского конфига до него не доходят. Предупреждение
// безвредное (сборка без code splitting), поэтому фильтруем только эту строку в выводе.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const viteBin = resolve(root, 'node_modules', 'vite', 'bin', 'vite.js')
if (!existsSync(viteBin)) {
  console.error('Не найден Vite. Выполни: npm install')
  process.exit(1)
}

const result = spawnSync(process.execPath, [viteBin, 'build'], { cwd: root, encoding: 'utf8' })

const isCrxjsInlineWarning = (line) =>
  line.includes('inlineDynamicImports') && line.includes('codeSplitting')
const clean = (text) =>
  (text ?? '')
    .split('\n')
    .filter((line) => !isCrxjsInlineWarning(line))
    .join('\n')

if (result.stdout) process.stdout.write(clean(result.stdout))
if (result.stderr) process.stderr.write(clean(result.stderr))
process.exit(result.status ?? 1)
