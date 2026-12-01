import fs from 'fs';
import path from 'path';
import { ALIAS_FILE } from './paths.js';

// <FLUXFLOW_DIR>/.aliasrc — one alias per line: name = value (# comments ok)
// Path constant lives in paths.js alongside CONFIG_FILE & friends

const parseAliasLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return null;
    const m = trimmed.match(/^[$]([A-Za-z_][A-Za-z0-9_-]*)[ ]*=[ ]*(.*)$/);
    if (!m) return null;
    return { name: m[1], value: m[2] };
};

let aliasCache = null;

export const loadAliases = () => {
    if (aliasCache) return aliasCache;
    const map = new Map();
    try {
        if (fs.existsSync(ALIAS_FILE)) {
            for (const line of fs.readFileSync(ALIAS_FILE, 'utf8').split(/\r?\n/)) {
                const p = parseAliasLine(line);
                if (p && p.name) map.set(p.name, p.value);
            }
        }
    } catch (e) { /* silent */ }
    aliasCache = map;
    return map;
};

export const invalidateAliasCache = () => { aliasCache = null; };

// Append new alias or update in-place, one per line
export const saveAlias = (name, value) => {
    if (aliasCache) aliasCache.set(name, value);
    try {
        let lines = [];
        let found = false;
        if (fs.existsSync(ALIAS_FILE)) {
            lines = fs.readFileSync(ALIAS_FILE, 'utf8').split(/\r?\n/).filter(l => l.trim() !== '');
            lines = lines.map(l => {
                const p = parseAliasLine(l);
                if (p && p.name === name) { found = true; return `$${name} = ${value}`; }
                return l;
            });
        }
        if (!found) lines.push(`$${name} = ${value}`);
        fs.writeFileSync(ALIAS_FILE, lines.join('\n').replace(/\n+$/, '') + '\n');
        return true;
    } catch (e) { return false; }
};

// Save syntax: alias $name="text" / alias $name = 'text' / alias $name = text
export const parseAliasCommand = (text) => {
    const m = text.trim().match(/^alias[ ]+[$]([A-Za-z_][A-Za-z0-9_-]*)[ ]*=[ ]*("([^"]*)"|'([^']*)'|.+)$/);
    if (!m) return null;
    const value = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[2].trim();
    return { name: m[1], value };
};

// Remove alias by name; returns true if it existed & was removed
export const removeAlias = (name) => {
    const map = loadAliases();
    if (!map.has(name)) return false;
    map.delete(name);
    try {
        const lines = fs.existsSync(ALIAS_FILE) ? fs.readFileSync(ALIAS_FILE, 'utf8').split(/\r?\n/) : [];
        const kept = lines.filter(l => {
            const p = parseAliasLine(l);
            return !(p && p.name === name);
        });
        fs.writeFileSync(ALIAS_FILE, kept.join('\n').replace(/\n+$/, '') + '\n');
        return true;
    } catch (e) {
        loadAliases(); // resync cache from disk on failure
        return false;
    }
};

export const listAliases = () => Array.from(loadAliases().entries());

// Expand $word only when word exists in the alias map; else leave untouched
export const expandAliases = (text) => {
    const map = loadAliases();
    if (!map.size || !text.includes('$')) return text;
    let result = '';
    let i = 0;
    while (i < text.length) {
        // \$ escape — emit literal $word untouched, backslash consumed
        if (text[i] === '\\' && text[i + 1] === '$') {
            result += '$';
            i += 2;
            continue;
        }
        if (text[i] === '$') {
            const m = text.slice(i + 1).match(/^([A-Za-z_][A-Za-z0-9_-]*)/);
            if (m && map.has(m[1])) {
                result += map.get(m[1]);
                i += 1 + m[1].length;
                continue;
            }
        }
        result += text[i];
        i++;
    }
    return result;
};
