import test from 'node:test';
import assert from 'node:assert/strict';
import {
    bpmTransitionCost,
    camelotDistance,
    parseCamelotKey,
    sortQueueHarmonically,
} from '../../web/src/core/harmonicSort.js';
import {
    detectPitchYIN,
    gradeFromScore,
    midiToNoteName,
    scorePitchSample,
} from '../../web/src/core/pitchCoach.js';
import {
    addLyricNote,
    deleteLyricNote,
    exportLyricNotesMarkdown,
    findActiveLyricNote,
    getSongLyricNotes,
} from '../../web/src/core/lyricNotes.js';

test('Camelot wheel parsing and circular harmonic distance', () => {
    assert.deepEqual(parseCamelotKey('8a'), { num: 8, letter: 'A' });
    assert.equal(parseCamelotKey('13A'), null);
    assert.equal(camelotDistance('8A', '8A'), 0);
    assert.equal(camelotDistance('8A', '8B'), 0.5);
    assert.equal(camelotDistance('12A', '1A'), 1);
    assert.ok(camelotDistance('8A', '2A') === 6);
    assert.ok(bpmTransitionCost(128, 130) < 0.5);
    assert.ok(bpmTransitionCost(128, 64) < 0.1, 'half-time DJ transition should have near-zero cost');
});

test('sortQueueHarmonically chains compatible Camelot keys smoothly', () => {
    const tracks = [
        { title: 'Start', artist: 'A', camelot: '8A', bpm: 120 },
        { title: 'Far', artist: 'B', camelot: '2A', bpm: 165 },
        { title: 'Adj1', artist: 'C', camelot: '9A', bpm: 122 },
        { title: 'Rel', artist: 'D', camelot: '8B', bpm: 121 },
    ];
    const res = sortQueueHarmonically(tracks, 0, {});
    assert.equal(res.newCurrentIndex, 0);
    assert.equal(res.sortedPlaylist[0].title, 'Start');
    assert.equal(res.sortedPlaylist[1].title, 'Rel');
    assert.equal(res.sortedPlaylist[2].title, 'Adj1');
    assert.equal(res.sortedPlaylist[3].title, 'Far');
    assert.equal(res.analyzedCount, 4);
});

test('detectPitchYIN accurately detects synthetic 440Hz (A4) and 261.63Hz (C4) sine waves', () => {
    const sr = 44100;
    const makeSine = (hz) => {
        const buf = new Float32Array(2048);
        for (let i = 0; i < buf.length; i++) {
            buf[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / sr);
        }
        return buf;
    };

    const a4 = detectPitchYIN(makeSine(440), sr);
    assert.ok(a4, 'should detect A4');
    assert.equal(a4.noteName, 'A4');
    assert.ok(Math.abs(a4.hz - 440) < 1.5, `expected ~440Hz, got ${a4.hz}`);
    assert.ok(Math.abs(a4.cents) <= 5);

    const c4 = detectPitchYIN(makeSine(261.6256), sr);
    assert.ok(c4, 'should detect C4');
    assert.equal(c4.noteName, 'C4');
    assert.equal(scorePitchSample(c4).label, 'PERFECT');

    assert.equal(midiToNoteName(69), 'A4');
    assert.equal(gradeFromScore(96), 'S+');
    assert.equal(gradeFromScore(89), 'S');
    assert.equal(gradeFromScore(72), 'B');
});

test('lyricNotes CRUD, active window lookup and Markdown export', () => {
    const song = { title: '夜曲', artist: '周杰伦' };
    const { entry: e1, all: list1 } = addLyricNote(song, {
        timeSec: 42.5,
        lyricText: '为你弹奏肖邦的夜曲',
        note: '高三晚自习循环了整整一个冬天',
        mood: '🌙',
    }, []);
    const { entry: e2, all: list2 } = addLyricNote(song, {
        timeSec: 112.0,
        lyricText: '纪念我死去的爱情',
        note: '副歌进来太绝了',
        mood: '✨',
    }, list1);

    const songNotes = getSongLyricNotes(song, list2);
    assert.equal(songNotes.length, 2);
    assert.equal(songNotes[0].id, e1.id);

    const hit = findActiveLyricNote(songNotes, 43.2);
    assert.ok(hit && hit.id === e1.id);
    assert.equal(findActiveLyricNote(songNotes, 80.0), null);

    const md = exportLyricNotesMarkdown(songNotes);
    assert.ok(md.includes('夜曲') && md.includes('高三晚自习'));

    const afterDel = deleteLyricNote(e2.id, list2);
    assert.equal(afterDel.length, 1);
});
