import crypto from 'node:crypto';
import path from 'path';
import fs from 'fs-extra';
import { AutoConfig, AutoModel, AutoTokenizer, env } from '@huggingface/transformers';
import { FLUXFLOW_DIR, MODEL_DIR } from '../utils/paths.js';

const MODEL_ID = 'onnx-community/embeddinggemma-2-ONNX';
const DEFAULT_DIMS = 768;
const DEFAULT_MODEL_CACHE = MODEL_DIR;
const FP16_RELEASE_BASE = 'https://github.com/KushalRoyChowdhury/fluxflow-cli/releases/download/embedding_gemma_2_fp16_NaN_safe';

// Silence onnxruntime-node C++ logs at module load before any Ort::Env is initialized
try {
    if (env?.backends?.onnx) {
        env.backends.onnx.logLevel = 'fatal';
        env.backends.onnx.setLogLevel?.('fatal');
    }
} catch { /* ignore */ }

let loaderPromise = null;
let cachedFingerprint = null;

function resolveModelCacheDir() {
    return process.env.HF_HOME || DEFAULT_MODEL_CACHE;
}

/**
 * Computes a deterministic fingerprint locking embeddings to the active model + tokenizer.
 * @returns {Promise<string>}
 */
export async function getModelFingerprint() {
    if (cachedFingerprint) return cachedFingerprint;

    const cacheDir = resolveModelCacheDir();
    const modelDir = path.join(cacheDir, ...MODEL_ID.split('/'));
    const hash = crypto.createHash('sha256').update(`${MODEL_ID}:q8:text-only`).update('\n');

    const smallFiles = [
        'tokenizer.json',
        'tokenizer_config.json',
        'config.json',
        path.join('onnx', 'model_fp16.onnx'),
        path.join('onnx', 'model_quantized.onnx'),
        path.join('onnx', 'model_int8.onnx'),
        path.join('onnx', 'model_q8.onnx'),
    ];
    for (const rel of smallFiles) {
        const full = path.join(modelDir, rel);
        try {
            if (await fs.pathExists(full)) {
                const buf = await fs.readFile(full);
                hash.update(rel).update(buf);
            }
        } catch { /* ignore */ }
    }

    // For large external weights if present, include exact byte size + mtime
    for (const wName of ['model_fp16.onnx_data', 'model_quantized.onnx_data', 'model_int8.onnx_data', 'model_q8.onnx_data']) {
        const weightsPath = path.join(modelDir, 'onnx', wName);
        try {
            if (await fs.pathExists(weightsPath)) {
                const stat = await fs.stat(weightsPath);
                hash.update(`${wName}:${stat.size}:${Math.trunc(stat.mtimeMs)}`);
            }
        } catch { /* ignore */ }
    }

    cachedFingerprint = hash.digest('hex').slice(0, 24);
    return cachedFingerprint;
}

function resolvePreferredDevice() {
    const override = process.env.FLUXFLOW_EMBED_DEVICE?.trim().toLowerCase();
    if (override) return override;
    try {
        const supported = env.backends?.onnx?.getSupportedDevices?.() || [];
        if (process.platform === 'win32' && supported.includes('dml')) return 'dml';
        if (supported.includes('webgpu')) return 'webgpu';
    } catch { /* ignore */ }
    return 'cpu';
}

async function downloadWithProgress(url, destPath, label, onProgress) {
    await fs.ensureDir(path.dirname(destPath));
    const tmpPath = `${destPath}.tmp`;
    try {
        const res = await fetch(url, {
            redirect: 'follow',
            headers: { 'User-Agent': 'FluxFlow-Agent' },
        });
        if (!res.ok || !res.body) {
            throw new Error(`HTTP ${res.status} downloading ${label}`);
        }
        const total = Number(res.headers.get('content-length')) || 0;
        let received = 0;
        let lastPct = -1;
        const writer = fs.createWriteStream(tmpPath);

        for await (const chunk of res.body) {
            writer.write(chunk);
            received += chunk.length;
            if (onProgress && total > 0) {
                const pct = Math.min(100, (received / total) * 100);
                if (pct - lastPct >= 0.5 || pct === 100) {
                    lastPct = pct;
                    onProgress({ type: 'model_download', file: label, progress: pct.toFixed(1) });
                }
            }
        }
        await new Promise((resolve, reject) => {
            writer.on('finish', resolve);
            writer.on('error', reject);
            writer.end();
        });
        await fs.move(tmpPath, destPath, { overwrite: true });
    } catch (err) {
        await fs.remove(tmpPath).catch(() => {});
        throw err;
    }
}

async function ensureLocalMixedFp16(cacheDir, onProgress = null) {
    const onnxDir = path.join(cacheDir, ...MODEL_ID.split('/'), 'onnx');
    const fp16Model = path.join(onnxDir, 'model_fp16.onnx');
    const fp16Data = path.join(onnxDir, 'model_fp16.onnx_data');

    if ((await fs.pathExists(fp16Model)) && (await fs.pathExists(fp16Data))) {
        return true;
    }

    try {
        if (!(await fs.pathExists(fp16Model))) {
            await downloadWithProgress(`${FP16_RELEASE_BASE}/model_fp16.onnx`, fp16Model, 'onnx/model_fp16.onnx', onProgress);
        }
        if (!(await fs.pathExists(fp16Data))) {
            await downloadWithProgress(`${FP16_RELEASE_BASE}/model_fp16.onnx_data`, fp16Data, 'onnx/model_fp16.onnx_data', onProgress);
        }
        return true;
    } catch {
        return false;
    }
}

async function loadModelWithFallback(config, extraOptions = {}, cacheDir = resolveModelCacheDir(), onProgress = null) {
    const device = resolvePreferredDevice();
    if (device !== 'cpu') {
        const allowDownload = !extraOptions.local_files_only;
        const hasFp16 = allowDownload
            ? await ensureLocalMixedFp16(cacheDir, onProgress)
            : (await fs.pathExists(path.join(cacheDir, ...MODEL_ID.split('/'), 'onnx', 'model_fp16.onnx'))) &&
              (await fs.pathExists(path.join(cacheDir, ...MODEL_ID.split('/'), 'onnx', 'model_fp16.onnx_data')));

        if (hasFp16) {
            try {
                return await AutoModel.from_pretrained(MODEL_ID, {
                    config,
                    dtype: 'fp16',
                    device,
                    local_files_only: true,
                });
            } catch {
                // Fall back cleanly to int8 (q8) on CPU if GPU init fails
            }
        }
    }

    return AutoModel.from_pretrained(MODEL_ID, {
        config,
        dtype: 'q8',
        device: 'cpu',
        ...extraOptions,
    });
}

/**
 * Lazy-loads the EmbeddingGemma 2 tokenizer and text/code backbone model.
 * Drops vision and audio towers at load time and uses q4 quantization.
 */
async function getEmbedder(onProgress = null) {
    if (!loaderPromise) {
        loaderPromise = (async () => {
            const cacheDir = resolveModelCacheDir();
            await fs.ensureDir(cacheDir);
            env.cacheDir = cacheDir;

            // One-time migration from legacy node_modules/.cache if present
            if (!process.env.HF_HOME) {
                try {
                    const targetModelDir = path.join(cacheDir, ...MODEL_ID.split('/'));
                    if (!(await fs.pathExists(targetModelDir))) {
                        const legacyCache = path.join(process.cwd(), 'node_modules', '@huggingface', 'transformers', '.cache', ...MODEL_ID.split('/'));
                        if (await fs.pathExists(legacyCache)) {
                            await fs.move(legacyCache, targetModelDir, { overwrite: false });
                        }
                    }
                } catch { /* ignore migration errors */ }
            }
            // Prevent onnxruntime-node C++ logs from corrupting Ink's terminal cursor tracking
            try {
                env.backends?.onnx?.setLogLevel?.('fatal');
            } catch { /* ignore */ }

            const progress_callback = onProgress
                ? (info) => {
                      if (info?.status === 'progress' && info?.file) {
                          const pct = typeof info.progress === 'number' ? info.progress.toFixed(1) : '?';
                          onProgress({ type: 'model_download', file: info.file, progress: pct });
                      } else if (info?.status === 'ready') {
                          onProgress({ type: 'model_ready', file: info.file });
                      }
                  }
                : undefined;

            const origWarn = console.warn;
            console.warn = () => {};
            try {
                try {
                    // Fast-path: use cached files with zero network requests if already downloaded
                    const localConfig = await AutoConfig.from_pretrained(MODEL_ID, { local_files_only: true });
                    localConfig.vision_config = null;
                    localConfig.audio_config = null;

                    const [tokenizer, model] = await Promise.all([
                        AutoTokenizer.from_pretrained(MODEL_ID, { local_files_only: true }),
                        loadModelWithFallback(localConfig, { local_files_only: true }, cacheDir),
                    ]);
                    return { tokenizer, model };
                } catch {
                    // Not fully cached yet — download from Hugging Face with progress
                }

                const config = await AutoConfig.from_pretrained(MODEL_ID);
                config.vision_config = null;
                config.audio_config = null;

                const [tokenizer, model] = await Promise.all([
                    AutoTokenizer.from_pretrained(MODEL_ID, { progress_callback }),
                    loadModelWithFallback(config, { progress_callback }, cacheDir, onProgress),
                ]);

                return { tokenizer, model };
            } finally {
                console.warn = origWarn;
            }
        })().catch((err) => {
            loaderPromise = null;
            throw err;
        });
    }
    return loaderPromise;
}

/**
 * Slices a vector to the target MRL dimension and L2-normalizes it.
 * @param {ArrayLike<number>} vec
 * @param {number} dims
 * @returns {number[]}
 */
function sliceAndNormalize(vec, dims) {
    const targetDims = Math.min(dims || DEFAULT_DIMS, vec.length);
    const out = new Array(targetDims);
    let sumSq = 0;

    for (let i = 0; i < targetDims; i++) {
        const val = vec[i];
        if (!Number.isFinite(val)) {
            throw new Error('EmbeddingGemma 2 produced non-finite (NaN/Inf) vector output.');
        }
        out[i] = val;
        sumSq += val * val;
    }

    const norm = Math.sqrt(sumSq);
    if (norm > 0) {
        for (let i = 0; i < targetDims; i++) {
            out[i] /= norm;
        }
    }

    return out;
}

/**
 * Extracts per-item embedding vectors from model outputs, falling back to
 * attention-masked mean pooling if sentence_embedding is not directly exported.
 * @param {Record<string, any>} outputs
 * @param {any} attentionMask
 * @param {number} batchCount
 * @param {number} dims
 * @returns {number[][]}
 */
function extractBatchVectors(outputs, attentionMask, batchCount, dims) {
    const direct = outputs.sentence_embedding || outputs.pooler_output;
    if (direct && direct.data && direct.dims) {
        const hiddenSize = direct.dims[direct.dims.length - 1];
        const results = [];
        for (let b = 0; b < batchCount; b++) {
            const start = b * hiddenSize;
            const slice = direct.data.subarray(start, start + hiddenSize);
            results.push(sliceAndNormalize(slice, dims));
        }
        return results;
    }

    const hidden = outputs.last_hidden_state;
    if (!hidden || !hidden.data || !hidden.dims) {
        throw new Error('EmbeddingGemma 2 output missing sentence_embedding and last_hidden_state.');
    }

    const [, seqLen, hiddenSize] = hidden.dims;
    const maskData = attentionMask?.data;
    const results = [];

    for (let b = 0; b < batchCount; b++) {
        const pooled = new Float64Array(hiddenSize);
        let tokenCount = 0;

        for (let s = 0; s < seqLen; s++) {
            const maskVal = maskData ? Number(maskData[b * seqLen + s]) : 1;
            if (maskVal === 0) continue;

            tokenCount += maskVal;
            const offset = (b * seqLen + s) * hiddenSize;
            for (let h = 0; h < hiddenSize; h++) {
                pooled[h] += hidden.data[offset + h] * maskVal;
            }
        }

        if (tokenCount > 0) {
            for (let h = 0; h < hiddenSize; h++) {
                pooled[h] /= tokenCount;
            }
        }

        results.push(sliceAndNormalize(pooled, dims));
    }

    return results;
}

/**
 * Ensures the EmbeddingGemma 2 model and tokenizer are downloaded and loaded.
 * @param {(info: { type: string, file?: string, progress?: string }) => void} [onProgress]
 */
export async function ensureModelReady(onProgress = null) {
    await getEmbedder(onProgress);
}

/**
 * Embeds a list of code chunks using the official EmbeddingGemma 2 document prefix.
 * @param {Array<{ filePath?: string, text: string } | string>} items
 * @param {{ batchSize?: number, dims?: number }} [options]
 * @returns {Promise<number[][]>}
 */
const MAX_BATCH_CHARS = 16000;

export async function embedDocuments(items, { batchSize = 8, maxBatchChars = MAX_BATCH_CHARS, dims = DEFAULT_DIMS, onProgress = null } = {}) {
    if (!items || items.length === 0) return [];

    const { tokenizer, model } = await getEmbedder(onProgress);
    const formatted = items.map((item) => {
        if (typeof item === 'string') {
            return `title: unknown | text: ${item}`;
        }
        const title = item.breadcrumb
            ? `${item.filePath || 'unknown'} > ${item.breadcrumb}`
            : (item.filePath || 'unknown');
        return `title: ${title} | text: ${item.text}`;
    });

    // Build adaptive batches first so we can pipeline tokenization of N+1 during model(N)
    const batches = [];
    let i = 0;
    while (i < formatted.length) {
        const batch = [];
        let batchChars = 0;
        while (i < formatted.length && batch.length < batchSize) {
            const nextLen = formatted[i].length;
            if (batch.length >= 2 && batchChars + nextLen > maxBatchChars) break;
            batch.push(formatted[i]);
            batchChars += nextLen;
            i++;
        }
        batches.push(batch);
    }

    const vectors = [];
    let nextInputsPromise = batches.length > 0
        ? tokenizer(batches[0], { padding: true, truncation: true })
        : null;

    for (let b = 0; b < batches.length; b++) {
        const inputs = await nextInputsPromise;
        // Pre-tokenize batch N+1 while batch N runs on GPU/CPU
        nextInputsPromise = b + 1 < batches.length
            ? tokenizer(batches[b + 1], { padding: true, truncation: true })
            : null;
        const outputs = await model(inputs);
        const batchVecs = extractBatchVectors(outputs, inputs.attention_mask, batches[b].length, dims);
        vectors.push(...batchVecs);
    }

    return vectors;
}

/**
 * Embeds a natural-language or code search query using the EmbeddingGemma 2 query prefix.
 * @param {string} query
 * @param {{ dims?: number }} [options]
 * @returns {Promise<number[]>}
 */
export async function embedQuery(query, { dims = DEFAULT_DIMS, onProgress = null } = {}) {
    const { tokenizer, model } = await getEmbedder(onProgress);
    const formatted = `task: code retrieval | query: ${query}`;
    const inputs = await tokenizer(formatted, {
        padding: true,
        truncation: true,
    });
    const outputs = await model(inputs);
    const [vector] = extractBatchVectors(outputs, inputs.attention_mask, 1, dims);
    return vector;
}
