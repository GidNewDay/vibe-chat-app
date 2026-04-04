/**
 * Достаёт текст из сообщения чата (legacy `content` или AI SDK UIMessage `parts`).
 * Нужен и на сервере (RAG), и на клиенте (отображение, TTS).
 */
export function textFromUiMessage(msg) {
  if (!msg) return '';
  if (typeof msg.content === 'string' && msg.content.length > 0) {
    return msg.content;
  }
  if (Array.isArray(msg.content)) {
    const t = msg.content
      .filter((p) => p?.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
    if (t) return t;
  }
  if (Array.isArray(msg.parts)) {
    return msg.parts
      .filter((p) => p?.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
  }
  return '';
}
