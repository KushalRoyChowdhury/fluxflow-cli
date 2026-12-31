import { AutoConfig, AutoModel, AutoTokenizer, env } from '@huggingface/transformers';

const MODEL_ID = 'onnx-community/embeddinggemma-2-ONNX';
const DEFAULT_DIMS = 768;

// Silence onnxruntime-node C++ logs at module load before any Ort::Env is initialized
try {
    if (env?.backends?.onnx) {
        env.backends.onnx.logLevel = 'fatal';
        env.backends.onnx.setLogLevel?.('fatal');
    }
} catch { /* ignore */ }

let loaderPromise = null;

/**
 * Lazy-loads the EmbeddingGemma 2 tokenizer and text/code backbone model.
 * Drops vision and audio towers at load time and uses q4 quantization.
 */
async function getEmbedder(onProgress = null) {
    if (!loaderPromise) {
        loaderPromise = (async () => {
            if (process.env.HF_HOME) {
                env.cacheDir = process.env.HF_HOME;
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
                        AutoModel.from_pretrained(MODEL_ID, {
                            config: localConfig,
                            dtype: 'q4',
                            local_files_only: true,
                        }),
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
                    AutoModel.from_pretrained(MODEL_ID, {
                        config,
                        dtype: 'q4',
                        progress_callback,
                    }),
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
export async function embedDocuments(items, { batchSize = 8, dims = DEFAULT_DIMS, onProgress = null } = {}) {
    if (!items || items.length === 0) return [];

    const { tokenizer, model } = await getEmbedder(onProgress);
    const formatted = items.map((item) => {
        if (typeof item === 'string') {
            return `title: unknown | text: ${item}`;
        }
        return `title: ${item.filePath || 'unknown'} | text: ${item.text}`;
    });

    const vectors = [];
    for (let i = 0; i < formatted.length; i += batchSize) {
        const batch = formatted.slice(i, i + batchSize);
        const inputs = await tokenizer(batch, {
            padding: true,
            truncation: true,
        });
        const outputs = await model(inputs);
        const batchVecs = extractBatchVectors(outputs, inputs.attention_mask, batch.length, dims);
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
