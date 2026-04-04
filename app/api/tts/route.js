export async function POST(req) {
  try {
    const { text, voice } = await req.json();

    const apiKey = process.env.OPENAI_API_KEY;
    const baseURL = process.env.OPENAI_BASE_URL?.replace(/\/+$/, '');

    // НОРМАЛИЗАЦИЯ URL (как в твоем рабочем чате)
    // Если путь заканчивается на /v1, меняем его на /openai/v1 для аудио
    const resolvedBaseURL = (baseURL && baseURL.includes('api.proxyapi.ru') && baseURL.endsWith('/v1') && !baseURL.endsWith('/openai/v1'))
      ? baseURL.replace(/\/v1$/, '/openai/v1')
      : baseURL;

    const ttsUrl = `${resolvedBaseURL}/audio/speech`;

    console.log(">>> [DEBUG] TTS Final URL:", ttsUrl);

    const response = await fetch(ttsUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: "tts-1-hd",
        voice: voice || "alloy",
        input: text,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(">>> [PROXYAPI REJECTION]:", errorText);
      throw new Error(`Status ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return new Response(arrayBuffer, {
      headers: { 'Content-Type': 'audio/mpeg' },
    });

  } catch (error) {
    console.error(">>> [TTS FATAL ERROR]:", error.message);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
}
