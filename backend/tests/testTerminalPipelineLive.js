const assert = require('assert');
const { validateTerminalCommand } = require('../services/terminal/commandValidator');
const { executeValidatedCommand } = require('../services/terminal/executionAdapter');
const { terminalCommand } = require('../controllers/reconController');

async function runLivePipelineTests() {
    console.log('=== Test A: whois example.com (WS streaming + HTTP) ===');
    const whoisValidation = validateTerminalCommand('whois example.com', null);
    assert.strictEqual(whoisValidation.valid, true, 'whois example.com should be valid');

    const whoisChunks = [];
    const whoisResult = await executeValidatedCommand(whoisValidation, {
        sessionId: 'live-sess-whois',
        executionId: 'exec-whois-1',
        onData: (evt) => whoisChunks.push(evt),
    });

    assert.strictEqual(whoisResult.ok, true);
    assert.ok(whoisChunks.length > 0, 'WHOIS must emit at least one streaming chunk');
    const whoisStreamText = whoisChunks.map((c) => c.chunk).join('');
    assert.ok(whoisStreamText.length > 50, `WHOIS streamed output too short: ${whoisStreamText.length}`);
    assert.ok(
        typeof whoisResult.data.stdout === 'string' && whoisResult.data.stdout.length > 50,
        'WHOIS HTTP data.stdout must contain real WHOIS output'
    );
    console.log(`WHOIS OK: streamed=${whoisStreamText.length} chars, exitCode=${whoisResult.data.exitCode}`);

    console.log('=== Test B: ddgr -n 3 example.com (WS streaming + HTTP) ===');
    const ddgValidation = validateTerminalCommand('ddgr -n 3 example.com', 'DuckDuckGo');
    assert.strictEqual(ddgValidation.valid, true, 'ddgr -n 3 example.com should be valid in DuckDuckGo lab');

    const ddgChunks = [];
    const ddgResult = await executeValidatedCommand(ddgValidation, {
        practiceTool: 'DuckDuckGo',
        sessionId: 'live-sess-ddg',
        executionId: 'exec-ddg-1',
        onData: (evt) => ddgChunks.push(evt),
    });

    assert.strictEqual(ddgResult.ok, true);
    assert.ok(ddgChunks.length > 0, 'ddgr must emit at least one streaming chunk');
    const ddgStreamText = ddgChunks.map((c) => c.chunk).join('');
    assert.ok(ddgStreamText.length > 100 && ddgStreamText.toLowerCase().includes('example'), 'ddgr streamed output must include real search results');
    assert.ok(
        typeof ddgResult.data.stdout === 'string' && ddgResult.data.stdout.length > 100,
        'ddgr HTTP data.stdout must include real search results'
    );
    assert.strictEqual(ddgResult.data.exitCode, 0);
    console.log(`ddgr OK: streamed=${ddgStreamText.length} chars, exitCode=${ddgResult.data.exitCode}`);

    console.log('=== Test C: example.com inside DuckDuckGo Lab (HTTP controller) ===');
    const res = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
    await terminalCommand({ body: { command: 'example.com', practiceTool: 'DuckDuckGo' }, user: { _id: 'u1' } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    console.log(`Rejected invalid command in DuckDuckGo lab: ${res.body.message}`);

    console.log('=== Test D: Ctrl+C AbortSignal cancellation ===');
    const controller = new AbortController();
    controller.abort();
    let aborted = false;
    try {
        const abortRes = await executeValidatedCommand(ddgValidation, {
            practiceTool: 'DuckDuckGo',
            sessionId: 'live-sess-abort',
            executionId: 'exec-abort-1',
            signal: controller.signal,
        });
        aborted = Boolean(abortRes && abortRes.cancelled);
    } catch (err) {
        aborted = Boolean(err.cancelled);
    }
    assert.strictEqual(aborted, true, 'Aborted signal must return cancelled=true or reject with err.cancelled=true');
    console.log('Cancellation OK.');

    console.log('ALL LIVE PIPELINE TESTS PASSED.');
}

runLivePipelineTests().catch((err) => {
    console.error('LIVE PIPELINE TEST FAILED:', err);
    process.exit(1);
});
