# Код-ревью `world-evolved-golden-track` v0.4.18

**Проект:** `C:\Users\User\OpenWork Chat\world-evolved-golden-track`  
**Проверяемый коммит:** `9aaa742` — `v0.4.18 - userscript build; robust style injection at document-start`  
**Дата проверки:** 06.12.2026  
**Статус:** условно готово к использованию; перед стабильной публикацией желательно выполнить ручной E2E-тест userscript через Tampermonkey/Violentmonkey.

---

## 1. Краткий итог

Критических ошибок сборки и синтаксических проблем не обнаружено. Userscript корректно генерируется из production-бандла, сетевые smoke-тесты проходят, основные проблемы предыдущих версий исправлены:

- сопоставление событий выполняется по `EventId`, а не только по координатам;
- удаляются старые классы подсветки и `title`;
- закрываются tooltip погонь при выключении;
- маркеры удаляются из отслеживаемого набора на событии `remove`;
- добавлены таймауты, `AbortController` и проверка `response.ok`;
- polling останавливается в скрытой вкладке;
- исправлено зависание focus-подсветки при перестроении списка лобби;
- добавлена обработка запуска на `document-start` без `document.documentElement`.

Главное замечание: команда `npm run userscript` не запускает production-сборку автоматически и может собрать userscript из устаревшего `dist`.

---

## 2. Выполненные проверки

| Проверка | Результат |
|---|---:|
| `npm run typecheck` | ✅ пройдено |
| `npm run build` | ✅ пройдено |
| `npm run userscript` | ✅ пройдено |
| `npm run smoke` | ✅ пройдено |
| `node --check world-evolved-golden-track.user.js` | ✅ пройдено |
| Проверка SHA-256 generated userscript | ✅ совпадает |
| Загрузка `https://world-evolved.ru/worldmap/` | ✅ успешно |
| Matchmaking endpoint | ✅ HTTP 200 |
| WorldMap API | ✅ HTTP 200 |
| Количество событий в API | ✅ 214 |
| Наличие необходимых полей событий | ✅ |

Smoke-тест:

```text
✓ matchmaking: HTTP ok — HTTP 200
✓ matchmaking: #boosted_event_name
✓ matchmaking: .lobby-item-inner
✓ worldmap: HTTP ok — HTTP 200
✓ worldmap: есть события — 214 шт.
✓ worldmap: ключи события — все на месте

Все проверки пройдены.
```

Generated userscript:

```text
Размер: около 32 КБ
SHA-256: f352481e8f004521b90e4d8a464f4a40458d524253e0c934aca1da22952a9686
```

---

## 3. Положительные изменения в v0.4.18

### 3.1. Корректный запуск на `document-start`

В `src/worldmap-main.ts` добавлена функция `whenDomReady()`, которая откладывает инъекцию стилей до появления `document.documentElement`.

Это важно для userscript с:

```js
// @run-at       document-start
```

Без этой обработки добавление `<style>` могло происходить слишком рано.

### 3.2. Userscript-сборка

`build-userscript.mjs` корректно добавляет:

- userscript metadata header;
- `@match` для обоих доменов;
- `@updateURL` и `@downloadURL`;
- `@grant none`;
- мост состояния через `localStorage` и `postMessage`;
- кнопку включения/выключения.

### 3.3. Сопоставление по `EventId`

Текущая логика:

```ts
function isTarget(marker: LeafletMarker): boolean {
  const id = markerEventId(marker)
  return id !== undefined && targetEventIds.has(id)
}
```

Это устраняет ошибочную подсветку другой трассы при совпадении координат.

### 3.4. Очистка подсветки

В `clearHighlights()` теперь удаляется нативный `title`:

```ts
el.removeAttribute('title')
```

Также закрываются tooltip погонь:

```ts
for (const { marker } of pursuitMarkers) marker.closeTooltip?.()
```

### 3.5. Очистка `allMarkers`

Маркеры удаляются из набора при снятии с карты:

```ts
marker.on('remove', () => allMarkers.delete(marker))
```

Это предотвращает бесконечный рост массива при смене ротаций и перерисовке карты.

### 3.6. Надежные сетевые запросы

Добавлены:

- `AbortController`;
- таймаут `FETCH_TIMEOUT_MS`;
- проверка `res.ok`;
- отмена запросов при выключении.

### 3.7. Пауза polling в фоне

При `document.hidden` таймеры останавливаются и запускаются снова после возврата пользователя во вкладку.

### 3.8. Исправление focus-подсветки

Список лобби использует делегирование `mouseover`/`mouseout` через общий контейнер. При перестроении списка вызывается `setFocus(null)`, поэтому подсветка не должна оставаться навсегда после удаления строки.

---

## 4. Найденные замечания

### Средний приоритет: `npm run userscript` может использовать устаревший `dist`

Скрипт `scripts/build-userscript.mjs` читает:

```js
const enginePath = resolve(root, 'dist/src/worldmap-main.js')
```

Но в `package.json` сейчас:

```json
"userscript": "node scripts/build-userscript.mjs"
```

Команда не выполняет `npm run build`. Если исходники изменены, а `dist` не пересобран, userscript будет создан из старого бандла.

#### Рекомендация

Сделать команду самодостаточной:

```json
"userscript": "npm run build && node scripts/build-userscript.mjs"
```

Либо добавить отдельную команду:

```json
"build:userscript": "npm run build && node scripts/build-userscript.mjs"
```

### Средний приоритет: отсутствует полный E2E-тест через userscript manager

Синтаксис, сборка, содержимое userscript и работа сайта проверены. Однако не был выполнен полный сценарий через Tampermonkey/Violentmonkey:

1. установка `.user.js`;
2. запуск на `document-start`;
3. появление кнопки `★ ЗЗЧ`;
4. выключение и повторное включение;
5. сохранение состояния после перезагрузки;
6. работа в Firefox и старом Chromium.

Перед стабильной публикацией рекомендуется вручную проверить минимум:

- Firefox + Tampermonkey или Violentmonkey;
- Chrome/Edge + Tampermonkey;
- старый Chromium, ради которого добавлялась userscript-версия.

### Низкий приоритет: отдельное хранилище состояния

Userscript использует:

```js
localStorage.setItem('we-golden-enabled', ...)
```

Расширение использует `chrome.storage.local`. Состояния не синхронизируются. Это приемлемо, если расширение и userscript рассматриваются как альтернативные варианты. Рекомендуется явно указать это в README.

### Низкий приоритет: кнопка добавляется в `<html>`

Кнопка userscript добавляется через:

```js
document.documentElement.appendChild(b)
```

В современных браузерах это работает, но для максимальной совместимости со старыми браузерами можно дождаться `document.body` или перенести кнопку в `body` после его появления.

### Низкий приоритет: предупреждение Vite

Сборка выводит предупреждение:

```text
inlineDynamicImports option is ignored because codeSplitting: false is set
```

Это не ломает сборку, но конфигурацию Vite желательно привести в соответствие, чтобы убрать лишнее предупреждение.

---

## 5. Рекомендации перед следующим релизом

### Обязательно

1. Сделать команду сборки userscript самодостаточной:

   ```json
   "userscript": "npm run build && node scripts/build-userscript.mjs"
   ```

2. Выполнить ручной E2E-тест в Tampermonkey или Violentmonkey.

### Желательно

3. Добавить smoke-проверку generated userscript:

   - корректная версия;
   - наличие `@match`;
   - наличие `@run-at document-start`;
   - наличие `@grant none`;
   - наличие `we-us-toggle`;
   - отсутствие `sourceMappingURL`;
   - наличие `AbortController` и `EventId`.

4. Обновить README и явно указать, что userscript и расширение имеют независимое состояние.

5. Убрать или скорректировать предупреждение Vite.

---

## 6. Финальная оценка

| Область | Оценка |
|---|---:|
| TypeScript и типизация | 9/10 |
| Production build | 9/10 |
| Логика расширения | 8.5/10 |
| Userscript bridge | 8/10 |
| Обработка сетевых ошибок | 9/10 |
| Производительность | 8.5/10 |
| Совместимость со старыми браузерами | 7.5/10 — нужен реальный E2E-тест |
| Готовность к публикации | готово для тестовой публикации |

## Заключение

Версия `0.4.18` заметно надежнее предыдущих ревизий и не имеет обнаруженных блокирующих проблем. Основные риски связаны не с текущей логикой, а с процессом сборки userscript и отсутствием проверки через реальный userscript manager.

**Рекомендация:** принять изменения для тестовой публикации после добавления автоматической пересборки перед генерацией userscript; для стабильного релиза дополнительно выполнить ручной E2E-тест в Tampermonkey/Violentmonkey.
