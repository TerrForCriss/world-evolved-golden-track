// Generates the embedded pursuit icons (data URLs):
//   design/variant4-pursuit_upd_3_fixed_new.png -> src/pursuit-icon.ts   (значок погоней на карте)
//   design/pursuit-TE.png                        -> src/pursuit-te-icon.ts (переключатель «TE» в полоске классов)
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function dataUrl(rel) {
  return 'data:image/png;base64,' + readFileSync(join(root, rel)).toString('base64')
}

const mapIcon = `// Значок погони в стиле карты. Сгенерирован из design/variant4-pursuit_upd_3_fixed_new.png.
// Встроен как data URL.
export const PURSUIT_ICON =
  '${dataUrl('design/variant4-pursuit_upd_3_fixed_new.png')}'
`
const teIcon = `// Значок переключателя погоней в полоске классов (в стиле кнопок классов).
// Сгенерирован из design/pursuit-TE.png. Встроен как data URL.
export const PURSUIT_TE_ICON =
  '${dataUrl('design/pursuit-TE.png')}'
`

writeFileSync(join(root, 'src', 'pursuit-icon.ts'), mapIcon)
writeFileSync(join(root, 'src', 'pursuit-te-icon.ts'), teIcon)
console.log('wrote src/pursuit-icon.ts', mapIcon.length, 'chars')
console.log('wrote src/pursuit-te-icon.ts', teIcon.length, 'chars')
