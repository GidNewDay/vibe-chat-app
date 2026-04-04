#!/usr/bin/env node
/**
 * Builds a persisted LlamaIndex vector store from a PDF (large handbooks supported).
 *
 * Usage (from project root):
 *   npm run rag:build
 *   (reads .env.local automatically if present; otherwise export OPENAI_* first)
 *
 * Env:
 *   OPENAI_API_KEY, OPENAI_BASE_URL — same as the app (embeddings)
 *   RAG_PDF_PATH — path to PDF (default: data/knowledge.pdf)
 *   RAG_PERSIST_DIR — output dir (default: data/rag_index)
 *   RAG_CHUNK_SIZE, RAG_CHUNK_OVERLAP — optional token-ish chunk settings
 *   RAG_EMBEDDING_MODEL — default text-embedding-3-small
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';

import { PDFReader } from '@llamaindex/readers/pdf';
import { OpenAIEmbedding } from '@llamaindex/openai';
import { Settings, VectorStoreIndex, storageContextFromDefaults } from 'llamaindex';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

async function loadEnvLocal() {
  const envPath = path.join(root, '.env.local');
  try {
    const text = await fs.readFile(envPath, 'utf8');
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq === -1) continue;
      const key = t.slice(0, eq).trim();
      if (process.env[key] !== undefined) continue;
      let val = t.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    /* .env.local optional if vars are already exported */
  }
}

function normalizeOpenAIBaseURL(baseURL) {
  const normalized = baseURL?.replace(/\/+$/, '');
  if (
    normalized &&
    normalized.includes('api.proxyapi.ru') &&
    normalized.endsWith('/v1') &&
    !normalized.endsWith('/openai/v1')
  ) {
    return normalized.replace(/\/v1$/, '/openai/v1');
  }
  return normalized;
}

async function main() {
  await loadEnvLocal();

  const pdfPath = path.join(
    root,
    process.env.RAG_PDF_PATH || 'data/knowledge.pdf',
  );
  const persistDir = path.join(
    root,
    process.env.RAG_PERSIST_DIR || 'data/rag_index',
  );

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('OPENAI_API_KEY is required for embeddings.');
    process.exit(1);
  }

  try {
    await fs.access(pdfPath);
  } catch {
    console.error(`PDF not found: ${pdfPath}`);
    console.error('Set RAG_PDF_PATH or place your document at data/knowledge.pdf');
    process.exit(1);
  }

  await fs.mkdir(persistDir, { recursive: true });

  const baseURL = normalizeOpenAIBaseURL(process.env.OPENAI_BASE_URL);
  Settings.embedModel = new OpenAIEmbedding({
    apiKey,
    baseURL,
    model: process.env.RAG_EMBEDDING_MODEL || 'text-embedding-3-small',
  });

  const chunkSize = Number(process.env.RAG_CHUNK_SIZE) || 1024;
  const chunkOverlap = Number(process.env.RAG_CHUNK_OVERLAP) || 128;
  Settings.chunkSize = chunkSize;
  Settings.chunkOverlap = chunkOverlap;

  console.log('Loading PDF…', pdfPath);
  const reader = new PDFReader();
  const documents = await reader.loadData(pdfPath);
  console.log(`Loaded ${documents.length} page document(s) from PDF.`);

  console.log('Building vector index (embeddings)…');
  const storageContext = await storageContextFromDefaults({ persistDir });
  await VectorStoreIndex.fromDocuments(documents, {
    storageContext,
    logProgress: true,
  });

  console.log('Done. Persisted to', persistDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
