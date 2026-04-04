'use client';
import { useChat } from 'ai/react';
import { useState, useRef, useEffect } from 'react';

export default function Chat() {
  const [selectedModel, setSelectedModel] = useState('gpt-4o-mini');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('Ты — универсальный ассистент.');

  const audioRef = useRef(null);

  // Добавляем состояние для последнего сообщения, которое нужно озвучить
  const [textToSpeak, setTextToSpeak] = useState("");

  const { messages, input, handleInputChange, handleSubmit, isLoading } = useChat({
    api: '/api/chat',
    body: {
      model: selectedModel,
      customPrompt: systemPrompt
    },
    onFinish: (message) => {
      // Вместо того чтобы сразу играть, просто сохраняем текст в стейт
      setTextToSpeak(message.content);
    }
  });

  const agentRoles = {
    general: 'Ты — универсальный ассистент.',
    coder: 'Ты — Senior Fullstack Developer. Отвечай только кодом и техническими пояснениями.',
    analyst: 'Ты — бизнес-аналитик. Твоя задача — анализировать данные из Google таблиц и строить выводы.',
  };

  // ЭФФЕКТ ДЛЯ ОЗВУЧКИ: Срабатывает, когда текст готов и рендеры завершены
  useEffect(() => {
    if (!textToSpeak) return;

    // Флаг, чтобы отменить выполнение, если компонент перерендерился
    let isCancelled = false;

    const playVoice = async () => {
      setIsSpeaking(true);
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: textToSpeak }),
        });

        if (isCancelled) return; // Если эффект уже не актуален, выходим

        const blob = await res.blob();
        const url = URL.createObjectURL(blob);

        // Очищаем старое аудио перед созданием нового
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.src = "";
          audioRef.current.load(); // Принудительный сброс
        }

        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onended = () => {
          if (!isCancelled) {
            setIsSpeaking(false);
            URL.revokeObjectURL(url);
            setTextToSpeak("");
          }
        };

        // Пытаемся воспроизвести, только если не было отмены
        await audio.play();
      } catch (err) {
        // Игнорируем AbortError в консоли, если это системное прерывание
        if (err.name !== 'AbortError') {
          console.error(">>> Voice Error:", err);
        }
        setIsSpeaking(false);
      }
    };

    //playVoice(); // uncomment to enable voice output

    // Функция очистки (Cleanup)
    return () => {
      isCancelled = true;
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, [textToSpeak]);


  return (
    <div className="flex flex-col h-screen bg-white text-black p-6 max-w-3xl mx-auto font-sans relative">
      <style jsx global>{` #devtools-indicator { display: none !important; } `}</style>
      <div className="mt-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
        <label className="text-[10px] uppercase font-bold text-gray-400 block mb-2">Настройка Агента (System Prompt):</label>
        <textarea
          className="w-full bg-white border rounded-lg p-2 text-sm text-black outline-none focus:border-blue-500"
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          placeholder="Напиши, как вести себя агенту..."
        />
        <div className="flex gap-2 mt-2">
          <button onClick={() => setSystemPrompt(agentRoles.coder)} className="text-[10px] bg-blue-100 px-2 py-1 rounded text-blue-600">Кодер</button>
          <button onClick={() => setSystemPrompt(agentRoles.analyst)} className="text-[10px] bg-green-100 px-2 py-1 rounded text-green-600">Аналитик</button>
        </div>
      </div>

      <header className="border-b pb-4 mb-4 flex justify-between items-center">
        <h1 className="font-bold text-xl uppercase tracking-widest text-blue-600">Vibe Agent v2.1</h1>
        <div className="flex items-center gap-2 bg-gray-100 p-2 rounded-xl">
          <select className="bg-transparent text-sm font-bold outline-none" value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)}>
            <option value="gpt-4o-mini">GPT-4o Mini</option>
            <option value="gpt-4o">GPT-4o Pro</option>
            <option value="claude-3-haiku-20240307">Claude Haiku</option>
          </select>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto space-y-4 mb-28">
        {messages.map(m => (
          <div key={m.id} className={`p-4 rounded-2xl max-w-[85%] shadow-sm ${m.role === 'user' ? 'bg-blue-600 text-white ml-auto' : 'bg-gray-100 text-gray-800'}`}>
            <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
          </div>
        ))}
        {isLoading && <div className="text-gray-400 animate-pulse text-sm">Агент думает...</div>}
        {isSpeaking && <div className="text-blue-500 font-medium animate-pulse text-sm">🔊 Озвучивание...</div>}
      </div>

      <form onSubmit={handleSubmit} className="fixed bottom-6 left-0 right-0 px-6 max-w-3xl mx-auto flex gap-2">
        <input className="flex-1 border-2 border-gray-100 p-4 rounded-2xl shadow-2xl outline-none text-black bg-white" value={input} onChange={handleInputChange} placeholder="Напиши..." />
        <button type="submit" disabled={isLoading} className="bg-blue-600 text-white px-8 py-4 rounded-2xl font-bold shadow-xl">
          {isLoading ? '...' : 'SEND'}
        </button>
      </form>
    </div>
  );
}
