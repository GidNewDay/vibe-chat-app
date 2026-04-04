'use client';
import { useChat } from '@ai-sdk/react';
import { useState, useRef, useEffect } from 'react';

import { textFromUiMessage } from '../lib/ui-message-text.js';

export default function Chat() {
  const [selectedModel, setSelectedModel] = useState('gpt-4o-mini');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('Ты — универсальный ассистент.');
  const [useRag, setUseRag] = useState(true);
  const [input, setInput] = useState('');

  const audioRef = useRef(null);
  const [textToSpeak, setTextToSpeak] = useState("");

  // Хелпер для выбора тембра голоса в зависимости от модели (Level 2 Specialty)
  const getVoiceName = (model) => {
    if (model.includes('claude')) return 'nova'; // Мягкий женский
    if (model === 'gpt-4o') return 'onyx';       // Глубокий мужской
    return 'alloy';                              // Нейтральный
  };

  const { messages, sendMessage, status } = useChat({
    api: '/api/chat',
    body: {
      model: selectedModel,
      customPrompt: systemPrompt,
      useRag,
    },
    onFinish: ({ message }) => {
      setTextToSpeak(textFromUiMessage(message));
    },
  });

  const isLoading = status === 'submitted' || status === 'streaming';

  const handleSubmit = (e) => {
    e.preventDefault();
    const t = input.trim();
    if (!t || isLoading) return;
    void sendMessage({ text: t });
    setInput('');
  };

  const agentRoles = {
    general: 'Ты — универсальный ассистент.',
    coder: 'Ты — Senior Fullstack Developer. Отвечай только кодом и техническими пояснениями.',
    analyst: 'Ты — бизнес-аналитик. Твоя задача — анализировать данные из Google таблиц и строить выводы.',
  };

  useEffect(() => {
    if (!textToSpeak) return;

    let isCancelled = false;

    const playVoice = async () => {
      setIsSpeaking(true);
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: textToSpeak,
            voice: getVoiceName(selectedModel) // ПЕРЕДАЕМ ДИНАМИЧЕСКИЙ ГОЛОС
          }),
        });

        if (isCancelled) return;

        const blob = await res.blob();
        const url = URL.createObjectURL(blob);

        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.src = "";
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

        await audio.play();
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.error(">>> Voice Error:", err);
        }
        setIsSpeaking(false);
      }
    };

    playVoice();

    return () => {
      isCancelled = true;
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, [textToSpeak, selectedModel]);

  return (
    <div className="flex flex-col h-screen bg-white text-black p-6 max-w-3xl mx-auto font-sans relative overflow-hidden">
      <style jsx global>{` #devtools-indicator { display: none !important; } `}</style>

      {/* HEADER */}
      <header className="border-b pb-4 mb-4 flex justify-between items-center bg-white z-10">
        <h1 className="font-bold text-xl uppercase tracking-widest text-blue-600 flex items-center gap-2">
          Vibe Agent <span className="text-[10px] bg-violet-100 px-2 py-0.5 rounded text-violet-700">Level 3 · RAG</span>
        </h1>
        <div className="flex items-center gap-2 bg-gray-100 p-2 rounded-xl">
          <select
            className="bg-transparent text-sm font-bold outline-none cursor-pointer"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
          >
            <option value="gpt-4o-mini">GPT-4o Mini (Alloy)</option>
            <option value="gpt-4o">GPT-4o Pro (Onyx)</option>
            <option value="claude-3-haiku-20240307">Claude Haiku (Nova)</option>
          </select>
        </div>
      </header>

      {/* CHAT MESSAGES */}
      <div className="flex-1 overflow-y-auto space-y-4 mb-4 pr-2">
        {messages.map(m => (
          <div key={m.id} className={`p-4 rounded-2xl max-w-[85%] shadow-sm ${m.role === 'user' ? 'bg-blue-600 text-white ml-auto' : 'bg-gray-100 text-gray-800'}`}>
            <p className="text-[10px] uppercase font-bold opacity-50 mb-1">{m.role === 'user' ? 'You' : 'Agent'}</p>
            <p className="leading-relaxed whitespace-pre-wrap">{textFromUiMessage(m)}</p>
          </div>
        ))}
        {isLoading && <div className="text-gray-400 animate-pulse text-sm italic">Агент думает...</div>}
        {isSpeaking && <div className="flex items-center gap-2 text-blue-500 font-medium animate-pulse text-sm">
          <span className="text-base">🔊</span> Озвучивание голосом {getVoiceName(selectedModel)}...
        </div>}
      </div>

      {/* SETTINGS BLOCK (System Prompt) */}
      <div className="mb-4 p-4 bg-gray-50 rounded-2xl border border-gray-100">
        <label className="text-[10px] uppercase font-bold text-gray-400 block mb-2 tracking-widest">Настройка Роли (System Prompt):</label>
        <textarea
          className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm text-black outline-none focus:border-blue-500 transition-all"
          rows="2"
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          placeholder="Задай характер агента..."
        />
        <div className="flex gap-2 mt-2 flex-wrap items-center">
          <button onClick={() => setSystemPrompt(agentRoles.general)} className="text-[10px] font-bold bg-white border px-3 py-1 rounded-lg hover:bg-gray-100">General</button>
          <button onClick={() => setSystemPrompt(agentRoles.coder)} className="text-[10px] font-bold bg-blue-50 text-blue-600 px-3 py-1 rounded-lg hover:bg-blue-100">Coder</button>
          <button onClick={() => setSystemPrompt(agentRoles.analyst)} className="text-[10px] font-bold bg-green-50 text-green-600 px-3 py-1 rounded-lg hover:bg-green-100">Analyst</button>
          <label className="ml-auto flex items-center gap-2 text-[10px] font-bold text-violet-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useRag}
              onChange={(e) => setUseRag(e.target.checked)}
              className="rounded border-violet-300 text-violet-600 focus:ring-violet-500"
            />
            RAG (PDF)
          </label>
        </div>
      </div>

      {/* INPUT FORM */}
      <form onSubmit={handleSubmit} className="flex gap-2 pb-2">
        <input
          className="flex-1 border-2 border-gray-100 p-4 rounded-2xl shadow-xl outline-none text-black bg-white focus:border-blue-500 transition-all"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Напиши сообщение..."
        />
        <button
          type="submit"
          disabled={isLoading}
          className="bg-blue-600 text-white px-8 py-4 rounded-2xl font-bold shadow-xl hover:bg-blue-700 active:scale-95 transition-all disabled:bg-gray-300"
        >
          {isLoading ? '...' : 'SEND'}
        </button>
      </form>
    </div>
  );
}
