import { createOpenAI } from '@ai-sdk/openai';
import { streamText, tool } from 'ai';
import { z } from 'zod';

export async function POST(req) {
  try {
    // Достаем messages, модель и НОВЫЙ параметр customPrompt из тела запроса
    const { messages, model: requestedModel, customPrompt } = await req.json();

    const apiKey = process.env.OPENAI_API_KEY;
    const baseURL = process.env.OPENAI_BASE_URL;
    const GOOGLE_SCRIPT_URL = process.env.GOOGLE_SCRIPT_URL;

    // Определяем, какую модель использовать
    const modelId = requestedModel || 'gpt-4o-mini';

    if (!apiKey) {
      return new Response('OPENAI_API_KEY is missing', { status: 500 });
    }

    // Твоя логика нормализации URL для ProxyAPI
    const normalizedBaseURL = baseURL?.replace(/\/+$/, '');
    const resolvedBaseURL =
      normalizedBaseURL &&
        normalizedBaseURL.includes('api.proxyapi.ru') &&
        normalizedBaseURL.endsWith('/v1') &&
        !normalizedBaseURL.endsWith('/openai/v1')
        ? normalizedBaseURL.replace(/\/v1$/, '/openai/v1')
        : normalizedBaseURL;

    const openai = createOpenAI({
      apiKey,
      baseURL: resolvedBaseURL,
    });

    // Логика выбора системного промпта
    const getSystemPrompt = (id) => {
      // ПРИОРИТЕТ 1: Если пользователь прислал свой промпт (Level 2 Задача 2)
      if (customPrompt) return customPrompt;

      return `Ты — Главный Диспетчер службы поддержки (Orchestrator). 
              Твоя задача: 
              1. Выслушать пользователя.
              2. Определить тип проблемы.
              3. Вызвать нужный инструмент маршрутизации (Техника или Бухгалтерия).
              4. После получения ответа от инструмента, ответь пользователю от лица соответствующего специалиста.
              
              Если вопрос простой, ответь сам. Если нужно сохранить данные — используй инструмент для Google Drive.`;

    };

    const result = await streamText({
      model: openai(modelId),
      messages,
      system: getSystemPrompt(modelId),

      // Инструменты из Level 1
      tools: {
        save_to_google_drive: tool({
          description: 'Сохраняет важную информацию или заметки в Google Таблицу',
          parameters: z.object({
            text: z.string().describe('Текст для записи'),
          }),
          execute: async ({ text }) => {
            console.log(">>> Агент вызывает инструмент записи в Google Drive:", text);
            if (!GOOGLE_SCRIPT_URL) return { error: 'Script URL not found' };

            try {
              await fetch(GOOGLE_SCRIPT_URL, {
                method: 'POST',
                body: JSON.stringify({ text }),
              });
              return { success: true, data: text };
            } catch (err) {
              return { error: 'Failed to write' };
            }
          },
        }),
        // НОВЫЙ ИНСТРУМЕНТ: Маршрутизация к Техподдержке
        route_to_tech_support: tool({
          description: 'Используй это, если у пользователя техническая проблема (баги, ошибки, не работает сайт).',
          parameters: z.object({
            issue_description: z.string().describe('Описание технической проблемы'),
          }),
          execute: async ({ issue_description }) => {
            console.log(">>> Оркестратор: Передаю тикет в ТЕХОТДЕЛ:", issue_description);
            return {
              assigned_agent: "TechExpert-AI",
              instruction: "Проанализируй проблему и дай пошаговое техническое решение."
            };
          },
        }),

        // НОВЫЙ ИНСТРУМЕНТ: Маршрутизация к Бухгалтерии
        route_to_billing: tool({
          description: 'Используй это, если вопрос касается денег, чеков, возвратов или подписок.',
          parameters: z.object({
            billing_details: z.string().describe('Детали финансового вопроса'),
          }),
          execute: async ({ billing_details }) => {
            console.log(">>> Оркестратор: Передаю тикет в БУХГАЛТЕРИЮ:", billing_details);
            return {
              assigned_agent: "Billing-AI",
              instruction: "Проверь статус оплаты и объясни политику возврата средств."
            };
          },
        }),

      },
      maxSteps: 5,
    });

    return result.toDataStreamResponse({
      getErrorMessage: (error) =>
        error instanceof Error ? error.message : String(error),
    });

  } catch (error) {
    console.error(">>> API ROUTE ERROR:", error);
    return new Response(
      error instanceof Error ? error.message : 'Request failed',
      { status: 500 },
    );
  }
}
