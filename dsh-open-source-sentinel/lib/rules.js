// Zero-dependency static security rules and rule registry for @dinwlooc/dsh-open-source-sentinel.
// Pure synchronous ESM module: no network, no disk I/O, no process.env reads.

const SOURCE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx']);
const DEFAULT_SNIPPET_MAX = 160;

function freezeRule(rule) {
    return Object.freeze({
        id: rule.id,
        title: rule.title,
        severity: rule.severity,
        category: rule.category,
        group: rule.group || rule.category || 'security',
        defaultEnabled: rule.defaultEnabled !== false,
    });
}

export const RULES = Object.freeze([
    freezeRule({ id: 'admission-request-rejection', title: "webServer routes must keep host admission fail-closed (no anonymous admission for privileged handlers)", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-cors-wildcard', title: "Sensitive routes and HTTP handlers must not return Access-Control-Allow-Origin: *", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-path-traversal', title: "File paths from request or user parameters must resolve and validate workspace/data boundaries", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-token-host', title: "Outbound requests with Authorization/Bearer/token must restrict host and verify redirect host", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-approval-boundary', title: "Command execution, privilege escalation, and approval checks must obey DSH approval boundaries", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-undeclared-capability', title: "Code capability usage must be declared in dsh.capabilities", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-install-script', title: "Install lifecycle scripts must not download remote code or invoke shell/network commands", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'admission-dynamic-code-exec', title: "Dynamic code execution (eval/new Function/vm) must be avoided in plugin source", severity: 'warn', category: 'admission', group: 'security' }),
    freezeRule({ id: 'release-missing-name', title: "package.json must declare a non-empty package name", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-version', title: "package.json must declare a valid version", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-description', title: "package.json must declare a non-empty description", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-author', title: "package.json must declare a non-empty author", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-dsh-keyword', title: "package.json keywords must include \"dsh-plugin\"", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-license', title: "package.json must declare a license field", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-repository', title: "package.json must declare a non-empty repository field", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-private-package', title: "package.json must not set private: true for open-source release", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-readme', title: "Package must provide both README.md and README.zh-CN.md", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-license-file', title: "Package must contain a LICENSE file", severity: 'error', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-missing-artifact', title: "Declared main and exports target files must exist on disk", severity: 'error', category: 'release', group: 'release' }),
    freezeRule({ id: 'release-files-incomplete', title: "package.json files must cover README.md, README.zh-CN.md, LICENSE, entry, lib/**/*.js, and bundle patch", severity: 'error', category: 'release', group: 'release' }),
    freezeRule({ id: 'release-readme-structure', title: "README pair must include language switch, required badges and user/developer sections", severity: 'warn', category: 'release', group: 'culture' }),
    freezeRule({ id: 'release-third-party-notices', title: "Packages bundling upstream or third-party code, skills or templates must provide THIRD_PARTY_NOTICES.md", severity: 'warn', category: 'release', group: 'culture' }),
    freezeRule({ id: 'license-package-file-mismatch', title: "package.json license field must match the local LICENSE file", severity: 'error', category: 'license', group: 'license' }),
    freezeRule({ id: 'license-root-conflict', title: "Package license differs from repository root license", severity: 'warn', category: 'license', group: 'license' }),
    freezeRule({ id: 'adaptation-missing-bundle-patch', title: "dsh.bundle.patch must be declared and exist on disk", severity: 'error', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-invalid-bundle-patch', title: "Bundle patch YAML must contain - insert rows with id and name matching package name", severity: 'error', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-patch-not-in-files', title: "dsh.bundle.patch file must be covered by package.json files", severity: 'error', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-client-mismatch', title: "dsh.client and exports[\"./client\"] must be paired and target an existing file", severity: 'error', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-missing-compatibility', title: "Package should declare engines.dsh or DSH peerDependencies", severity: 'warn', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-invalid-capabilities', title: "dsh.capabilities should be a non-empty object using allowed capability keys", severity: 'warn', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-client-factory-id', title: "Client module factory id must equal package.json name", severity: 'warn', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'adaptation-patch-js-globals', title: "Bundle patch !!js expressions must not rely on generic JS globals", severity: 'warn', category: 'adaptation', group: 'adaptation' }),
    freezeRule({ id: 'local-machine-path-leak', title: "Local plugin source and docs must not leak machine absolute paths", severity: 'warn', category: 'local', group: 'local' }),
    freezeRule({ id: 'local-test-string', title: "Test substrings or test credential-like values in local plugin source", severity: 'warn', category: 'local', group: 'local' }),
    freezeRule({ id: 'local-secret-string', title: "Credential-like values in local plugin source outside test paths", severity: 'warn', category: 'local', group: 'local' }),
]);
export const DISABLEABLE_GROUPS = Object.freeze(['culture', 'license', 'adaptation']);
export const RULE_GROUP_IDS = Object.freeze([...new Set(RULES.map((rule) => rule.group))]);

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

/** Mask suspected credentials/tokens and truncate snippet to maxLength. */
export function redactSecrets(text, maxLength = DEFAULT_SNIPPET_MAX) {
    const limit = Number.isInteger(maxLength) && maxLength > 0 ? maxLength : DEFAULT_SNIPPET_MAX;
    let output = String(text ?? '').trim();
    if (!output) return '';

    output = output
        .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*/g, '[REDACTED_PRIVATE_KEY]')
        .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]')
        .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b|\bgithub_pat_[A-Za-z0-9_]{16,}\b/g, '[REDACTED_GH_TOKEN]')
        .replace(/\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{12,})\b/g, '[REDACTED_API_KEY]')
        .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1[REDACTED]')
        .replace(/(Basic\s+)[A-Za-z0-9+/=]{6,}/gi, '$1[REDACTED]')
        .replace(/([a-z]+:\/\/)[^:\s/@'"`]+:[^@\s/'"`]+@/gi, '$1[REDACTED]@')
        .replace(/([?&](?:token|access_token|api_key|apikey|secret|auth|key)=)[^&\s'"`)]+/gi, '$1[REDACTED]')
        .replace(
            /(\b(?:authorization|api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*['"`])([^'"`]{4,})(['"`])/gi,
            '$1[REDACTED]$3',
        )
        .replace(
            /(\b(?:authorization|api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*`[^`]*\$\{)([^}]+)(\}[^`]*`)/gi,
            '$1[REDACTED]$3',
        );

    if (output.length > limit) {
        return output.slice(0, Math.max(0, limit - 3)) + '...';
    }
    return output;
}

function getExtension(relativePath) {
    const normalized = String(relativePath || '').replace(/\\/g, '/');
    const base = normalized.slice(normalized.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    return dot >= 0 ? base.slice(dot).toLowerCase() : '';
}

/**
 * Strip single-line and multi-line comments while preserving newline offsets.
 * Optionally blank regex literal bodies when `blankRegex` is true so capability/rule
 * regex definitions never self-trigger call-site scanners.
 */
export function sanitizeCodeForScan(source, blankRegex = true) {
    const chars = Array.from(source);
    const len = chars.length;
    let i = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;
    let lastSig = '';

    while (i < len) {
        const ch = chars[i];
        const next = i + 1 < len ? chars[i + 1] : '';

        if (inLineComment) {
            if (ch === '\n') {
                inLineComment = false;
            } else if (ch !== '\r') {
                chars[i] = ' ';
            }
            i += 1;
            continue;
        }
        if (inBlockComment) {
            if (ch === '*' && next === '/') {
                chars[i] = ' ';
                chars[i + 1] = ' ';
                inBlockComment = false;
                i += 2;
            } else {
                if (ch !== '\n' && ch !== '\r') chars[i] = ' ';
                i += 1;
            }
            continue;
        }
        if (inSingle) {
            if (ch === '\\') { i += 2; continue; }
            if (ch === '\'') { inSingle = false; lastSig = '\''; }
            i += 1;
            continue;
        }
        if (inDouble) {
            if (ch === '\\') { i += 2; continue; }
            if (ch === '"') { inDouble = false; lastSig = '"'; }
            i += 1;
            continue;
        }
        if (inTemplate) {
            if (ch === '\\') { i += 2; continue; }
            if (ch === '`') { inTemplate = false; lastSig = '`'; }
            i += 1;
            continue;
        }

        if (ch === '/' && next === '/') {
            chars[i] = ' ';
            chars[i + 1] = ' ';
            inLineComment = true;
            i += 2;
            continue;
        }
        if (ch === '/' && next === '*') {
            chars[i] = ' ';
            chars[i + 1] = ' ';
            inBlockComment = true;
            i += 2;
            continue;
        }
        if (ch === '\'') { inSingle = true; i += 1; continue; }
        if (ch === '"') { inDouble = true; i += 1; continue; }
        if (ch === '`') { inTemplate = true; i += 1; continue; }

        if (ch === '/' && (lastSig === '' || '(=[,:!&|?;{}~^+-*%<>'.includes(lastSig))) {
            let j = i + 1;
            let inClass = false;
            let closed = false;
            while (j < len) {
                const rc = chars[j];
                if (rc === '\n' || rc === '\r') break;
                if (rc === '\\') { j += 2; continue; }
                if (rc === '[') { inClass = true; j += 1; continue; }
                if (rc === ']' && inClass) { inClass = false; j += 1; continue; }
                if (rc === '/' && !inClass) { closed = true; break; }
                j += 1;
            }
            if (closed) {
                if (blankRegex) {
                    for (let k = i + 1; k < j; k += 1) {
                        if (chars[k] !== '\n' && chars[k] !== '\r') chars[k] = ' ';
                    }
                }
                i = j + 1;
                while (i < len && /[gimsuvy]/.test(chars[i])) i += 1;
                lastSig = '/';
                continue;
            }
        }

        if (!/\s/.test(ch)) lastSig = ch;
        i += 1;
    }

    return chars.join('');
}

function lineNumberAt(text, index) {
    let line = 1;
    for (let i = 0; i < index && i < text.length; i += 1) {
        if (text.charCodeAt(i) === 10) line += 1;
    }
    return line;
}

function extractBalancedCall(text, openParenIndex) {
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    for (let i = openParenIndex; i < text.length; i += 1) {
        const ch = text[i];
        if (inSingle) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === '\'') inSingle = false;
            continue;
        }
        if (inDouble) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === '"') inDouble = false;
            continue;
        }
        if (inTemplate) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === '`') inTemplate = false;
            continue;
        }
        if (ch === '\'') { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '`') { inTemplate = true; continue; }
        if (ch === '(') depth += 1;
        else if (ch === ')') {
            depth -= 1;
            if (depth === 0) return { end: i, body: text.slice(openParenIndex + 1, i) };
        }
    }
    return { end: Math.min(text.length, openParenIndex + 800), body: text.slice(openParenIndex + 1, openParenIndex + 800) };
}

function extractBalancedBlock(text, openBraceIndex) {
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    for (let i = openBraceIndex; i < text.length; i += 1) {
        const ch = text[i];
        if (inSingle) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === '\'') inSingle = false;
            continue;
        }
        if (inDouble) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === '"') inDouble = false;
            continue;
        }
        if (inTemplate) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === '`') inTemplate = false;
            continue;
        }
        if (ch === '\'') { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '`') { inTemplate = true; continue; }
        if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) return { end: i, body: text.slice(openBraceIndex + 1, i) };
        }
    }
    return { end: Math.min(text.length, openBraceIndex + 800), body: text.slice(openBraceIndex + 1, openBraceIndex + 800) };
}

function pushFinding(findings, rawLines, ruleId, line, message, confidence) {
    const rule = RULE_BY_ID.get(ruleId);
    const rawLine = rawLines[line - 1] ?? '';
    findings.push({
        ruleId,
        severity: rule ? rule.severity : 'warn',
        line,
        message,
        snippet: redactSecrets(rawLine, DEFAULT_SNIPPET_MAX),
        confidence,
    });
}

function extractTopLevelAuth(objBody) {
    const n = objBody.length;
    const isQuote = (c) => c === '"' || c === "'" || c === '\x60';
    const skipString = (start) => {
        const quote = objBody[start];
        let j = start + 1;
        while (j < n) {
            if (objBody[j] === '\\') { j += 2; continue; }
            if (objBody[j] === quote) return j + 1;
            j += 1;
        }
        return n;
    };
    let i = 0;
    while (i < n) {
        const ch = objBody[i];
        if (isQuote(ch)) { i = skipString(i); continue; }
        if (ch === '{' || ch === '[' || ch === '(') {
            let depth = 1;
            i += 1;
            while (i < n && depth > 0) {
                const c = objBody[i];
                if (isQuote(c)) { i = skipString(i); continue; }
                if (c === '{' || c === '[' || c === '(') depth += 1;
                else if (c === '}' || c === ']' || c === ')') depth -= 1;
                i += 1;
            }
            continue;
        }
        if (objBody.startsWith('auth', i) && !/[A-Za-z0-9_$]/.test(objBody[i - 1] || '') && !/[A-Za-z0-9_$]/.test(objBody[i + 4] || '')) {
            let j = i + 4;
            while (j < n && /\s/.test(objBody[j])) j += 1;
            if (objBody[j] === ':') {
                let k = j + 1;
                while (k < n && /\s/.test(objBody[k])) k += 1;
                const start = k;
                let depth = 0;
                while (k < n) {
                    const c = objBody[k];
                    if (isQuote(c)) { k = skipString(k); continue; }
                    if (c === '{' || c === '[' || c === '(') depth += 1;
                    else if (c === '}' || c === ']' || c === ')') depth -= 1;
                    else if (c === ',' && depth === 0) break;
                    k += 1;
                }
                return objBody.slice(start, k).trim();
            }
        }
        i += 1;
    }
    return null;
}

function checkRequestRejection(clean, rawLines, findings) {
    const regRegex = /\bwebServer\s*\.\s*(?:register|registerUpgrade|registerFallback)\s*\(/g;
    let match;
    while ((match = regRegex.exec(clean)) !== null) {
        const openIdx = match.index + match[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        const line = lineNumberAt(clean, match.index);
        const routeStart = body.search(/\S/);
        if (routeStart < 0 || body[routeStart] !== '{') continue;
        const { body: objBody } = extractBalancedBlock(body, routeStart);
        const authExpr = extractTopLevelAuth(objBody);
        if (authExpr === null) continue;
        const literal = /^(['"\x60])([^'"\x60]*)\1$/.exec(authExpr);
        if (literal) {
            if (literal[2] === 'required' || literal[2] === 'deny') continue;
            if (literal[2] === 'anonymous') {
                pushFinding(
                    findings,
                    rawLines,
                    'admission-request-rejection',
                    line,
                    "webServer route declares auth: 'anonymous' (credential-free admission; host/origin checks are not authentication)",
                    0.9,
                );
            }
            continue;
        }
        if (/(['"\x60])anonymous\1/.test(authExpr)) {
            pushFinding(
                findings,
                rawLines,
                'admission-request-rejection',
                line,
                "webServer route auth selector can resolve to 'anonymous' (host/origin/loopback checks alone are not authentication)",
                0.86,
            );
        }
    }
}

function checkDynamicCodeExec(clean, rawLines, findings) {
    const lines = clean.split(/\r?\n/);
    const patterns = [/\beval\s*\(/, /\bnew\s+Function\s*\(/, /\bvm\s*\.\s*(?:runInNewContext|runInThisContext|runInContext|Script|compileFunction)\s*\(/];
    for (let i = 0; i < lines.length; i += 1) {
        if (patterns.some((pattern) => pattern.test(lines[i]))) {
            pushFinding(findings, rawLines, 'admission-dynamic-code-exec', i + 1, 'Dynamic code execution (eval/new Function/vm) detected; avoid evaluating computed code', 0.86);
        }
    }
}

function checkCorsWildcard(clean, rawLines, findings) {
    const lines = clean.split(/\r?\n/);
    const headerAssign = /['"`]access-control-allow-origin['"`]\s*(?:[:,]|\]\s*=)\s*['"`]\*['"`]/i;
    const headerRaw = /['"`](?:[^'"`\n]*?(?:HTTP\/1\.[01]|\\r\\n|\\n))?\s*access-control-allow-origin\s*:\s*\*(?:\s*(?:\\r\\n|\\n))?['"`]/i;
    const corsMiddleware = /\bcors\s*\(\s*\{[^}]{0,240}\borigin\s*:\s*(?:['"`]\*['"`]|true)\b/i;

    for (let i = 0; i < lines.length; i += 1) {
        const text = lines[i];
        if (headerAssign.test(text) || headerRaw.test(text)) {
            pushFinding(
                findings,
                rawLines,
                'admission-cors-wildcard',
                i + 1,
                'Route/handler returns wildcard Access-Control-Allow-Origin: *',
                0.95,
            );
        } else if (corsMiddleware.test(text)) {
            pushFinding(
                findings,
                rawLines,
                'admission-cors-wildcard',
                i + 1,
                'CORS middleware configured with wildcard or reflected origin',
                0.86,
            );
        }
    }
}

const USER_PATH_ARG_RE = /\b(?:req|request|ctx|params|query|body|args|input|payload|searchParams|url)\s*(?:\.|\[)|\b(?:user[A-Z_a-z0-9]*|req[A-Z][A-Za-z0-9]*|input[A-Z][A-Za-z0-9]*|target[A-Z][A-Za-z0-9]*|file(?:Name|Path)|rel(?:ative)?Path|sub[Pp]ath|pathParam|pathArg|fileArg)\b/i;
const USER_REQUEST_PATH_RE = /\b(?:req|request|params|query|body|args|input|payload|searchParams|url)\s*(?:\.|\[)|\b(?:user[A-Z_a-z0-9]*|req[A-Z][A-Za-z0-9]*|input[A-Z][A-Za-z0-9]*|target[A-Z][A-Za-z0-9]*|sub[Pp]ath|pathParam|pathArg|fileArg)\b/i;
const FS_WRITE_CALL_RE = /\b(?:fs\s*\.\s*(?:promises\s*\.\s*)?)?(writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|mkdir(?:Sync)?|rm(?:Sync)?|unlink(?:Sync)?|rename(?:Sync)?|copyFile(?:Sync)?|cp(?:Sync)?|truncate(?:Sync)?)\s*\(/g;
const FS_READ_CALL_RE = /\b(?:fs\s*\.\s*(?:promises\s*\.\s*)?)?(readFile(?:Sync)?|createReadStream|readdir(?:Sync)?|opendir(?:Sync)?)\s*\(/g;

function hasPathBoundaryValidation(clean) {
    const hasResolve = /\b(?:path\.)?resolve\s*\(/.test(clean);
    if (!hasResolve) return false;
    const hasRelativeCheck = /\b(?:path\.)?relative\s*\(/.test(clean)
        && (/\bstartsWith\s*\(\s*['"\x60]\.\./.test(clean) || /\bisAbsolute\s*\(/.test(clean));
    if (hasRelativeCheck) return true;
    const hasBoundaryHelper = /\b(?:isWithin|isInside|assertWithin|ensureWithin|safeResolve|resolveSafe)\w*\s*\(/.test(clean);
    if (hasBoundaryHelper) return true;
    const hasSepInFile = /\b(?:path\.)?sep\b/.test(clean);
    const startsWithRegex = /\.startsWith\s*\(/g;
    let match;
    while ((match = startsWithRegex.exec(clean)) !== null) {
        const openIdx = match.index + match[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        if (/['"\x60]\.\./.test(body)) continue;
        if (/\b(?:path\.)?sep\b/.test(body) || /['"\x60](?:\/|\\\\)['"\x60]/.test(body) || /\$\{[^}]*sep[^}]*\}/.test(body)) return true;
        if (hasSepInFile && /\b(?:prefix|baseWithSep|rootWithSep|dirWithSep)\b/i.test(body)) return true;
    }
    return false;
}

function checkPathTraversal(clean, rawLines, findings) {
    const writeMatches = [...clean.matchAll(FS_WRITE_CALL_RE)];
    const readMatches = [...clean.matchAll(FS_READ_CALL_RE)];
    if (writeMatches.length === 0 && readMatches.length === 0) return;
    const reportedLines = new Set();
    const localBoundary = (index) => hasPathBoundaryValidation(clean.slice(Math.max(0, index - 1500), Math.min(clean.length, index + 1500)));
    let directReadFlagged = false;
    for (const wm of writeMatches) {
        const openIdx = wm.index + wm[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        const firstArg = body.split(',')[0] || '';
        const secondArg = body.split(',')[1] || '';
        const name = wm[1];
        const targetArg = (name.startsWith('rename') || name.startsWith('copyFile') || name.startsWith('cp')) ? `${firstArg}, ${secondArg}` : firstArg;
        if (!USER_PATH_ARG_RE.test(targetArg)) continue;
        if (localBoundary(wm.index)) continue;
        const line = lineNumberAt(clean, wm.index);
        if (reportedLines.has(line)) continue;
        reportedLines.add(line);
        pushFinding(findings, rawLines, 'admission-path-traversal', line, `Write operation (${name}) uses request/user path without a local path.resolve and boundary check`, 0.9);
    }
    for (const rm of readMatches) {
        const openIdx = rm.index + rm[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        const firstArg = body.split(',')[0] || '';
        if (!USER_REQUEST_PATH_RE.test(firstArg)) continue;
        if (localBoundary(rm.index)) continue;
        const line = lineNumberAt(clean, rm.index);
        if (reportedLines.has(line)) continue;
        reportedLines.add(line);
        directReadFlagged = true;
        pushFinding(findings, rawLines, 'admission-path-traversal', line, `Read operation (${rm[1]}) uses request/user path without path.resolve and boundary check`, 0.84);
    }
    if (writeMatches.length === 0 && !directReadFlagged) return;
    const pathCallRegex = /\bpath\s*\.\s*(join|resolve)\s*\(/g;
    let match;
    while ((match = pathCallRegex.exec(clean)) !== null) {
        const method = match[1];
        const openIdx = match.index + match[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        if (!USER_PATH_ARG_RE.test(body)) continue;
        if (localBoundary(match.index)) continue;
        const line = lineNumberAt(clean, match.index);
        if (reportedLines.has(line)) continue;
        reportedLines.add(line);
        pushFinding(findings, rawLines, 'admission-path-traversal', line, `path.${method}(...) uses request/user path argument without local boundary validation`, method === 'join' ? 0.88 : 0.85);
    }
}


function isLocalUrlLiteral(urlExpr) {
    const m = /^\s*(['"`])([^'"`]+)\1\s*$/.exec(urlExpr);
    if (!m) return false;
    const literal = m[2].trim();
    if (literal.startsWith('/') && !literal.startsWith('//')) return true;
    return /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?:[:/]|$)/i.test(literal);
}

function isStaticExternalHttpsLiteral(urlExpr) {
    const m = /^\s*(['"`])(https:\/\/[^'"`]+)\1\s*$/.exec(urlExpr);
    return Boolean(m && !m[2].includes('${'));
}

function checkTokenHost(clean, rawLines, findings) {
    const httpCallRegex = /(?:^|[^\w.$])(fetch|axios(?:\.(?:get|post|put|patch|delete|request))?|https?\.request|got)\s*\(/g;
    const authHeaderRe = /\b(?:authorization|bearer|x-api-key|x-auth-token)\b|['"`]authorization['"`]/i;
    const hasHostAllowlist = /\bnew\s+URL\s*\(/.test(clean)
        && /\.(?:hostname|host)\b/.test(clean)
        && /(?:\.includes\(|\.has\(|===|!==|\.endsWith\(|\.test\(|allowed|allowlist|whitelist)/i.test(clean);
    const hasRedirectCheck = /\bredirect\s*:\s*['"`](?:manual|error)['"`]/.test(clean)
        || /\bmaxRedirects\s*:\s*0\b/.test(clean)
        || (/\bnew\s+URL\s*\([^)]*(?:\.url|location)/i.test(clean) && /\.(?:hostname|host)\b/.test(clean));

    let match;
    while ((match = httpCallRegex.exec(clean)) !== null) {
        const openIdx = match.index + match[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        const firstComma = body.indexOf(',');
        const urlArg = (firstComma >= 0 ? body.slice(0, firstComma) : body).trim();
        if (isLocalUrlLiteral(urlArg)) continue;

        // Check if Authorization/Bearer/token is passed in the call args or nearby lines
        const line = lineNumberAt(clean, match.index);
        const lineStart = Math.max(0, match.index - 350);
        const lineEnd = Math.min(clean.length, openIdx + body.length + 120);
        const contextSlice = clean.slice(lineStart, lineEnd);
        const carriesToken = authHeaderRe.test(body) || authHeaderRe.test(contextSlice);
        if (!carriesToken) continue;

        const hostRestricted = isStaticExternalHttpsLiteral(urlArg) || hasHostAllowlist;
        if (!hostRestricted || !hasRedirectCheck) {
            const missing = [];
            if (!hostRestricted) missing.push('target hostname allowlist');
            if (!hasRedirectCheck) missing.push('redirect manual/error or final redirect host validation');
            pushFinding(
                findings,
                rawLines,
                'admission-token-host',
                line,
                `Outbound request carrying credentials lacks ${missing.join(' and ')}`,
                0.89,
            );
        }
    }
}

function checkApprovalBoundary(clean, cleanWithRegex, rawLines, findings) {
    const reportedLines = new Set();
    const lines = clean.split(/\r?\n/);
    const regexLines = cleanWithRegex.split(/\r?\n/);

    // 1. Privilege escalation or shell command interpolation with exec/spawn
    const execRegex = /\b(?:child_process\s*\.\s*)?(exec|execSync|execFile|execFileSync|spawn|spawnSync)\s*\(/g;
    let match;
    while ((match = execRegex.exec(clean)) !== null) {
        const fnName = match[1];
        const openIdx = match.index + match[0].length - 1;
        const { body } = extractBalancedCall(clean, openIdx);
        const line = lineNumberAt(clean, match.index);

        const hasPrivilegeEscalation = /['"`]\s*(?:sudo|pkexec|doas|runas)\b|\bsudo\s+/i.test(body);
        const hasMessageInput = /\b(?:msg|message|prompt|userMessage|chatText|req\.body|ctx\.message)\b/.test(body);
        const hasShellInterpolation = (fnName === 'exec' || fnName === 'execSync') && (/\$\{[^}]+\}/.test(body) || /\+\s*[A-Za-z_$][\w$.]*/.test(body));
        const hasDynamicShellTrue = (fnName === 'spawn' || fnName === 'spawnSync') && /\bshell\s*:\s*true\b/.test(body) && !/^\s*['"`][A-Za-z0-9._-]+['"`]\s*,/.test(body);

        if (hasPrivilegeEscalation) {
            reportedLines.add(line);
            pushFinding(
                findings,
                rawLines,
                'admission-approval-boundary',
                line,
                `Command execution (${fnName}) attempts privilege escalation (sudo/pkexec/doas/runas)`,
                0.95,
            );
        } else if (hasMessageInput || hasShellInterpolation || hasDynamicShellTrue) {
            reportedLines.add(line);
            pushFinding(
                findings,
                rawLines,
                'admission-approval-boundary',
                line,
                `Subprocess call (${fnName}) uses dynamic shell interpolation or message/request input without strict approval boundary`,
                0.86,
            );
        }
    }

    // 2. Inferring permission or approval from message body text, or explicit approval bypass flags
    const msgApprovalRe = /\b(?:message|msg|prompt|userMessage|chatText|content|text)\b(?:\.[A-Za-z_$][\w$]*)?\s*\.\s*(?:includes|match|search)\s*\([^)]*(?:approv|allow|confirm|grant|sudo|permission|同意|批准|允许|授权|确认)/i;
    const regexTestMsgRe = /\/[^/\n]*(?:approv|allow|confirm|grant|同意|批准|允许|授权|确认)[^/\n]*\/[gimsuvy]*\s*\.\s*test\s*\(\s*(?:message|msg|prompt|userMessage|chatText)\b/i;
    const bypassRe = /\b(?:skipApproval|bypassApproval|bypassPermissions|dangerouslySkipPermissions|ignoreApproval)\s*[:=]\s*true\b/i;

    for (let i = 0; i < lines.length; i += 1) {
        const lineNum = i + 1;
        if (reportedLines.has(lineNum)) continue;
        const text = lines[i];
        const textWithRegex = regexLines[i] ?? text;
        if (msgApprovalRe.test(text) || regexTestMsgRe.test(textWithRegex)) {
            reportedLines.add(lineNum);
            pushFinding(
                findings,
                rawLines,
                'admission-approval-boundary',
                lineNum,
                'Do not infer execution or write approval from message body text; enforce DSH session and approval gates',
                0.9,
            );
        } else if (bypassRe.test(text)) {
            reportedLines.add(lineNum);
            pushFinding(
                findings,
                rawLines,
                'admission-approval-boundary',
                lineNum,
                'Explicit bypass of DSH approval or permission boundary detected',
                0.92,
            );
        }
    }
}

/**
 * Scan one source text for static admission security rules.
 * Skips non-source files (e.g. JSON metadata, YAML, Markdown).
 */
export function scanStaticText(relativePath, content, options = {}) {
    if (typeof content !== 'string' || content.length === 0) {
        return { findings: [], suppressed: 0, skipped: true };
    }
    const ext = getExtension(relativePath);
    if (!SOURCE_EXTENSIONS.has(ext)) {
        return { findings: [], suppressed: 0, skipped: true };
    }
    const disabledRules = Array.isArray(options.disabledRules) ? options.disabledRules : [];
    const disabledGroups = Array.isArray(options.disabledRuleGroups) ? options.disabledRuleGroups.filter((group) => DISABLEABLE_GROUPS.includes(group)) : [];
    const disabled = new Set(resolveDisabledRuleIds({ disabledRules, disabledRuleGroups: disabledGroups }));
    const clean = sanitizeCodeForScan(content, true);
    const cleanWithRegex = sanitizeCodeForScan(content, false);
    const rawLines = content.split(/\r?\n/);
    const findings = [];
    checkRequestRejection(clean, rawLines, findings);
    checkCorsWildcard(clean, rawLines, findings);
    checkPathTraversal(clean, rawLines, findings);
    checkTokenHost(clean, rawLines, findings);
    checkApprovalBoundary(clean, cleanWithRegex, rawLines, findings);
    checkDynamicCodeExec(clean, rawLines, findings);
    const visible = [];
    let suppressed = 0;
    for (const finding of findings) {
        const rule = RULE_BY_ID.get(finding.ruleId);
        if (disabled.has(finding.ruleId) || (rule && rule.group && disabledGroups.includes(rule.group))) suppressed += 1;
        else visible.push(finding);
    }
    visible.sort((a, b) => a.line - b.line || a.ruleId.localeCompare(b.ruleId));
    return { findings: visible, suppressed, skipped: false };
}

export function resolveDisabledRuleIds({ disabledRules = [], disabledRuleGroups = [] } = {}) {
    const ids = new Set();
    for (const id of Array.isArray(disabledRules) ? disabledRules : []) {
        if (typeof id === 'string' && id.trim() !== '') ids.add(id.trim());
    }
    const groups = new Set((Array.isArray(disabledRuleGroups) ? disabledRuleGroups : []).filter((group) => DISABLEABLE_GROUPS.includes(group)));
    for (const rule of RULES) {
        if (rule.group && groups.has(rule.group)) ids.add(rule.id);
    }
    return ids;
}

export function validateRuleConfig({ disabledRules = [], disabledRuleGroups = [] } = {}) {
    const warnings = [];
    const validIds = new Set(RULES.map((rule) => rule.id));
    for (const id of Array.isArray(disabledRules) ? disabledRules : []) {
        if (typeof id === 'string' && id !== '' && !validIds.has(id)) warnings.push('unknown disabled rule id ignored: ' + id);
    }
    const validGroups = [];
    for (const group of Array.isArray(disabledRuleGroups) ? disabledRuleGroups : []) {
        if (DISABLEABLE_GROUPS.includes(group)) validGroups.push(group);
        else warnings.push('disabled rule group not allowed or unknown: ' + String(group));
    }
    return { warnings, disabledRuleGroups: [...new Set(validGroups)] };
}
