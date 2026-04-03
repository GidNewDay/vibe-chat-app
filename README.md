# 🚀 Vibe Chat AI Agent - Level 1 Documentation

Документация по реализации интеллектуального ИИ-приложения с интеграцией внешних сервисов (Google Drive, OpenAI TTS).

## 🛠 Стек технологий
- **Framework:** Next.js (App Router)
- **AI SDK:** Vercel AI SDK (`ai`, `@ai-sdk/openai`)
- **API Provider:** ProxyAPI (OpenAI-compatible)
- **Storage:** Google Sheets (через Google Apps Script API)
- **Voice:** OpenAI Text-to-Speech API

---

## 1. Конфигурация окружения (.env.local)
Файл должен находиться в корне проекта.

```bash
OPENAI_API_KEY=sk-your-key-here
OPENAI_BASE_URL=https://proxyapi.ru
GOOGLE_SCRIPT_URL=https://google.com
```

## 2. Ядро ИИ-Агента (app/api/chat/route.js)
Реализация потоковой передачи текста (Streaming) и инструментов (Tool Calling) для записи в облако.

```bash
import { createOpenAI } from '@ai-sdk/openai';
import { streamText, tool } from 'ai';
import { z } from 'zod';

export async function POST(req) {
  const { messages } = await req.json();
  
  const openai = createOpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: process.env.OPENAI_BASE_URL,
  });

  const result = await streamText({
    model: openai('gpt-4o-mini'),
    messages,
    system: 'Ты — ассистент. Если нужно сохранить данные, используй инструмент save_to_google_drive.',
    tools: {
      save_to_google_drive: tool({
        description: 'Сохраняет текст в Google Таблицу',
        parameters: z.object({
          text: z.string().describe('Текст для записи'),
        }),
        execute: async ({ text }) => {
          await fetch(process.env.GOOGLE_SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({ text }),
          });
          return { success: true, message: `Записано: ${text}` };
        },
      }),
    },
    maxSteps: 5, // Позволяет ИИ вызвать инструмент и сразу ответить
  });

  return result.toDataStreamResponse();
}
```

## 3. Синтез голоса (app/api/tts/route.js)
Преобразование текстового ответа ИИ в аудиопоток.

```bash
export async function POST(req) {
  try {
    const { text } = await req.json();
    const response = await fetch(`${process.env.OPENAI_BASE_URL}/audio/speech`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: "tts-1",
        voice: "alloy",
        input: text,
      }),
    });

    if (!response.ok) throw new Error("TTS Request Failed");

    const arrayBuffer = await response.arrayBuffer();
    return new Response(arrayBuffer, { 
      headers: { 'Content-Type': 'audio/mpeg' } 
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
}
```
## 4. Интерфейс Чат-Агента (app/page.js)
Клиентская часть с автоматическим триггером озвучки по завершении генерации текста.
```bash
'use client';
import { useChat } from 'ai/react';
import { useState } from 'react';

export default function Chat() {
  const [isSpeaking, setIsSpeaking] = useState(false);

  const { messages, input, handleInputChange, handleSubmit, isLoading } = useChat({
    api: '/api/chat',
    onFinish: async (message) => {
      setIsSpeaking(true);
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: message.content }),
        });

        const blob = await res.blob();
        const audio = new Audio(URL.createObjectURL(blob));
        audio.onended = () => setIsSpeaking(false);
        await audio.play();
      } catch (err) {
        console.error("Voice Error:", err);
        setIsSpeaking(false);
      }
    }
  });

  return (
    <div className="flex flex-col h-screen bg-white text-black p-6 max-w-3xl mx-auto font-sans">
      <header className="border-b pb-4 mb-4 font-bold text-xl uppercase tracking-widest text-blue-600">
        Vibe Agent v1.0
      </header>

      <div className="flex-1 overflow-y-auto space-y-4 mb-24 pr-2">
        {messages.map(m => (
          <div key={m.id} className={`p-4 rounded-2xl max-w-[85%] ${
            m.role === 'user' ? 'bg-blue-600 text-white ml-auto' : 'bg-gray-100 text-gray-800'
          }`}>
            <p className="text-sm opacity-50 mb-1">{m.role === 'user' ? 'You' : 'AI'}</p>
            <p className="leading-relaxed">{m.content}</p>
          </div>
        ))}
        {isLoading && <div className="text-gray-400 animate-pulse text-sm italic">ИИ печатает...</div>}
        {isSpeaking && <div className="text-blue-500 font-medium animate-bounce text-sm">🔊 Озвучивание ответа...</div>}
      </div>

      <form onSubmit={handleSubmit} className="fixed bottom-6 left-0 right-0 px-6 max-w-3xl mx-auto flex gap-2">
        <input
          className="flex-1 border-2 border-gray-200 p-4 rounded-2xl shadow-xl focus:border-blue-500 outline-none transition-all text-black bg-white"
          value={input}
          onChange={handleInputChange}
          placeholder="Спроси что-нибудь или попроси сохранить данные..."
        />
        <button type="submit" className="bg-blue-600 text-white px-8 py-4 rounded-2xl font-bold shadow-xl hover:bg-blue-700 active:scale-95 transition-all">
          SEND
        </button>
      </form>
    </div>
  );
}
```
## 🚀 Как запустить
### Склонируйте проект.
### Выполните npm install.
### Убедитесь, что .env.local заполнен актуальными ключами.
### Запустите сервер: 
```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Откройте [http://localhost:3000](http://localhost:3000) на вашем браузере, чтобы увидеть результат.