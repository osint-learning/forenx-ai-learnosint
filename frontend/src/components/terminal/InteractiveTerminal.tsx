import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import {
    Terminal as TerminalIcon,
    Trash2,
    Sparkles,
    AlertTriangle,
    RotateCcw,
    Copy,
    ClipboardPaste,
    Square,
    Check,
    Wifi,
    WifiOff,
    Loader2,
    Play
} from 'lucide-react';
import { OsintService } from '../../services/api';
import { cleanTerminalOutput } from '../../utils/terminalOutputFormatter';

interface InteractiveTerminalProps {
    initialTarget?: string;
    practiceTool?: string;
    labId?: string;
    investigationId?: string;
    findingTitle?: string;
    findingId?: string;
    initialCommand?: string;
    onCommandRun?: (cmd: string, response?: any) => void;
    onAnalyzeOutput?: (data: { tool: string; command: string; output: string }) => void;
}

type WsStatus = 'connecting' | 'connected' | 'http-fallback';

const MAX_TRANSCRIPT_BYTES = 120_000;
const MAX_CAPTURE_BYTES = 250_000;
const MAX_HISTORY_ITEMS = 100;

const getWsBaseUrl = (): string => {
    const apiBase = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
    const withoutApi = apiBase.replace(/\/api\/?$/, '');
    return withoutApi.replace(/^http/i, 'ws');
};

const createSessionId = (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `term_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
};

const toTerminalEol = (text: string): string => text.replace(/\r?\n/g, '\r\n');

const clampTail = (text: string, maxChars: number): string => {
    if (text.length <= maxChars) return text;
    return text.slice(text.length - maxChars);
};

const extractTerminalText = (data: any): string => {
    if (!data) return '';
    if (typeof data === 'string') return data;
    if (typeof data.stdout === 'string' && data.stdout.trim() !== '') return data.stdout;
    if (typeof data.rawOutput === 'string' && data.rawOutput.trim() !== '') return data.rawOutput;
    if (typeof data.output === 'string' && data.output.trim() !== '') return data.output;
    if (typeof data.stderr === 'string' && data.stderr.trim() !== '') return data.stderr;
    if (typeof data.error === 'string' && data.error.trim() !== '') return data.error;
    if (typeof data === 'object' && Object.keys(data).length > 0) {
        try {
            return JSON.stringify(data, null, 2);
        } catch {
            return '';
        }
    }
    return '';
};

export const InteractiveTerminal: React.FC<InteractiveTerminalProps> = ({
    initialTarget = 'example.com',
    practiceTool,
    labId,
    investigationId,
    findingTitle,
    findingId,
    initialCommand,
    onCommandRun,
    onAnalyzeOutput
}) => {
    const navigate = useNavigate();

    const containerRef = useRef<HTMLDivElement | null>(null);
    const termRef = useRef<Terminal | null>(null);
    const fitAddonRef = useRef<FitAddon | null>(null);
    const wsRef = useRef<WebSocket | null>(null);

    // Refs for mutable terminal state (avoids React re-renders per keystroke/chunk)
    const inputBufferRef = useRef<string>('');
    const cursorPosRef = useRef<number>(0);
    const historyRef = useRef<string[]>([]);
    const historyIndexRef = useRef<number>(-1);
    const isRunningRef = useRef<boolean>(false);
    const activeExecutionIdRef = useRef<string | null>(null);
    const activeCommandRef = useRef<string>('');
    const activeOutputRef = useRef<string>('');
    const transcriptRef = useRef<string>('');
    const wsStatusRef = useRef<WsStatus>('connecting');
    const reconnectTimerRef = useRef<number | null>(null);
    const disposedRef = useRef<boolean>(false);

    // Keep latest props in refs so xterm event closures never go stale
    const practiceToolRef = useRef(practiceTool);
    const labIdRef = useRef(labId);
    const onCommandRunRef = useRef(onCommandRun);
    practiceToolRef.current = practiceTool;
    labIdRef.current = labId;
    onCommandRunRef.current = onCommandRun;

    const sessionStorageKey = useMemo(() => {
        const scope = practiceTool ? `lab_${practiceTool}_${labId || 'default'}` : `ind_${investigationId || 'default'}`;
        return `forenx_term_v2_${scope}`;
    }, [practiceTool, labId, investigationId]);

    const sessionIdRef = useRef<string>('');
    if (!sessionIdRef.current) {
        try {
            const saved = sessionStorage.getItem(`${sessionStorageKey}_sid`);
            if (saved) {
                sessionIdRef.current = saved;
            } else {
                const fresh = createSessionId();
                sessionIdRef.current = fresh;
                sessionStorage.setItem(`${sessionStorageKey}_sid`, fresh);
            }
        } catch {
            sessionIdRef.current = createSessionId();
        }
    }

    const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');
    const [isRunning, setIsRunning] = useState(false);
    const [lastExitCode, setLastExitCode] = useState<number | null>(null);
    const [copiedFeedback, setCopiedFeedback] = useState(false);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [analyzeError, setAnalyzeError] = useState<string | null>(null);
    const [lastSuccessfulOutput, setLastSuccessfulOutput] = useState<{
        tool: string;
        command: string;
        output: string;
    } | null>(null);

    const defaultCommand = useMemo(() => {
        if (initialCommand) return initialCommand;
        if (!practiceTool) return `whois ${initialTarget}`;
        const toolLower = practiceTool.toLowerCase();
        switch (toolLower) {
            case 'whois':
            case 'nslookup':
            case 'dig':
            case 'nmap':
            case 'subfinder':
            case 'whatweb':
            case 'theharvester':
            case 'dnsrecon':
            case 'dnsenum':
            case 'fierce':
            case 'wafw00f':
            case 'httpx':
            case 'sslscan':
            case 'nikto':
            case 'gobuster':
            case 'ffuf':
            case 'nuclei':
            case 'amass':
                return `${toolLower} ${initialTarget}`;
            case 'sherlock':
            case 'maigret':
            case 'holehe':
                return `${toolLower} ${initialTarget}`;
            case 'curl':
                return `curl -I https://${initialTarget}`;
            case 'duckduckgo':
            case 'ddgr':
                return `ddgr ${initialTarget}`;
            case 'exiftool':
                return 'exiftool uploads/sample.jpg';
            case 'phoneinfoga':
                return `phoneinfoga scan -n ${initialTarget}`;
            default:
                return `${toolLower} ${initialTarget}`;
        }
    }, [initialCommand, practiceTool, initialTarget]);

    const persistSessionState = useCallback(() => {
        try {
            sessionStorage.setItem(
                `${sessionStorageKey}_state`,
                JSON.stringify({
                    transcript: clampTail(transcriptRef.current, MAX_TRANSCRIPT_BYTES),
                    history: historyRef.current.slice(0, MAX_HISTORY_ITEMS)
                })
            );
        } catch {
            // Ignore sessionStorage quota errors
        }
    }, [sessionStorageKey]);

    const writeToTerminal = useCallback(
        (text: string, recordInTranscript = true) => {
            const term = termRef.current;
            if (!term) return;
            term.write(text);
            if (recordInTranscript) {
                transcriptRef.current = clampTail(transcriptRef.current + text, MAX_TRANSCRIPT_BYTES);
            }
        },
        []
    );

    const getPromptString = useCallback(() => {
        const modeTag = practiceToolRef.current ? practiceToolRef.current.toLowerCase() : 'osint';
        return `\x1b[38;5;39mforenx\x1b[0m:\x1b[38;5;141m${modeTag}\x1b[0m$ `;
    }, []);

    const writePrompt = useCallback(() => {
        inputBufferRef.current = '';
        cursorPosRef.current = 0;
        writeToTerminal(getPromptString());
        persistSessionState();
    }, [getPromptString, writeToTerminal, persistSessionState]);

    const redrawInputLine = useCallback((newLine: string, newCursorPos: number) => {
        const term = termRef.current;
        if (!term) return;
        const oldLen = inputBufferRef.current.length;
        const oldCursor = cursorPosRef.current;

        // Move to start of input (after prompt)
        if (oldCursor > 0) {
            term.write(`\x1b[${oldCursor}D`);
        }
        // Write new line and clear any trailing characters from previous line
        term.write(newLine);
        if (oldLen > newLine.length) {
            const diff = oldLen - newLine.length;
            term.write(' '.repeat(diff));
            term.write(`\x1b[${diff}D`);
        }
        // Move cursor back to desired position
        const moveLeft = newLine.length - newCursorPos;
        if (moveLeft > 0) {
            term.write(`\x1b[${moveLeft}D`);
        }

        inputBufferRef.current = newLine;
        cursorPosRef.current = newCursorPos;
    }, []);

    const writeBanner = useCallback(() => {
        const lines = [
            '\x1b[38;5;39m┌─────────────────────────────────────────────────────────────────────────┐\x1b[0m',
            '\x1b[38;5;39m│\x1b[0m \x1b[1;37mForenX AI Restricted OSINT Terminal\x1b[0m  \x1b[38;5;244m(VS Code / xterm.js Interactive)\x1b[0m \x1b[38;5;39m│\x1b[0m',
            '\x1b[38;5;39m└─────────────────────────────────────────────────────────────────────────┘\x1b[0m',
            practiceToolRef.current
                ? `\x1b[38;5;244mLab Scope:\x1b[0m \x1b[33m${practiceToolRef.current}\x1b[0m  \x1b[38;5;244m|  Type \x1b[36mhelp\x1b[38;5;244m, \x1b[36msysinfo\x1b[38;5;244m, or \x1b[36mclear\x1b[38;5;244m. Press \x1b[36mCtrl+C\x1b[38;5;244m to cancel.\x1b[0m`
                : `\x1b[38;5;244mMode:\x1b[0m \x1b[32mIndependent OSINT\x1b[0m  \x1b[38;5;244m|  Type \x1b[36mhelp\x1b[38;5;244m, \x1b[36msysinfo\x1b[38;5;244m, or \x1b[36mclear\x1b[38;5;244m. Press \x1b[36mCtrl+C\x1b[38;5;244m to cancel.\x1b[0m`,
            `\x1b[38;5;244mSuggested:\x1b[0m \x1b[36m${defaultCommand}\x1b[0m`,
            ''
        ];
        writeToTerminal(lines.join('\r\n'));
    }, [defaultCommand, writeToTerminal]);

    const finalizeExecution = useCallback(
        (
            cmd: string,
            exitCode: number,
            payload?: any,
            errorMessage?: string
        ) => {
            isRunningRef.current = false;
            activeExecutionIdRef.current = null;
            setIsRunning(false);
            setLastExitCode(exitCode);

            if (errorMessage) {
                writeToTerminal(`\r\n\x1b[31m✖ ${toTerminalEol(errorMessage)}\x1b[0m\r\n`);
            } else if (exitCode !== 0) {
                writeToTerminal(`\r\n\x1b[33m[Process exited with code ${exitCode}]\x1b[0m\r\n`);
            } else if (!activeOutputRef.current.trim() && !payload?.data?.clear) {
                writeToTerminal('\x1b[33m(Command completed with no output)\x1b[0m\r\n');
            } else {
                writeToTerminal('\r\n');
            }

            const rawText = activeOutputRef.current || extractTerminalText(payload?.data);
            const cleanText = cleanTerminalOutput(rawText);
            const toolUsed = cmd.trim().split(/\s+/)[0] || practiceToolRef.current || 'osint';

            if (exitCode === 0 && cleanText.trim() && toolUsed !== 'clear' && toolUsed !== 'help' && toolUsed !== 'sysinfo') {
                setLastSuccessfulOutput({
                    tool: toolUsed,
                    command: cmd,
                    output: cleanText
                });
                setAnalyzeError(null);
            }

            if (payload && onCommandRunRef.current) {
                onCommandRunRef.current(cmd, payload);
            }

            writePrompt();
        },
        [writePrompt, writeToTerminal]
    );

    const executeViaHttpFallback = useCallback(
        async (cmd: string) => {
            try {
                const response = await OsintService.executeTerminalCommand(
                    cmd,
                    practiceToolRef.current,
                    labIdRef.current
                );
                const outputData = response?.data || {};
                const isFailure =
                    !response?.success ||
                    outputData.success === false ||
                    Boolean(outputData.error) ||
                    (typeof outputData.exitCode === 'number' && outputData.exitCode !== 0);
                const exitCode =
                    typeof outputData.exitCode === 'number'
                        ? outputData.exitCode
                        : isFailure
                          ? 1
                          : 0;

                const mainText = extractTerminalText(outputData);
                if (mainText) {
                    const formatted = toTerminalEol(mainText);
                    activeOutputRef.current = formatted;
                    writeToTerminal(isFailure ? `\x1b[31m${formatted}\x1b[0m` : formatted);
                }

                if (
                    typeof outputData.stderr === 'string' &&
                    outputData.stderr.trim() &&
                    outputData.stderr.trim() !== mainText.trim()
                ) {
                    const errFormatted = toTerminalEol(outputData.stderr);
                    activeOutputRef.current = clampTail(activeOutputRef.current + '\r\n' + errFormatted, MAX_CAPTURE_BYTES);
                    writeToTerminal(`\r\n\x1b[31m${errFormatted}\x1b[0m`);
                }

                if (isFailure) {
                    const errMsg = outputData.error || (!mainText ? response?.message || 'Command execution failed' : undefined);
                    finalizeExecution(cmd, exitCode, response, errMsg);
                    return;
                }

                finalizeExecution(cmd, exitCode, response);
            } catch (err: any) {
                const errMsg =
                    err?.response?.data?.message ||
                    err?.response?.data?.data?.error ||
                    err?.message ||
                    'Command execution failed';
                const errExit = err?.response?.data?.data?.exitCode ?? 1;
                finalizeExecution(
                    cmd,
                    typeof errExit === 'number' ? errExit : 1,
                    { success: false, message: errMsg, data: { error: errMsg, exitCode: errExit } },
                    errMsg
                );
            }
        },
        [finalizeExecution, writeToTerminal]
    );

    const submitCommand = useCallback(
        (rawCmd: string) => {
            const cmd = rawCmd.trim();
            writeToTerminal('\r\n');

            if (!cmd) {
                writePrompt();
                return;
            }

            // Record history (avoid consecutive duplicates)
            if (historyRef.current[0] !== cmd) {
                historyRef.current = [cmd, ...historyRef.current].slice(0, MAX_HISTORY_ITEMS);
            }
            historyIndexRef.current = -1;

            const lower = cmd.toLowerCase();
            if (lower === 'clear' || lower === 'cls') {
                termRef.current?.clear();
                transcriptRef.current = '';
                setLastExitCode(0);
                writePrompt();
                return;
            }

            if (isRunningRef.current) {
                writeToTerminal('\x1b[33mA command is already running. Press Ctrl+C to cancel.\x1b[0m\r\n');
                writePrompt();
                return;
            }

            isRunningRef.current = true;
            setIsRunning(true);
            setLastExitCode(null);
            activeCommandRef.current = cmd;
            activeOutputRef.current = '';

            const executionId = createSessionId();
            activeExecutionIdRef.current = executionId;

            const ws = wsRef.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(
                    JSON.stringify({
                        type: 'execute',
                        sessionId: sessionIdRef.current,
                        executionId,
                        command: cmd,
                        practiceTool: practiceToolRef.current,
                        labId: labIdRef.current
                    })
                );
            } else {
                executeViaHttpFallback(cmd);
            }
        },
        [executeViaHttpFallback, writePrompt, writeToTerminal]
    );

    const handleCancelCommand = useCallback(() => {
        if (!isRunningRef.current) {
            writeToTerminal('^C\r\n');
            writePrompt();
            return;
        }
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN && activeExecutionIdRef.current) {
            writeToTerminal('\r\n\x1b[33m^C Cancelling execution...\x1b[0m\r\n');
            ws.send(
                JSON.stringify({
                    type: 'cancel',
                    sessionId: sessionIdRef.current,
                    executionId: activeExecutionIdRef.current
                })
            );
        } else {
            writeToTerminal('\r\n\x1b[33m^C Execution aborted locally.\x1b[0m\r\n');
            finalizeExecution(activeCommandRef.current, 130);
        }
    }, [finalizeExecution, writePrompt, writeToTerminal]);

    const handleClearTerminal = useCallback(() => {
        termRef.current?.clear();
        transcriptRef.current = '';
        if (!isRunningRef.current) {
            writePrompt();
        }
        termRef.current?.focus();
    }, [writePrompt]);

    const handleResetSession = useCallback(() => {
        if (isRunningRef.current) {
            handleCancelCommand();
        }
        try {
            sessionStorage.removeItem(`${sessionStorageKey}_state`);
        } catch {
            // ignore
        }
        transcriptRef.current = '';
        historyRef.current = [];
        historyIndexRef.current = -1;
        setLastExitCode(null);
        setLastSuccessfulOutput(null);
        setAnalyzeError(null);

        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'reset', sessionId: sessionIdRef.current }));
        }

        termRef.current?.clear();
        writeBanner();
        writePrompt();
        termRef.current?.focus();
    }, [handleCancelCommand, sessionStorageKey, writeBanner, writePrompt]);

    const handleCopySelection = useCallback(async () => {
        const term = termRef.current;
        if (!term) return;
        const selection = term.getSelection();
        if (!selection) return;
        try {
            await navigator.clipboard.writeText(selection);
            setCopiedFeedback(true);
            window.setTimeout(() => setCopiedFeedback(false), 1500);
        } catch {
            // ignore clipboard failure
        }
    }, []);

    const insertTextAtCursor = useCallback(
        (rawText: string) => {
            if (isRunningRef.current) return;
            const sanitized = rawText.replace(/[\r\n]+/g, ' ');
            if (!sanitized) return;
            const current = inputBufferRef.current;
            const pos = cursorPosRef.current;
            const next = current.slice(0, pos) + sanitized + current.slice(pos);
            redrawInputLine(next, pos + sanitized.length);
        },
        [redrawInputLine]
    );

    const handlePasteClipboard = useCallback(async () => {
        try {
            const text = await navigator.clipboard.readText();
            insertTextAtCursor(text);
            termRef.current?.focus();
        } catch {
            // ignore clipboard failure
        }
    }, [insertTextAtCursor]);

    const handleFillDefaultCommand = useCallback(() => {
        if (isRunningRef.current) return;
        redrawInputLine(defaultCommand, defaultCommand.length);
        termRef.current?.focus();
    }, [defaultCommand, redrawInputLine]);

    const handleAnalyzeOutput = async () => {
        if (!investigationId || !lastSuccessfulOutput) return;
        setIsAnalyzing(true);
        setAnalyzeError(null);
        try {
            await OsintService.analyzeDeepInvestigationOutput(investigationId, {
                toolName: lastSuccessfulOutput.tool,
                command: lastSuccessfulOutput.command,
                output: lastSuccessfulOutput.output,
                findingId,
                findingTitle: findingTitle || 'Deep Investigation Finding'
            });
            if (onAnalyzeOutput) {
                onAnalyzeOutput(lastSuccessfulOutput);
            }
            navigate(`/investigations/${investigationId}`);
        } catch (err: any) {
            setAnalyzeError(err?.response?.data?.message || err?.message || 'Failed to analyze output');
        } finally {
            setIsAnalyzing(false);
        }
    };

    // Initialize xterm.js + FitAddon + WebLinksAddon + ResizeObserver + WebSocket
    useEffect(() => {
        disposedRef.current = false;
        const container = containerRef.current;
        if (!container) return;

        const term = new Terminal({
            cursorBlink: true,
            cursorStyle: 'bar',
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, monospace",
            fontSize: 13,
            lineHeight: 1.4,
            scrollback: 5000,
            allowProposedApi: false,
            theme: {
                background: '#0d1117',
                foreground: '#e6edf3',
                cursor: '#58a6ff',
                cursorAccent: '#0d1117',
                selectionBackground: 'rgba(56, 139, 253, 0.35)',
                black: '#484f58',
                red: '#ff7b72',
                green: '#3fb950',
                yellow: '#d29922',
                blue: '#58a6ff',
                magenta: '#bc8cff',
                cyan: '#39c5cf',
                white: '#b1bac4',
                brightBlack: '#6e7681',
                brightRed: '#ffa198',
                brightGreen: '#56d364',
                brightYellow: '#e3b341',
                brightBlue: '#79c0ff',
                brightMagenta: '#d2a8ff',
                brightCyan: '#56d4dd',
                brightWhite: '#f0f6fc'
            }
        });

        const fitAddon = new FitAddon();
        const webLinksAddon = new WebLinksAddon();
        term.loadAddon(fitAddon);
        term.loadAddon(webLinksAddon);
        term.open(container);

        termRef.current = term;
        fitAddonRef.current = fitAddon;

        const safeFit = () => {
            if (!containerRef.current || disposedRef.current) return;
            if (containerRef.current.clientWidth > 0 && containerRef.current.clientHeight > 0) {
                try {
                    fitAddon.fit();
                } catch {
                    // ignore transient fit errors
                }
            }
        };

        requestAnimationFrame(safeFit);
        const resizeObserver = new ResizeObserver(() => requestAnimationFrame(safeFit));
        resizeObserver.observe(container);

        // Restore session transcript/history if present
        let restored = false;
        try {
            const raw = sessionStorage.getItem(`${sessionStorageKey}_state`);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed.history)) {
                    historyRef.current = parsed.history;
                }
                if (typeof parsed.transcript === 'string' && parsed.transcript.length > 0) {
                    transcriptRef.current = parsed.transcript;
                    term.write(parsed.transcript);
                    // Ensure we end cleanly on a fresh prompt if previous session ended mid-output
                    if (!parsed.transcript.endsWith('$ ')) {
                        writeToTerminal('\r\n');
                        writePrompt();
                    }
                    restored = true;
                }
            }
        } catch {
            // ignore corrupted sessionStorage
        }

        if (!restored) {
            writeBanner();
            writePrompt();
        }

        // Custom keyboard shortcuts (Ctrl+C copy if selected, Ctrl+V paste, Ctrl+Shift+C copy)
        term.attachCustomKeyEventHandler((ev: KeyboardEvent) => {
            if (ev.type !== 'keydown') return true;
            const isCtrlOrCmd = ev.ctrlKey || ev.metaKey;

            if (isCtrlOrCmd && ev.shiftKey && ev.key.toLowerCase() === 'c') {
                handleCopySelection();
                return false;
            }
            if (isCtrlOrCmd && !ev.shiftKey && ev.key.toLowerCase() === 'c' && term.hasSelection()) {
                handleCopySelection();
                return false;
            }
            if (isCtrlOrCmd && ev.key.toLowerCase() === 'v') {
                handlePasteClipboard();
                return false;
            }
            return true;
        });

        // Terminal data handler
        const dataDisposable = term.onData((data: string) => {
            // Ctrl+C
            if (data === '\x03') {
                handleCancelCommand();
                return;
            }
            // Ctrl+L
            if (data === '\x0c') {
                handleClearTerminal();
                return;
            }
            if (isRunningRef.current) {
                return;
            }

            // Enter
            if (data === '\r') {
                submitCommand(inputBufferRef.current);
                return;
            }
            // Backspace
            if (data === '\x7f' || data === '\b') {
                const pos = cursorPosRef.current;
                if (pos > 0) {
                    const current = inputBufferRef.current;
                    const next = current.slice(0, pos - 1) + current.slice(pos);
                    redrawInputLine(next, pos - 1);
                }
                return;
            }
            // Delete
            if (data === '\x1b[3~') {
                const pos = cursorPosRef.current;
                const current = inputBufferRef.current;
                if (pos < current.length) {
                    const next = current.slice(0, pos) + current.slice(pos + 1);
                    redrawInputLine(next, pos);
                }
                return;
            }
            // Arrow Up
            if (data === '\x1b[A') {
                const history = historyRef.current;
                if (history.length === 0) return;
                const nextIdx = Math.min(historyIndexRef.current + 1, history.length - 1);
                historyIndexRef.current = nextIdx;
                const item = history[nextIdx];
                redrawInputLine(item, item.length);
                return;
            }
            // Arrow Down
            if (data === '\x1b[B') {
                if (historyIndexRef.current <= 0) {
                    historyIndexRef.current = -1;
                    redrawInputLine('', 0);
                } else {
                    historyIndexRef.current -= 1;
                    const item = historyRef.current[historyIndexRef.current];
                    redrawInputLine(item, item.length);
                }
                return;
            }
            // Arrow Left
            if (data === '\x1b[D') {
                if (cursorPosRef.current > 0) {
                    cursorPosRef.current -= 1;
                    term.write('\x1b[D');
                }
                return;
            }
            // Arrow Right
            if (data === '\x1b[C') {
                if (cursorPosRef.current < inputBufferRef.current.length) {
                    cursorPosRef.current += 1;
                    term.write('\x1b[C');
                }
                return;
            }
            // Home / Ctrl+A
            if (data === '\x1b[H' || data === '\x01') {
                if (cursorPosRef.current > 0) {
                    term.write(`\x1b[${cursorPosRef.current}D`);
                    cursorPosRef.current = 0;
                }
                return;
            }
            // End / Ctrl+E
            if (data === '\x1b[F' || data === '\x05') {
                const diff = inputBufferRef.current.length - cursorPosRef.current;
                if (diff > 0) {
                    term.write(`\x1b[${diff}C`);
                    cursorPosRef.current = inputBufferRef.current.length;
                }
                return;
            }
            // Ignore other escape sequences
            if (data.startsWith('\x1b')) {
                return;
            }

            // Printable characters / pasted string
            insertTextAtCursor(data);
        });

        // Connect WebSocket
        const connectWs = () => {
            if (disposedRef.current) return;
            const token = sessionStorage.getItem('token') || localStorage.getItem('token');
            if (!token) {
                wsStatusRef.current = 'http-fallback';
                setWsStatus('http-fallback');
                return;
            }

            wsStatusRef.current = 'connecting';
            setWsStatus('connecting');

            const url = `${getWsBaseUrl()}/ws/terminal?token=${encodeURIComponent(token)}&sessionId=${encodeURIComponent(sessionIdRef.current)}`;
            const ws = new WebSocket(url);
            wsRef.current = ws;

            ws.onopen = () => {
                if (disposedRef.current) {
                    ws.close();
                    return;
                }
                wsStatusRef.current = 'connected';
                setWsStatus('connected');
            };

            ws.onmessage = (event) => {
                if (disposedRef.current) return;
                try {
                    const msg = JSON.parse(event.data);
                    if (
                        msg.executionId &&
                        activeExecutionIdRef.current &&
                        msg.executionId !== activeExecutionIdRef.current
                    ) {
                        return;
                    }

                    if (msg.type === 'output' && typeof msg.chunk === 'string') {
                        activeOutputRef.current = clampTail(activeOutputRef.current + msg.chunk, MAX_CAPTURE_BYTES);
                        writeToTerminal(msg.stream === 'stderr' ? `\x1b[31m${msg.chunk}\x1b[0m` : msg.chunk);
                    } else if (msg.type === 'exit') {
                        const exitCode = typeof msg.exitCode === 'number' ? msg.exitCode : msg.success ? 0 : 1;
                        if (!activeOutputRef.current && msg.data) {
                            const fallbackText = extractTerminalText(msg.data);
                            if (fallbackText) {
                                const formatted = toTerminalEol(fallbackText);
                                activeOutputRef.current = formatted;
                                writeToTerminal(exitCode !== 0 ? `\x1b[31m${formatted}\x1b[0m` : formatted);
                            }
                        }
                        finalizeExecution(
                            msg.command || activeCommandRef.current,
                            exitCode,
                            {
                                success: Boolean(msg.success),
                                command: msg.command,
                                target: msg.target,
                                practiceTool: msg.practiceTool,
                                labId: msg.labId,
                                message: msg.message,
                                data: msg.data
                            },
                            !msg.success ? msg.data?.error || msg.message : undefined
                        );
                    } else if (msg.type === 'cancelled') {
                        finalizeExecution(activeCommandRef.current, msg.exitCode ?? 130);
                    } else if (msg.type === 'error' && msg.message) {
                        if (isRunningRef.current) {
                            finalizeExecution(activeCommandRef.current, 1, undefined, msg.message);
                        } else {
                            writeToTerminal(`\r\n\x1b[31m✖ ${toTerminalEol(msg.message)}\x1b[0m\r\n`);
                            writePrompt();
                        }
                    }
                } catch {
                    // ignore malformed ws frame
                }
            };

            ws.onerror = () => {
                if (disposedRef.current) return;
                wsStatusRef.current = 'http-fallback';
                setWsStatus('http-fallback');
            };

            ws.onclose = () => {
                if (disposedRef.current) return;
                wsRef.current = null;
                wsStatusRef.current = 'http-fallback';
                setWsStatus('http-fallback');
                if (isRunningRef.current) {
                    finalizeExecution(activeCommandRef.current, 1, undefined, 'WebSocket disconnected during execution.');
                }
                reconnectTimerRef.current = window.setTimeout(connectWs, 5000);
            };
        };

        connectWs();

        return () => {
            disposedRef.current = true;
            if (reconnectTimerRef.current) {
                window.clearTimeout(reconnectTimerRef.current);
            }
            dataDisposable.dispose();
            resizeObserver.disconnect();
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
            persistSessionState();
            term.dispose();
            termRef.current = null;
            fitAddonRef.current = null;
        };
    }, [
        sessionStorageKey,
        finalizeExecution,
        handleCancelCommand,
        handleClearTerminal,
        handleCopySelection,
        handlePasteClipboard,
        insertTextAtCursor,
        persistSessionState,
        redrawInputLine,
        submitCommand,
        writeBanner,
        writePrompt,
        writeToTerminal
    ]);

    return (
        <div className="bg-[#0d1117] border border-gray-800 rounded-xl overflow-hidden flex flex-col h-full shadow-2xl font-mono">
            {/* VS Code-style Terminal Title & Toolbar */}
            <div className="bg-[#161b22] px-4 py-2.5 border-b border-gray-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="flex gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                    </div>

                    <div className="flex items-center gap-2 text-xs text-gray-200 font-semibold">
                        <TerminalIcon className="w-3.5 h-3.5 text-cyan-400" />
                        <span>{practiceTool ? `RESTRICTED LAB: ${practiceTool.toUpperCase()}` : 'RESTRICTED OSINT TERMINAL'}</span>
                    </div>

                    {/* Execution / Connection Badges */}
                    <div className="flex items-center gap-2">
                        {isRunning ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[11px]">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Running
                            </span>
                        ) : lastExitCode !== null ? (
                            <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] border ${
                                    lastExitCode === 0
                                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                        : 'bg-red-500/10 text-red-400 border-red-500/30'
                                }`}
                            >
                                exit {lastExitCode}
                            </span>
                        ) : null}

                        <span
                            title={
                                wsStatus === 'connected'
                                    ? 'Live WebSocket Streaming Active'
                                    : wsStatus === 'connecting'
                                      ? 'Connecting to Terminal Stream...'
                                      : 'HTTP Fallback Mode'
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border ${
                                wsStatus === 'connected'
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                    : wsStatus === 'connecting'
                                      ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                                      : 'bg-gray-800 text-gray-400 border-gray-700'
                            }`}
                        >
                            {wsStatus === 'connected' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                            {wsStatus === 'connected' ? 'Stream' : wsStatus === 'connecting' ? 'Connecting' : 'HTTP'}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-1.5">
                    {!isRunning && (
                        <button
                            type="button"
                            onClick={handleFillDefaultCommand}
                            title={`Insert suggested command: ${defaultCommand}`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-cyan-300 hover:text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/25 rounded transition-colors cursor-pointer"
                        >
                            <Play className="w-3 h-3" />
                            Suggested
                        </button>
                    )}

                    {isRunning && (
                        <button
                            type="button"
                            onClick={handleCancelCommand}
                            title="Cancel running command (Ctrl+C)"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-red-300 hover:text-red-200 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 rounded transition-colors cursor-pointer"
                        >
                            <Square className="w-3 h-3 fill-current" />
                            Cancel
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={handleCopySelection}
                        title="Copy selected terminal text (Ctrl+Shift+C)"
                        className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors cursor-pointer"
                    >
                        {copiedFeedback ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>

                    <button
                        type="button"
                        onClick={handlePasteClipboard}
                        title="Paste from clipboard (Ctrl+V)"
                        className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors cursor-pointer"
                    >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={handleClearTerminal}
                        title="Clear terminal (Ctrl+L)"
                        className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors cursor-pointer"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={handleResetSession}
                        title="Reset terminal session"
                        className="p-1.5 text-gray-400 hover:text-amber-300 hover:bg-gray-800 rounded transition-colors cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Deep Investigation AI Analyze Output Banner */}
            {investigationId && lastSuccessfulOutput && (
                <div className="bg-indigo-950/70 border-b border-indigo-500/30 px-4 py-2.5 flex items-center justify-between gap-4 shrink-0">
                    <div className="flex items-center gap-2 text-xs text-indigo-200 min-w-0">
                        <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
                        <span className="truncate">
                            Captured <span className="font-semibold text-white">{lastSuccessfulOutput.tool}</span> output
                            {findingTitle ? ` for "${findingTitle}"` : ''}
                            {findingId ? ` (${findingId})` : ''}
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={handleAnalyzeOutput}
                        disabled={isAnalyzing}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-md transition-colors shrink-0 cursor-pointer"
                    >
                        {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        {isAnalyzing ? 'Analyzing...' : 'ANALYZE OUTPUT'}
                    </button>
                </div>
            )}

            {analyzeError && (
                <div className="bg-red-950/70 border-b border-red-500/30 px-4 py-2 flex items-center gap-2 text-xs text-red-200 shrink-0">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>{analyzeError}</span>
                </div>
            )}

            {/* xterm.js Viewport */}
            <div
                ref={containerRef}
                onClick={() => termRef.current?.focus()}
                className="flex-1 min-h-0 w-full p-2.5 bg-[#0d1117] overflow-hidden cursor-text"
            />
        </div>
    );
};

export default InteractiveTerminal;
