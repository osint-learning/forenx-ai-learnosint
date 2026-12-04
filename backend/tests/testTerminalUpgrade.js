const assert = require('assert');
const { validateTerminalCommand } = require('../services/terminal/commandValidator');
const terminalSessionService = require('../services/terminal/terminalSessionService');
const { normalizeForTerminal, stripForStorage } = require('../services/terminal/terminalOutputService');
const { attachTerminalWebSocketServer } = require('../services/terminal/terminalWsServer');
const { terminalCommand } = require('../controllers/reconController');

async function runTests() {
    console.log('--- Testing commandValidator ---');

    // Allowed lab command
    const digValid = validateTerminalCommand('dig example.com', 'DIG');
    assert.strictEqual(digValid.valid, true, 'DIG lab should allow dig example.com');
    assert.strictEqual(digValid.action, 'dig');

    // Cross-lab tool rejection
    const digNmap = validateTerminalCommand('nmap example.com', 'DIG');
    assert.strictEqual(digNmap.valid, false, 'DIG lab must reject nmap');

    // Unregistered command rejection
    const bashAttempt = validateTerminalCommand('bash -c id');
    assert.strictEqual(bashAttempt.valid, false, 'Unregistered bash command must be rejected');

    // Shell metacharacter / chaining rejection
    for (const badCmd of [
        'dig example.com; id',
        'dig example.com && whoami',
        'dig example.com | cat',
        'dig `whoami`.example.com',
        'dig $(id).example.com'
    ]) {
        const res = validateTerminalCommand(badCmd);
        assert.strictEqual(res.valid, false, `Must reject shell injection: ${badCmd}`);
    }

    // Disallowed dangerous flags
    const nmapScript = validateTerminalCommand('nmap --script vuln example.com', 'Nmap');
    assert.strictEqual(nmapScript.valid, false, 'nmap --script must be rejected');

    const curlOut = validateTerminalCommand('curl -o /tmp/out.txt https://example.com', 'cURL');
    assert.strictEqual(curlOut.valid, false, 'curl -o must be rejected');

    // ExifTool path traversal vs uploads/
    const exifTraversal = validateTerminalCommand('exiftool ../../etc/passwd', 'ExifTool');
    assert.strictEqual(exifTraversal.valid, false, 'exiftool path traversal must be rejected');

    const exifValid = validateTerminalCommand('exiftool uploads/sample.jpg', 'ExifTool');
    assert.strictEqual(exifValid.valid, true, 'exiftool uploads/sample.jpg should be allowed');

    // Utility commands allowed regardless of lab
    const helpValid = validateTerminalCommand('help', 'DIG');
    assert.strictEqual(helpValid.valid, true, 'help should be allowed');

    console.log('commandValidator tests passed.');

    console.log('--- Testing terminalSessionService ---');
    const sess = terminalSessionService.getOrCreateSession('test-sess-1', 'user-1');
    assert.strictEqual(sess.userId, 'user-1');

    let crossUserDenied = false;
    try {
        terminalSessionService.getOrCreateSession('test-sess-1', 'user-2');
    } catch (err) {
        crossUserDenied = err.statusCode === 403;
    }
    assert.strictEqual(crossUserDenied, true, 'Cross-user session access must throw 403');

    const controller = new AbortController();
    terminalSessionService.startExecution('test-sess-1', 'user-1', 'exec-1', controller);
    const cancelled = terminalSessionService.cancelExecution('test-sess-1', 'user-1');
    assert.strictEqual(cancelled, true, 'Should cancel active execution');
    assert.strictEqual(controller.signal.aborted, true, 'AbortController should be aborted');

    terminalSessionService.resetSession('test-sess-1', 'user-1');
    console.log('terminalSessionService tests passed.');

    console.log('--- Testing terminalOutputService ---');
    assert.strictEqual(normalizeForTerminal('line1\nline2\r\nline3'), 'line1\r\nline2\r\nline3');
    assert.strictEqual(stripForStorage('\x1b[32mSuccess\x1b[0m'), 'Success');
    console.log('terminalOutputService tests passed.');

    console.log('--- Testing terminalWsServer export ---');
    assert.strictEqual(typeof attachTerminalWebSocketServer, 'function');
    console.log('terminalWsServer export passed.');

    console.log('--- Testing reconController.terminalCommand ---');
    const makeRes = () => {
        const res = { statusCode: 200, body: null };
        res.status = (code) => {
            res.statusCode = code;
            return res;
        };
        res.json = (data) => {
            res.body = data;
            return res;
        };
        return res;
    };

    const helpRes = makeRes();
    await terminalCommand({ body: { command: 'help' }, user: { _id: 'u1' } }, helpRes);
    assert.strictEqual(helpRes.statusCode, 200);
    assert.strictEqual(helpRes.body.success, true);

    const sysinfoRes = makeRes();
    await terminalCommand({ body: { command: 'sysinfo' }, user: { _id: 'u1' } }, sysinfoRes);
    assert.strictEqual(sysinfoRes.statusCode, 200);
    assert.strictEqual(sysinfoRes.body.success, true);

    const blockedRes = makeRes();
    await terminalCommand({ body: { command: 'nmap example.com', practiceTool: 'DIG' }, user: { _id: 'u1' } }, blockedRes);
    assert.ok([400, 403].includes(blockedRes.statusCode), `Expected 400 or 403, got ${blockedRes.statusCode}`);
    assert.strictEqual(blockedRes.body.success, false);

    console.log('reconController.terminalCommand tests passed.');
    console.log('ALL TERMINAL UPGRADE TESTS PASSED.');
}

runTests().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
