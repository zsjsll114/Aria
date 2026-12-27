import test from 'node:test';
import assert from 'node:assert/strict';
import { alignLyricsOffline, separateAudioStems } from '../../web/src/services/aiAudioApi.js';

test('提交前取消不创建任务，提交途中取消只释放当前订阅', async t => {
    const calls = [];
    let finish;
    const submission = new Promise(resolve => { finish = resolve; });
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        calls.push([url, JSON.parse(init.body)]);
        return calls.length === 1 ? submission : Response.json({ ok: true });
    });
    const opts = { audioUrl: '/track', lines: [{ start: 10, text: 'A' }] };
    await assert.rejects(alignLyricsOffline({ ...opts, signal: AbortSignal.abort() }), { name: 'AbortError' });
    assert.equal(calls.length, 0);
    const ctl = new AbortController();
    const job = alignLyricsOffline({ ...opts, signal: ctl.signal });
    ctl.abort();
    await assert.rejects(job, { name: 'AbortError' });
    finish(Response.json({ ok: true, jobId: 'shared' }));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(calls[0][1].clientId);
    assert.deepEqual(calls[1], ['/api/ai-audio/job/shared/cancel', { clientId: calls[0][1].clientId }]);
});

test('共享分轨任务由服务端取消时停止轮询，完成后取消不再发请求', async t => {
    const ids = new Set();
    let polls = 0;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        if (url.endsWith('/separate')) {
            ids.add(JSON.parse(init.body).clientId);
            return Response.json({ ok: true, jobId: 'one' });
        }
        assert.equal(url, '/api/ai-audio/job/one');
        return Response.json(++polls === 1 ? { status: 'cancelled' } : { status: 'done', result: { stems: {} } });
    });
    const ctl = new AbortController();
    const opts = { audioUrl: '/track', signal: ctl.signal };
    await assert.rejects(separateAudioStems(opts), { name: 'AbortError' });
    assert.deepEqual(await separateAudioStems(opts), { stems: {} });
    ctl.abort();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ids.size, 2);
    assert.equal(polls, 2);
});
