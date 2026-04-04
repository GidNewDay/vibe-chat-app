import { createOpenAI } from '@ai-sdk/openai';
import { convertToCoreMessages, streamText, tool } from 'ai';
import { z } from 'zod';
import nodemailer from 'nodemailer';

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

function toCoreMessagesRobust(rawMessages, tools) {
  const stripped = Array.isArray(rawMessages)
    ? rawMessages.map((message) => {
        const copy = { ...message };
        delete copy.id;
        return copy;
      })
    : [];
  for (let n = stripped.length; n >= 0; n--) {
    try {
      return convertToCoreMessages(stripped.slice(0, n), { tools });
    } catch {
      /* incomplete tool state in history — trim and retry */
    }
  }
  return [];
}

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
    const getSystemPrompt = () => {
      // ПРИОРИТЕТ 1: Если пользователь прислал свой промпт (Level 2 Задача 2)
      if (customPrompt) return customPrompt;

      return `Ты — агент многоканальной службы поддержки. 
      Если пользователь хочет получить официальный ответ, используй электронную почту. 
      Если ему нужно срочное уведомление, используйте Telegram. 
      Ты также можешь сохранять логи на Google Диске".`;
    };

    const toolTruthPrefix = `[КРИТИЧНО — send_email]
Не пиши пользователю про ошибку SMTP или «не удалось отправить», пока не получен результат инструмента send_email.
После вызова send_email отвечай строго по результату: если success === true — кратко подтверди успешную отправку на адрес из результата; если success === false — перескажи пользователю текст из поля error, не выдумывай других причин.
Если вызываешь send_email, не добавляй перед вызовом фразы вроде «не смог отправить» — сначала инструмент, потом итоговый ответ.

`;

    const toolTruthSuffix = `
Результаты инструментов важнее любых предположений модели.`;

    const system = `${toolTruthPrefix}${getSystemPrompt()}${toolTruthSuffix}`;

    const agentTools = {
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
          } catch {
            return { error: 'Failed to write' };
          }
        },
      }),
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
      send_email: tool({
        description:
          'Отправляет письмо через SMTP. Не утверждай об ошибке до результата. После вызова ориентируйся на текст результата инструмента.',
        parameters: z.object({
          to: z.string().describe('Recipient email address'),
          subject: z.string().describe('Email subject'),
          body: z.string().describe('Email content'),
        }),
        experimental_toToolResultContent: (r) => {
          if (r.success) {
            return [
              {
                type: 'text',
                text: `ОТПРАВКА ПИСЬМА: УСПЕХ. ${r.summary} Сообщи пользователю по-русски одним коротким абзацем, что письмо отправлено (укажи получателя). Не упоминай ошибку авторизации.`,
              },
            ];
          }
          const hint = 'hint' in r && r.hint ? ` ${r.hint}` : '';
          return [
            {
              type: 'text',
              text: `ОТПРАВКА ПИСЬМА: ОШИБКА. ${r.error ?? 'Неизвестная ошибка'}${hint} Сообщи пользователю по-русски, включая подсказку выше если есть.`,
            },
          ];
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
      send_telegram: tool({
        description:
          'Отправляет текст в Telegram админу через Bot API (sendMessage). Нужны TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID.',
        parameters: z.object({
          message: z.string().describe('Content to notify via Telegram'),
        }),
        experimental_toToolResultContent: (r) => {
          if (r.success) {
            return [
              {
                type: 'text',
                text: `TELEGRAM: УСПЕХ. ${r.summary ?? 'Сообщение доставлено.'} Сообщи пользователю по-русски кратко.`,
              },
            ];
          }
          const hint = 'hint' in r && r.hint ? ` ${r.hint}` : '';
          return [
            {
              type: 'text',
              text: `TELEGRAM: ОШИБКА. ${r.error ?? 'Неизвестная ошибка'}${hint} Объясни пользователю по-русски.`,
            },
          ];
        },
        execute: async ({ message }) => {
          console.log(">>> Multi-channel: Notifying via Telegram...");

          const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim();
          const CHAT_ID_RAW = process.env.TELEGRAM_CHAT_ID?.trim();

          if (!BOT_TOKEN || !CHAT_ID_RAW) {
            return {
              success: false,
              channel: 'Telegram',
              error: 'Не заданы TELEGRAM_BOT_TOKEN или TELEGRAM_CHAT_ID',
              hint: 'Добавьте в .env.local токен от @BotFather и chat_id (напишите боту /start, затем узнайте id через getUpdates).',
            };
          }

          const chatId = /^-?\d+$/.test(CHAT_ID_RAW) ? Number(CHAT_ID_RAW) : CHAT_ID_RAW;
          const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
          const payload = {
            chat_id: chatId,
            text: `📢 New Ticket: ${message}`.slice(0, 4096),
          };

          const controller = new AbortController();
          const timeoutMs = 15_000;
          const timer = setTimeout(() => controller.abort(), timeoutMs);

          try {
            const response = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
              signal: controller.signal,
            });

            const responseText = await response.text();
            let data;
            try {
              data = JSON.parse(responseText);
            } catch {
              data = null;
            }

            if (!response.ok) {
              return {
                success: false,
                channel: 'Telegram',
                error: `HTTP ${response.status}: ${responseText.slice(0, 500)}`,
              };
            }

            if (data && data.ok === false) {
              const desc = typeof data.description === 'string' ? data.description : responseText.slice(0, 500);
              return {
                success: false,
                channel: 'Telegram',
                error: desc,
                hint:
                  /chat not found|bot was blocked|user is deactivated|have no rights/i.test(desc)
                    ? 'Проверьте TELEGRAM_CHAT_ID и что пользователь написал боту /start; для группы добавьте бота и дайте право писать.'
                    : undefined,
              };
            }

            return {
              success: true,
              channel: 'Telegram',
              summary: 'Сообщение принято Telegram Bot API и отправлено в указанный chat_id.',
              messageId: data?.result?.message_id ?? null,
            };
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            const aborted = error instanceof Error && error.name === 'AbortError';
            return {
              success: false,
              channel: 'Telegram',
              error: aborted ? `Таймаут ${timeoutMs / 1000} с при запросе к api.telegram.org` : msg,
              hint: aborted ? 'Проверьте сеть, VPN или файрвол; сервер должен выходить в интернет.' : undefined,
            };
          } finally {
            clearTimeout(timer);
          }
        },
      }),
    };

    const coreMessages = toCoreMessagesRobust(messages, agentTools);

    const result = await streamText({
      model: openai(modelId),
      messages: coreMessages,
      system,
      tools: agentTools,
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
