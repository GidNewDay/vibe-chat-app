import { createOpenAI } from '@ai-sdk/openai';
import { convertToModelMessages, stepCountIs, streamText, tool, zodSchema } from 'ai';
import { z } from 'zod';
import nodemailer from 'nodemailer';

import { retrieveRagContext, textFromUiMessage } from '../../../lib/rag/context.js';

function smtpFailureHint(smtpMessage) {
  const m = String(smtpMessage);
  if (m.includes('does not have access rights to this service')) {
    return (
      'Яндекс.Почта: зайдите в mail.yandex.ru → ⚙️ Настройки → «Почтовые программы» (или «Сборщики и отправка») и включите доступ по IMAP/SMTP. ' +
      'В id.yandex.ru → «Пароли и авторизация» создайте пароль приложения и укажите его в EMAIL_PASS (не основной пароль). После изменений подождите 5–10 минут.'
    );
  }
  if (/535|Invalid login|authentication failed/i.test(m)) {
    return 'Проверьте EMAIL_USER (полный адрес, например user@yandex.ru) и EMAIL_PASS (пароль приложения Яндекс ID).';
  }
  return null;
}

async function toModelMessagesRobust(rawMessages, tools) {
  const stripped = Array.isArray(rawMessages)
    ? rawMessages.map((message) => {
      const copy = { ...message };
      delete copy.id;
      return copy;
    })
    : [];
  for (let n = stripped.length; n >= 0; n--) {
    try {
      return await convertToModelMessages(stripped.slice(0, n), { tools });
    } catch {
      /* incomplete tool state in history — trim and retry */
    }
  }
  return [];
}

export async function POST(req) {
  try {
    // Достаем messages, модель и НОВЫЙ параметр customPrompt из тела запроса
    const { messages, model: requestedModel, customPrompt, useRag = true } =
      await req.json();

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
    const getSystemPrompt = () => {
      // ПРИОРИТЕТ 1: Если пользователь прислал свой промпт (Level 2 Задача 2)
      if (customPrompt) return customPrompt;

      return `Ты — агент многоканальной службы поддержки. 
      Если пользователь хочет получить официальный ответ, используй электронную почту. 
      Если ему нужно срочное уведомление, используй VKontakte. 
      Ты также можешь сохранять логи на Google Диске".`;
    };

    const toolTruthPrefix = `[КРИТИЧНО — инструменты]
Не пиши пользователю про ошибку или успех отправки до получения результата инструмента.
После вызова любого инструмента отвечай строго по результату: если success === true — подтверди успех, если success === false — передай текст из поля error без домыслов.

`;

    const toolTruthSuffix = `
Результаты инструментов важнее любых предположений модели.`;

    let ragBlock = '';
    if (useRag !== false) {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user');
      const queryText = textFromUiMessage(lastUser);
      const { text: ragText } = await retrieveRagContext(queryText);
      if (ragText) {
        ragBlock = `

[Контекст из базы знаний (PDF, LlamaIndex RAG)]
${ragText}

Опирайся на этот контекст, когда он относится к вопросу; при цитировании укажи страницу из метаданных. Если фрагменты не по теме — отвечай по общим знаниям и не выдумывай содержание документа.`;
      }
    }

    const system = `${toolTruthPrefix}${getSystemPrompt()}${ragBlock}${toolTruthSuffix}`;

    const agentTools = {
      save_to_google_drive: tool({
        description: 'Сохраняет важную информацию или заметки в Google Таблицу',
        inputSchema: zodSchema(
          z.object({
            text: z.string().describe('Текст для записи'),
          }),
        ),
        execute: async ({ text }) => {
          console.log(">>> Агент вызывает инструмент записи в Google Drive:", text);
          if (!GOOGLE_SCRIPT_URL) return { error: 'Script URL not found' };

          try {
            await fetch(GOOGLE_SCRIPT_URL, {
              method: 'POST',
              body: JSON.stringify({ text }),
            });
            return { success: true, data: text };
          } catch {
            return { error: 'Failed to write' };
          }
        },
      }),
      route_to_tech_support: tool({
        description: 'Используй это, если у пользователя техническая проблема (баги, ошибки, не работает сайт).',
        inputSchema: zodSchema(
          z.object({
            issue_description: z.string().describe('Описание технической проблемы'),
          }),
        ),
        execute: async ({ issue_description }) => {
          console.log(">>> Оркестратор: Передаю тикет в ТЕХОТДЕЛ:", issue_description);
          return {
            assigned_agent: "TechExpert-AI",
            instruction: "Проанализируй проблему и дай пошаговое техническое решение."
          };
        },
      }),
      route_to_billing: tool({
        description: 'Используй это, если вопрос касается денег, чеков, возвратов или подписок.',
        inputSchema: zodSchema(
          z.object({
            billing_details: z.string().describe('Детали финансового вопроса'),
          }),
        ),
        execute: async ({ billing_details }) => {
          console.log(">>> Оркестратор: Передаю тикет в БУХГАЛТЕРИЮ:", billing_details);
          return {
            assigned_agent: "Billing-AI",
            instruction: "Проверь статус оплаты и объясни политику возврата средств."
          };
        },
      }),
      send_email: tool({
        description:
          'Отправляет письмо через SMTP. Не утверждай об ошибке до результата. После вызова ориентируйся на текст результата инструмента.',
        inputSchema: zodSchema(
          z.object({
            to: z.string().describe('Recipient email address'),
            subject: z.string().describe('Email subject'),
            body: z.string().describe('Email content'),
          }),
        ),
        toModelOutput: ({ output: r }) => {
          if (r.success) {
            return {
              type: 'text',
              value: `ОТПРАВКА ПИСЬМА: УСПЕХ. ${r.summary} Сообщи пользователю по-русски одним коротким абзацем, что письмо отправлено (укажи получателя). Не упоминай ошибку авторизации.`,
            };
          }
          const hint = 'hint' in r && r.hint ? ` ${r.hint}` : '';
          return {
            type: 'text',
            value: `ОТПРАВКА ПИСЬМА: ОШИБКА. ${r.error ?? 'Неизвестная ошибка'}${hint} Сообщи пользователю по-русски, включая подсказку выше если есть.`,
          };
        },
        execute: async ({ to, subject, body }) => {
          console.log(">>> Multi-channel: Sending Email to:", to);

          const user = (process.env.EMAIL_USER ?? '').trim();
          const pass = process.env.EMAIL_PASS ?? '';
          if (!user || !pass) {
            return {
              success: false,
              channel: 'Email',
              summary: 'Отправка не удалась.',
              error: 'Не заданы EMAIL_USER или EMAIL_PASS в .env.local',
              hint: 'Добавьте полный адрес Яндекса в EMAIL_USER и пароль приложения в EMAIL_PASS.',
            };
          }

          // Яндекс: smtp.yandex.ru; Mail.ru: smtp.mail.ru. Пароль — только «пароль приложения».
          // Опционально: EMAIL_SMTP_HOST, EMAIL_SMTP_PORT (465 или 587), EMAIL_SMTP_SECURE=false для 587+STARTTLS.
          const yandexSmtp = {
            host: 'smtp.yandex.ru',
            port: 465,
            secure: true,
          };
          const mailRuSmtp = {
            host: 'smtp.mail.ru',
            port: 465,
            secure: true,
          };

          const lower = user.toLowerCase();
          const isMailRu =
            lower.includes('@mail.ru') ||
            lower.includes('@inbox.ru') ||
            lower.includes('@bk.ru') ||
            lower.includes('@list.ru');

          const smtp =
            process.env.EMAIL_SMTP_HOST != null && process.env.EMAIL_SMTP_HOST !== ''
              ? {
                host: process.env.EMAIL_SMTP_HOST,
                port: Number(process.env.EMAIL_SMTP_PORT) || 465,
                secure: process.env.EMAIL_SMTP_SECURE !== 'false',
              }
              : isMailRu
                ? mailRuSmtp
                : yandexSmtp;

          const port = Number(process.env.EMAIL_SMTP_PORT) || smtp.port;
          const secure =
            process.env.EMAIL_SMTP_HOST != null && process.env.EMAIL_SMTP_HOST !== ''
              ? smtp.secure
              : port === 465;

          const transporter = nodemailer.createTransport({
            host: smtp.host,
            port,
            secure,
            requireTLS: !secure && port === 587,
            auth: { user, pass },
          });

          const fromAddr = (process.env.EMAIL_FROM ?? user).trim();

          try {
            const info = await transporter.sendMail({
              from: fromAddr,
              to,
              subject,
              text: body,
            });
            return {
              success: true,
              channel: 'Email',
              summary: `Письмо успешно принято SMTP-сервером и отправлено на ${to}. Аутентификация прошла успешно.`,
              to,
              subject,
              messageId: info.messageId ?? null,
            };
          } catch (error) {
            const errMsg = error instanceof Error ? error.message : 'Email send failed';
            return {
              success: false,
              channel: 'Email',
              summary: 'Отправка не удалась.',
              error: errMsg,
              hint: smtpFailureHint(errMsg),
            };
          }
        },
      }),
      send_vk: tool({
        description:
          'Отправляет сообщение пользователю ВКонтакте от имени сообщества через VK API (messages.send). Нужны VK_GROUP_TOKEN и VK_USER_ID в .env.local.',
        inputSchema: zodSchema(
          z.object({
            message: z.string().describe('Текст сообщения для отправки'),
          }),
        ),
        toModelOutput: ({ output: r }) => {
          if (r.success) {
            return {
              type: 'text',
              value: `VK: УСПЕХ. ${r.summary} Сообщи пользователю по-русски кратко, что уведомление отправлено ВКонтакте.`,
            };
          }
          const hint = 'hint' in r && r.hint ? ` ${r.hint}` : '';
          return {
            type: 'text',
            value: `VK: ОШИБКА. ${r.error ?? 'Неизвестная ошибка'}${hint} Объясни пользователю по-русски.`,
          };
        },
        execute: async ({ message }) => {
          console.log(">>> Multi-channel: Sending VK message...");

          const token = process.env.VK_GROUP_TOKEN?.trim();
          const userId = process.env.VK_USER_ID?.trim();

          if (!token || !userId) {
            return {
              success: false,
              error: 'Не заданы VK_GROUP_TOKEN или VK_USER_ID в .env.local',
              hint: 'Создайте сообщество ВКонтакте, включите сообщения, получите токен сообщества и укажите ID получателя.',
            };
          }

          const text = `📩 Новое уведомление от ИИ-Агента:\n\n${message}`.slice(0, 4096);
          const randomId = Math.floor(Math.random() * 1e9);

          const params = new URLSearchParams({
            user_id: userId,
            message: text,
            random_id: String(randomId),
            access_token: token,
            v: '5.199',
          });

          try {
            const response = await fetch(
              `https://api.vk.com/method/messages.send?${params.toString()}`,
              { method: 'POST' },
            );
            const data = await response.json();

            if (data.error) {
              const errText = `VK API error ${data.error.error_code}: ${data.error.error_msg}`;
              console.error('>>> ОШИБКА VK:', errText);
              return {
                success: false,
                error: errText,
                hint:
                  data.error.error_code === 7
                    ? 'Нет прав: добавьте scope messages при получении токена сообщества.'
                    : data.error.error_code === 901 || data.error.error_code === 902
                      ? 'Пользователь запретил сообщения от сообществ: он должен разрешить в настройках ВКонтакте.'
                      : data.error.error_code === 100
                        ? 'Проверьте VK_USER_ID — должен быть числовой id пользователя.'
                        : undefined,
              };
            }

            console.log(">>> VK УСПЕШНО отправлен! message_id:", data.response);
            return {
              success: true,
              channel: 'VK',
              summary: `Сообщение отправлено пользователю ВКонтакте (id: ${userId}).`,
              messageId: data.response ?? null,
            };
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            console.error('>>> ОШИБКА VK:', msg);
            return {
              success: false,
              error: msg,
            };
          }
        },
      }),
    };

    const modelMessages = await toModelMessagesRobust(messages, agentTools);

    const result = streamText({
      model: openai(modelId),
      messages: modelMessages,
      system,
      tools: agentTools,
      stopWhen: stepCountIs(5),
    });

    return result.toUIMessageStreamResponse();

  } catch (error) {
    console.error(">>> API ROUTE ERROR:", error);
    return new Response(
      error instanceof Error ? error.message : 'Request failed',
      { status: 500 },
    );
  }
}
