# 🚀 Vibe AI Agent: Final Documentation (Level 1–3)

Интеллектуальный ИИ-агент, построенный на стеке Next.js, способный к автономным действиям, мульти-модельному анализу, RAG по большим PDF и поддержке пользователей через различные каналы связи.

## 🛠 Технологический стек
- **Core:** Next.js 15 (App Router)
- **AI Engine:** Vercel AI SDK (`ai`, `@ai-sdk/openai`)
- **Models:** GPT-4o, GPT-4o-mini, Claude 3.5 Haiku (via ProxyAPI)
- **RAG:** LlamaIndex.TS (`llamaindex`, `@llamaindex/openai`, `@llamaindex/readers`) — векторный индекс, эмбеддинги OpenAI, чтение PDF (`PDFReader` / `unpdf`)
- **Voice:** OpenAI TTS (Dynamic Voices: Alloy, Nova, Onyx)
- **Channels:** Google Sheets, VK API, SMTP (Email/Nodemailer)

---

## 🌟 Реализованные возможности

### Level 1: Базовая интеграция (3/3 балла)
1. **Интеллектуальный чат:** Потоковая передача ответов (Streaming) в реальном времени.
2. **Google Drive Integration:** Автоматическая запись данных в таблицы через кастомный инструмент и Google Apps Script.
3. **Voice TTS:** Озвучка ответов ИИ сразу после генерации текста.

### Level 2: Продвинутые возможности (5/5 баллов)
1. **Множественные модели:** Переключатель между GPT и Claude для разных задач.
2. **Специализация:** Динамическое изменение системного промпта (Coder, Analyst, General) прямо из интерфейса.
3. **Оркестрация:** ИИ выступает как диспетчер, маршрутизируя запросы в техподдержку или бухгалтерию через инструменты.
4. **Мульти-канальность:** Отправка уведомлений в Telegram (через бот-прокси) и Email (через Nodemailer/Mail.ru).
5. **Продвинутый TTS:** Автоматическая смена тембра голоса в зависимости от выбранного агента (Мужской/Женский/Нейтральный).

### Level 3: RAG по PDF (LlamaIndex)
1. **Индексация:** скрипт `npm run rag:build` читает PDF (в т.ч. объёмные, сотни страниц), режет на чанки, считает эмбеддинги и сохраняет векторное хранилище на диск (`data/rag_index/`, в git не коммитится).
2. **Контекст в чате:** перед ответом по последнему сообщению пользователя выполняется similarity search; найденные фрагменты с номерами страниц добавляются в system prompt, чтобы все выбранные модели отвечали с опорой на документ.
3. **UI:** чекбокс «RAG (PDF)» отключает подмешивание контекста без перезапуска сервера.

**Как пользоваться:** положите PDF в `data/knowledge.pdf` (или задайте `RAG_PDF_PATH`), заполните `OPENAI_API_KEY` и при необходимости `OPENAI_BASE_URL`, выполните `npm run rag:build`, затем `npm run dev`. Без индекса чат работает как раньше, без RAG.

---

## 📂 Конфигурация окружения (.env.local)

```bash
# ИИ Ключи
OPENAI_API_KEY=sk-your-proxy-key
OPENAI_BASE_URL=https://proxyapi.ru

# Интеграции
GOOGLE_SCRIPT_URL=https://google.com
EMAIL_USER=your-email@mail.ru
EMAIL_PASS=your-app-password
TELEGRAM_BOT_TOKEN=your-bot-token
TELEGRAM_CHAT_ID=your-chat-id

# Level 3 — RAG (опционально, те же OPENAI_* что для чата)
# RAG_PDF_PATH=data/knowledge.pdf
# RAG_PERSIST_DIR=data/rag_index
# RAG_TOP_K=6
# RAG_EMBEDDING_MODEL=text-embedding-3-small
# RAG_CHUNK_SIZE=1024
# RAG_CHUNK_OVERLAP=128
