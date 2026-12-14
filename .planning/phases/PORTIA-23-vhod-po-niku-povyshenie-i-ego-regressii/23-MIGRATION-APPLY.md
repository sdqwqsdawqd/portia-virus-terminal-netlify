# Phase 23: инструкция владельцу — миграции доступа 21–23 и закрытие по умолчанию

Дата записи: 2026-11-14. Это документ для владельца: что применять, в каком порядке, как запускать и как убедиться, что функции и таблицы на месте и закрытие включено.

**Агент не применил ничего и нигде**: ни SQL, ни CLI, ни подключения к какой-либо базе. Всё ниже — текст. Владелец применяет миграции к своей базе сам (решение владельца 2026-11-14, 2a). Рекомендация: сначала изолированный тестовый проект и резервная копия, потом основная база; решение за владельцем.

## Что изменится на сайте

До применения (так сайт ведёт себя сейчас, когда функций доступа в базе нет):

- Гость видит закрытый экран «Заявка на доступ» с формой. Отправка показывает «Не удалось отправить заявку. Проверьте соединение и повторите.», потому что таблиц и функций заявок нет.
- В логе сервера один раз за запуск строка вида «… treating closure as ON (fail-closed) …».
- Редактор входит через «ВХОД ДЛЯ РЕДАКТОРА» и видит рабочий стол без карточки заявки.

После применения всех восьми файлов:

- Закрытие сайта включено по умолчанию (решение 3a, оно отменяет D-01). Менять флаг по-прежнему может только владелец.
- Гость видит форму заявки и статусы; одобренное устройство видит рабочий стол; редактор входит без заявки.

Отдельно: до Phase 25 закрытие скрывает только интерфейс рабочего стола. Маршруты `/api/content` и `/api/employees` по-прежнему отдают данные по прямому запросу (T-23-31). Закрытие API, CDN и чек-лист production — Phase 25, в эту инструкцию не входят.

## Перед началом

- Сделайте резервную копию базы.
- Проверьте инструменты: `supabase --version` и наличие `psql` (он нужен для шага секрета).
- Серверные секреты (здесь только имена, значения никуда не записывайте и не присылайте):
  - `PORTIA_PROMOTION_DEVICE_SECRET` — уже есть, он же секрет сессии доступа;
  - `PORTIA_ACCESS_SUBMIT_SECRET` — новое случайное значение от 32 символов, отличное от всех остальных секретов. Положите его в `.env.local` для dev и в переменные Netlify.
- Правило: при первой ошибке остановитесь и пришлите текст ошибки, предварительно убрав из него секреты. Не повторяйте частично применённый файл вслепую.

## Порядок применения

Восемь файлов из `supabase/migrations/`, строго по возрастанию версии. Миграции `20261101000000`, `20261101000100` и `20261101000200` применены вами в Phase 16 и в список не входят.

1. `20261104000000_portia_rename_virus_classes.sql` — меняет данные контента: переименование девяти значений классов вирусов в `portia_content` (`viruses`, `recycledViruses`), у изменённых строк `revision + 1`.
2. `20261104000100_portia_editor_notes.sql` — создаёт таблицу заметок редактора `portia_editor_notes`.
3. `20261106000000_portia_drop_editor_notes.sql` — удаляет эту таблицу (заметки убраны). Итог пары 2–3: таблицы нет.
4. `20261109000000_portia_access_foundation.sql` — фундамент доступа: таблицы людей, заявок, журнала, настроек и секретов, функции `portia_access_*`, флаг закрытия (в этом файле он выключен).
5. `20261110000000_portia_users_tab.sql` — функции вкладки «Пользователи»: списки заявок и людей, история, кандидаты массового одобрения, удержание последних 20 записей журнала.
6. `20261112000000_portia_access_decision_mark.sql` — ответ об одобрении заявки содержит ключ ника для свежей отметки таблицы.
7. `20261113000000_portia_access_promotion.sql` — «Повышение» привязано к одобренной заявке на этом устройстве: подписанные функции `portia_promo_secure_*`, старые права участника отозваны.
8. `20261114000000_portia_access_closure_default_on.sql` — закрытие включено по умолчанию: `default true`, строка `main` включена, если владелец её не переключал, функция при отсутствии строки отвечает true.

Замечания:

- Файлы 1–3 по записи 21-MIGRATION-APPLY.md идут до фундамента. Файлы 2 и 3 применяются только вместе и подряд.
- Если вы решили не применять 1–3 сейчас, остановитесь и скажите об этом: `db push` их не пропускает, а пропуск оставит в истории разрыв.
- Зависимости: файл 4 требует шага секрета (см. ниже); 5 и 6 требуют 4; 7 требует 4–6; файл 8 применяется последним.
- Миграции не содержат `begin` и `commit`: транзакцией управляет CLI или psql.

## Проверка до применения

Только чтение.

- История миграций: `select version from supabase_migrations.schema_migrations order by version;`. Ожидаются три версии `20261101…` (Phase 16); версий из списка выше быть не должно.
- `supabase migration list` с удалённой целью (флаг цели смотрите в `--help`, см. следующий раздел).
- `supabase db push --dry-run` с удалённой целью: должны быть перечислены ровно ещё не применённые файлы списка выше.

Если истории нет, а файлы Phase 16 уже применены (см. `16-PRODUCTION-POSTFLIGHT.md`), сначала отметьте их по одной версии командой `supabase migration repair --status applied <версия>` с удалённой целью. Если dry-run показывает файлы `20261101…`, остановитесь: цель выбрана неверно или история потеряна.

## Как применить

Вариант A (рекомендуется): `supabase db push` с удалённой целью.

- В CLI v3 удалённая цель задаётся флагом `--remote`; без него целью будет локальная база. В более старых версиях используйте `--linked` или `--db-url "<строка подключения>"`. Флаги сверьте по `supabase db push --help`.
- Подтверждение не пропускайте и `--yes` не используйте.
- CLI применяет файлы по порядку и записывает версии в историю.

Вариант B: `psql "<строка подключения>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/<файл>` по одному файлу в порядке списка. Затем для каждой применённой версии: `supabase migration repair --status applied <версия>`.

Дополнительно:

- SQL Editor в Dashboard годится только для проверок, не для применения.
- Файл 8 вручную повторно не запускайте (см. «Откат и выключение закрытия»).

## Секрет подписи заявок

Без секрета каждая заявка получает `unauthorized` (так задумано: fail closed). Шаг выполняется после файла 4.

1. Сгенерируйте случайное значение от 32 символов и проверьте длину до вставки: слишком короткое значение вызвало бы ошибку ограничения, а Postgres печатает строку с секретом в тексте ошибки и в логах.
2. Выполните вставку от имени владельца базы через `psql`, а не сохранённым запросом в SQL Editor (чтобы значение не осталось в истории Dashboard). Вставка со страховкой длины, точный текст из шапки фундамента:
   `insert into public.portia_access_secrets (name, secret) select 'submit', v from (select '<значение>'::text as v) t where length(v) >= 32 on conflict (name) do update set secret = excluded.secret, updated_at = now();`
3. Ожидается `INSERT 0 1`. Ответ `INSERT 0 0` значит, что значение короче 32 символов и ничего не сохранено.
4. Положите то же значение в `PORTIA_ACCESS_SUBMIT_SECRET` (`.env.local` и Netlify).

## Перезагрузка кэша схемы

Файл 8 заканчивается оператором `notify pgrst, 'reload schema';`. После применения всех файлов выполните его ещё раз отдельной командой (в варианте B это обязательно) и подождите около 10 секунд:

`notify pgrst, 'reload schema';`

Пока кэш PostgREST старый, шлюз сайта закрыт для всех, кроме редакторов (fail-closed из 23-09): он не открывается по ошибке.

## Проверки после применения

Владелец выполняет сам; всё только чтение. Результаты не записываются в GSD как пройденные, пока их не принесёт владелец.

1. Версии: `select version from supabase_migrations.schema_migrations where version >= '20261104000000' order by version;` — 8 строк.
2. Таблицы: `select table_name from information_schema.tables where table_schema = 'public' and table_name like 'portia\_access\_%' order by table_name;` — пять имён: `portia_access_journal`, `portia_access_people`, `portia_access_requests`, `portia_access_secrets`, `portia_access_settings`.
3. Функции доступа: `select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'portia\_access\_%';` — ожидается 23 (18 до 2026-11-30; +2 `portia_access_auto_revoke` и `portia_access_sheet_seen` из `20261130000000_portia_bot_bridge.sql`; +2 `portia_access_set_discord` и `portia_access_discord_answer` из `20261203000000_portia_access_discord.sql`; +1 `portia_access_discord_info` из `20261214000000_portia_users_discord.sql` — если они уже применены).
4. Защищённые функции «Повышения»: `select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'portia\_promo\_secure\_%' or p.proname in ('portia_promo_participant_key', 'portia_promo_test_proof_valid'));` — ожидается 10. Числа 20 и 10 взяты из эталонного отпечатка `supabase/fingerprint/expected/portia.fingerprint.json`, как в тесте.
5. Закрытие включено:
   - `select public.portia_access_closure_enabled();` — true;
   - `select closure_enabled, updated_by is null as never_toggled from public.portia_access_settings where id = 'main';` — true | true;
   - `select column_default from information_schema.columns where table_schema = 'public' and table_name = 'portia_access_settings' and column_name = 'closure_enabled';` — true.
6. Права:
   - `select has_function_privilege('anon', 'public.portia_access_closure_enabled()', 'execute');` — true;
   - `select has_function_privilege('anon', 'public.portia_access_set_closure(boolean)', 'execute');` — false;
   - `select has_function_privilege('anon', 'public.portia_access_submit_request(text, text, text, text, bigint, text)', 'execute');` — true.
7. Секрет без вывода значения: `select count(*) as submit_secret_ok from public.portia_access_secrets where name = 'submit' and length(secret) >= 32;` — 1.
8. Кэш PostgREST: POST на `<NEXT_PUBLIC_SUPABASE_URL>/rest/v1/rpc/portia_access_closure_enabled` с заголовками `apikey` (публикуемый ключ проекта) и `Content-Type: application/json` и телом `{}`, например через curl. Ответ `true`. Ответ с кодом PGRST202 значит, что кэш не перезагружен: повторите `notify pgrst, 'reload schema';` и подождите.
9. Необязательно, отпечаток схемы: выполните `supabase/fingerprint/portia_schema_fingerprint.sql` в `begin read only; … rollback;`, сохраните результат в JSON и сравните: `node scripts/phase16-fingerprint-compare.mjs <снятый.json> supabase/fingerprint/expected/portia.fingerprint.json`. Любое расхождение классифицирует человек.

## Проверка сайта после применения

Шаги для `/gsd-verify-work 23`:

1. Перезапустите dev-сервер: в логе нет строки «closure RPC is missing».
2. Приватное окно: закрытый экран без рабочего стола.
3. Заявка «Я из таблицы» показывает «Заявка отправлена. Ожидайте решения проверяющего.».
4. Одобрение во вкладке «Пользователи»: первое окно само открывает рабочий стол за несколько секунд.
5. «ВХОД ДЛЯ РЕДАКТОРА»: рабочий стол без карточки заявки.
6. Затем повторная приёмка UAT 4–7.

## Откат и выключение закрытия

Откат только вперёд, откатывающей миграции нет.

- Экстренно выключить закрытие (изменение данных, делает владелец): `update public.portia_access_settings set closure_enabled = false, updated_at = now(), updated_by = coalesce(updated_by, gen_random_uuid()) where id = 'main';`. Поле `updated_by` ставится намеренно: пока оно пустое, повторный ручной запуск файла 8 снова включил бы закрытие (находка RLS23-05, принята).
- Включить обратно: тот же оператор с `true` вместо `false`.
- Выбор владельца сохраняет только `portia_access_set_closure` (Phase 25, переключатель на сайте, только владелец). Файл 8 вручную повторно не запускайте: при ручном выключении через Studio или SQL Editor без `updated_by` он переключит закрытие обратно.
- Шаг 3 «ожидается false» из 21-MIGRATION-APPLY.md заменён проверкой 5 выше: после файла 8 значение true.

## Закреплённый sha256

SHA-256 файла после нормализации переводов строк в LF равен значению, закреплённому в `lib/portia-canonical-parity.test.ts`:

`20261113000000_portia_access_promotion.sql: 59877c13f4fadf56d9274fc5ccbf5978c285d882c0a65811da32a0ec08343e81`

`20261114000000_portia_access_closure_default_on.sql: 44c07e2f76baccf06017852fdf50843bae6fc005d889715cc898b4fbdc4c47b4`

Миграция 20261114000000 заморожена планом 23-11 после ревью; любое изменение — только новой forward-only миграцией. Тест `lib/phase23-evidence.test.ts` сверяет эти строки с закреплением и с самим файлом.

## Статус

| Миграция | Staging | Production |
|---|---|---|
| `20261104000000_portia_rename_virus_classes.sql` | доказательства Phase 20 по фикстуре (матрица v1.3), не повторялись | ОЖИДАЕТ ВЛАДЕЛЬЦА |
| `20261104000100_portia_editor_notes.sql` | доказательства Phase 20 по фикстуре (матрица v1.3), не повторялись | ОЖИДАЕТ ВЛАДЕЛЬЦА (вместе с `20261106000000`) |
| `20261106000000_portia_drop_editor_notes.sql` | BLOCKED (ENV): не применялась агентом | ОЖИДАЕТ ВЛАДЕЛЬЦА (вместе с `20261104000100`) |
| `20261109000000_portia_access_foundation.sql` | BLOCKED (ENV): не применялась агентом | ОЖИДАЕТ ВЛАДЕЛЬЦА |
| `20261110000000_portia_users_tab.sql` | BLOCKED (ENV): не применялась агентом | ОЖИДАЕТ ВЛАДЕЛЬЦА |
| `20261112000000_portia_access_decision_mark.sql` | BLOCKED (ENV): не применялась агентом | ОЖИДАЕТ ВЛАДЕЛЬЦА |
| `20261113000000_portia_access_promotion.sql` | BLOCKED (ENV): не применялась агентом | ОЖИДАЕТ ВЛАДЕЛЬЦА |
| `20261114000000_portia_access_closure_default_on.sql` | BLOCKED (ENV): не применялась агентом | ОЖИДАЕТ ВЛАДЕЛЬЦА |

Живой Postgres и RLS, роли с аутентификацией, конкурентность, staging, браузер и физические устройства остаются BLOCKED; production — ОЖИДАЕТ ВЛАДЕЛЬЦА.

## Ревью

Обязательное ревью `supabase-rls-reviewer` (CLAUDE.md) выполнено статическим чтением, раунд 2 запущен оркестратором на commit `12eecb108f3c24f5cc0b558a882ddbef09ec2522` (план 23-11). Вердикт: критических, высоких и средних находок нет; две низкие: RLS23-05 (ручной повторный запуск файла 8, описано выше) принята, RLS23-06 (ссылка на источник в фикстуре прав) исправлена. Раунд 1 по Promotion — commit `0046f80ca35c01bb87e1475a0d316c2870484eb8` (23-07). Список проверок, которые ревьюер не смог выполнить без живой базы (BLOCKED), — в `23-RLS-REVIEW.md`, раздел «Round 2».

## Что доказано офлайн

Это проверки текста и контрактов, а не выполнение на Postgres. Ни одна не заменяет проверки владельца выше.

| Файл | Что проверяет |
|---|---|
| `lib/access-gate.test.ts` | шлюз: отсутствующая функция закрытия закрывает сайт, редактор первым, бюджет запросов опроса |
| `lib/access-closure.test.ts` | операторы миграции 8, права функции закрытия, флаг только владельцем |
| `lib/portia-migration-fingerprint.test.ts` | эталонный отпечаток совпадает с повтором миграций, включая `default true` |
| `lib/phase16-expected-authz.test.ts` | матрица прав ролей после повтора всех миграций |
| `lib/portia-canonical-parity.test.ts` | закреплённые хеши миграций, в том числе замороженных |
| `lib/portia-sql.test.ts` | нет небезопасного `search_path`, перед каждым grant стоит revoke |
| `lib/security-matrix.test.ts` | матрица охватывает все маршруты и миграции и свежа относительно проверенного commit |
| `lib/phase23-evidence.test.ts` | согласованность ревью и матрицы; эта запись: порядок, хеши, notify, проверки и числа функций |
