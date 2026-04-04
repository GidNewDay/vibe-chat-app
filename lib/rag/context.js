import path from 'node:path';
import fs from 'node:fs/promises';

import { MetadataMode } from '@llamaindex/core/schema';
import { OpenAIEmbedding } from '@llamaindex/openai';
import { Settings, VectorStoreIndex, storageContextFromDefaults } from 'llamaindex';

import { normalizeOpenAIBaseURL } from './openai-base-url.js';

export { textFromUiMessage } from '../ui-message-text.js';

const DEFAULT_PERSIST_DIR = 'data/rag_index';

function createEmbedModel() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const baseURL = normalizeOpenAIBaseURL(process.env.OPENAI_BASE_URL);
  return new OpenAIEmbedding({
    apiKey,
    baseURL,
    model: process.env.RAG_EMBEDDING_MODEL || 'text-embedding-3-small',
  });
}

let indexLoadPromise = null;

/**
 * Loads persisted VectorStoreIndex from disk, or null if index is missing / misconfigured.
 */
export async function getVectorIndex() {
  if (indexLoadPromise) return indexLoadPromise;

  indexLoadPromise = (async () => {
    const persistDir = path.join(
      process.cwd(),
      process.env.RAG_PERSIST_DIR || DEFAULT_PERSIST_DIR,
    );
    try {
      await fs.access(path.join(persistDir, 'vector_store.json'));
    } catch {
      return null;
    }

    const embedModel = createEmbedModel();
    if (!embedModel) {
      console.warn('[RAG] OPENAI_API_KEY missing; index present but cannot load retriever.');
      return null;
    }

    Settings.embedModel = embedModel;

    const storageContext = await storageContextFromDefaults({ persistDir });
    return VectorStoreIndex.init({ storageContext });
  })();

  return indexLoadPromise;
}

/**
 * @param {string} query
 * @param {{ topK?: number }} [opts]
 */
export async function retrieveRagContext(query, opts = {}) {
  const q = query?.trim();
  if (!q) return { text: '', hadIndex: false };

  const index = await getVectorIndex();
  if (!index) {
    return { text: '', hadIndex: false };
  }

  const topK = Number(process.env.RAG_TOP_K) || opts.topK || 6;
  const retriever = index.asRetriever({ similarityTopK: topK });
  const scored = await retriever.retrieve(q);

  if (!scored.length) {
    return { text: '', hadIndex: true };
  }

  const parts = scored.map((ns, i) => {
    const body = ns.node.getContent(MetadataMode.NONE);
    const meta = ns.node.metadata || {};
    const page = meta.page_number ?? '—';
    const score =
      typeof ns.score === 'number' ? ns.score.toFixed(4) : String(ns.score ?? '—');
    const fileHint =
      typeof meta.file_name === 'string' && meta.file_name.length > 0
        ? ` · файл: ${meta.file_name}`
        : '';
    return `[Источник ${i + 1} · стр. ${page}${fileHint} · score ${score}]\n${body}`;
  });

  return {
    text: parts.join('\n\n---\n\n'),
    hadIndex: true,
  };
}
