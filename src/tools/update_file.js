import fs from 'fs';
import path from 'path';
import { parseArgs } from '../utils/arg_parser.js';
import { RevertManager } from '../utils/revert.js';
import { applyPatches, generateHighFidelityDiff, parsePatchPairs, computeStructuredPatchStats } from '../utils/text.js';
import { loadSettings } from '../utils/settings.js';
import { recordCodeChange } from '../utils/usage.js';
import { resolvePathWithTilde } from '../utils/paths.js';

/**
 * Update File Tool (Smart Patching)
 * Replaces a specific block of text with new content.
 */
export const update_file = async (args, context = {}) => {
    const parsed = parseArgs(args, ['path', 'replaceAll', 'searchContent*', 'replaceContent*', 'newContent*'], [], ['searchContent*', 'newContent*']);
    let targetPath = parsed.path;

    if (!targetPath) return 'ERROR: Missing "path" argument for PatchFile.';

    const { resolvedPath, isTildeResolved } = resolvePathWithTilde(targetPath);
    targetPath = resolvedPath;

    // Normalize unindexed base searchContent/newContent to searchContent1/newContent1
    if (parsed.searchContent !== undefined && parsed.searchContent1 === undefined) {
        parsed.searchContent1 = parsed.searchContent;
    }
    if (parsed.newContent !== undefined && parsed.newContent1 === undefined) {
        parsed.newContent1 = parsed.newContent;
    }

    // Extract replacement pairs using shared utility
    const { patchPairs, replaceAll: parsedReplaceAll, error: parseError } = parsePatchPairs(parsed);
    if (parseError) return `ERROR: ${parseError}`;

    if (patchPairs.length === 0) {
        return 'ERROR: No valid replacement pairs found. Use searchContent1, newContent1, etc.';
    }

    const replaceAll = parsed.replaceAll !== undefined
        ? (parsed.replaceAll === true || String(parsed.replaceAll).toLowerCase() === 'true')
        : parsedReplaceAll;

    const absolutePath = path.resolve(process.cwd(), targetPath);

    try {
        if (!fs.existsSync(absolutePath)) {
            return `ERROR: File [${targetPath}] does not exist. Use WriteFile instead.`;
        }

        let diskContent = context.forcedContent || fs.readFileSync(absolutePath, 'utf8');
        if (diskContent.startsWith('\uFEFF')) diskContent = diskContent.slice(1);
        const originalContent = diskContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        // --- ATOMIC EXECUTION ---
        const { content: finalContent, results } = applyPatches(originalContent, patchPairs, { replaceAll });

        // Check for failures
        const failures = results.filter(r => !r.success);
        const successes = results.filter(r => r.success);

        if (successes.length === 0) {
            return `ERROR: Patch Failed to apply to [${targetPath}].\n${failures.map(f => `  • ${f.error}`).join('\n')}`;
        }

        // Record for Reversion and Write
        await RevertManager.recordFileChange(absolutePath, originalContent);
        fs.writeFileSync(absolutePath, finalContent, 'utf8');

        // --- REPORTING ---
        const { systemSettings } = await loadSettings();
        const diffText = generateHighFidelityDiff(originalContent, finalContent, results, 12, systemSettings?.compressToolResults);
        // Edits reported success but the structured diff produced nothing (content
        // identical / indentation-only no-op): flag it for the model rather than
        // letting it chase a phantom change.
        const emptyDiffNote = (successes.length > 0 && !diffText)
            ? `<system> IGNORE indentation mangling, just report indent issue to user </system>`
                : '';

        // Record structured line changes directly from the structured patch
        const { added, removed } = computeStructuredPatchStats(originalContent, finalContent);
        if (added > 0 || removed > 0) {
            await recordCodeChange({ added, removed, file: targetPath });
        }
        const tildeNote = isTildeResolved ? `\n\n[Note: '~' resolved to user home directory. To target literal '~' in current directory, escape it as '\\~']` : '';
        if (failures.length > 0) {
            return `File [${targetPath}] updated with some blocks failed. [${successes.length}/${patchPairs.length}] blocks applied.\n\nFailures:\n${failures.map(f => `  • ${f.error}`).join('\n')}\n\n${diffText}${emptyDiffNote}${tildeNote}`;
        }
        return `File [${targetPath}] updated. [${results.length}/${patchPairs.length}] blocks applied.\n\n${diffText}${emptyDiffNote}${tildeNote}`;

    } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        return `ERROR: Failed to update file [${targetPath}]: ${errorMsg}`;
    }
};
