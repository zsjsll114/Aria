/* 箱庭和方庭共用邻句和换行节奏。当前句及其逐字时间轴由各自的视觉器维护。 */
function rowTop(row) {
    return row.offsetHeight ? row.getBoundingClientRect().top : null;
}

export class DioramaLyrics {
    constructor(wrap) {
        this.wrap = wrap;
        const current = wrap.querySelector('.diorama-current');
        const before = document.createElement('div');
        before.className = 'diorama-context diorama-before';
        before.setAttribute('aria-hidden', 'true');
        before.innerHTML = '<div class="diorama-far"></div><div></div>';
        const after = before.cloneNode(true);
        after.className = 'diorama-context diorama-after';
        after.append(after.firstElementChild);
        current.before(before);
        current.after(after);
        this.rows = [...before.children, current, ...after.children];
        this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    }

    // 只在顺序播放换行时测量，跳转、海报和逐字填色不需要读取布局。
    setContext(lines, index, previous, animate) {
        const advance = animate && previous >= 0 && index === previous + 1 && !this.reducedMotion?.matches;
        const oldTops = advance && this.rows[1].offsetHeight ? this.rows.map(rowTop) : null;
        this.wrap.classList.remove('diorama-scrolling');
        for (const i of [0, 1, 3, 4]) {
            const line = index >= 0 ? lines[index + i - 2] : null;
            this.rows[i].textContent = String(line?.original || line?.text || '').trim();
        }
        return oldTops;
    }

    // 当前句、翻译与注音全部落位后，按两帧的实际行高计算各行移动距离。
    advance(oldTops) {
        if (!oldTops) return;
        const tops = this.rows.map(rowTop);
        this.rows.forEach((row, i) => {
            if (tops[i] === null) return;
            const shift = oldTops[i + 1] != null ? oldTops[i + 1] - tops[i] : row.offsetHeight;
            row.style.setProperty('--diorama-rise', shift + 'px');
        });
        this.wrap.classList.add('diorama-scrolling');
    }
}
