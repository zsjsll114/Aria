/**
 * flyinLayout.js — 飞白 · Fly-In 诗意错落排版引擎（借鉴 Folia 心象 / Cadenza 构图美学）
 *
 * 职责：
 * 1. 纯函数 planFlyinPhrases()：真实跟随歌词语义与气口，按标点 / 句间空格 / 换气间隔 /
 *    语意虚词边界将整行歌词自然编排为 1~4 段富于呼吸感的诗意短句（告别千篇一律全两行；
 *    绝不劈开英文单词、情感词组或留下孤立单字）；
 * 2. 确定性 1/2/3/4 行心象构图原型（含 3D 微倾景深与阶梯错落）；
 * 3. 非破坏性 DOM 包装 composeFlyinLineDOM()：保留原有 .word / .word-highlight 引用不变，
 *    同时兼容主舞台（56-playback-misc）与视觉工坊预览（previewEngine）。
 */

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/u;
const HARD_BREAK_PUNCT_RE = /[，。、！？；：…—,.!?;:]/u;
const CLOSING_PUNCT_RE = /[，。、！？；：…—,.!?;:」』”’》）】)]/u;
const CJK_BREAK_AFTER_RE = /[的了着过吗呢吧呀啊哦喔嘛里中上下]/u;
const CJK_BREAK_BEFORE_RE = /[在和与把被将是从向到为给也却但而仍还都就再又已]/u;
const CJK_ADV_PREFIX_RE = /[还也都就正仍已不没]/u;
const CJK_AUX_SUFFIX_RE = /[在是要会能有没]/u;

function visualWeight(str) {
  let w = 0;
  for (const ch of String(str || '')) {
    if (/\s/.test(ch)) w += 0.35;
    else if (CJK_RE.test(ch)) w += 1.0;
    else w += 0.54;
  }
  return w;
}

/**
 * 将同词/同情感组或不可拆分的相邻 token 聚合成原子块，避免英文单词或情感词被拦腰截断。
 * @param {Array<{text: string, start?: number, end?: number, isSpace?: boolean, isEmotion?: boolean, emotionId?: string}>} tokens
 * @returns {Array<{indices: number[], text: string, weight: number, start: number, end: number, isSpace: boolean, isEmotion: boolean, endsHardPunct: boolean}>}
 */
function buildAtomicChunks(tokens) {
  const chunks = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    const txt = String(t.text || '');
    const isSpace = Boolean(t.isSpace) || /^\s+$/.test(txt);
    if (isSpace) {
      chunks.push({
        indices: [i],
        text: txt,
        weight: visualWeight(txt),
        start: Number(t.start) || 0,
        end: Number(t.end) || 0,
        isSpace: true,
        isEmotion: false,
        endsHardPunct: false,
      });
      i++;
      continue;
    }

    const indices = [i];
    let combined = txt;
    let start = Number(t.start) || 0;
    let end = Number(t.end) || 0;
    const isEmo = Boolean(t.isEmotion);
    const emoId = t.emotionId || '';
    const isLatinCore = !CJK_RE.test(txt) && /[A-Za-z0-9'’-]/.test(txt);

    let j = i + 1;
    while (j < tokens.length) {
      const nt = tokens[j];
      const ntxt = String(nt.text || '');
      const nSpace = Boolean(nt.isSpace) || /^\s+$/.test(ntxt);
      if (nSpace) break;
      const nEmo = Boolean(nt.isEmotion);
      const nEmoId = nt.emotionId || '';
      const nLatin = !CJK_RE.test(ntxt) && /[A-Za-z0-9'’-]/.test(ntxt);
      const isClosing = CLOSING_PUNCT_RE.test(ntxt) && ntxt.trim().length === 1;

      const sameEmotionGroup = isEmo && nEmo && (!emoId || !nEmoId || emoId === nEmoId);
      const sameLatinWord = isLatinCore && nLatin;
      if (sameEmotionGroup || sameLatinWord || isClosing) {
        indices.push(j);
        combined += ntxt;
        if (Number(nt.end) > end) end = Number(nt.end);
        j++;
      } else {
        break;
      }
    }

    const trimmed = combined.trim();
    const endsWithSpace = /\s$/.test(combined);
    chunks.push({
      indices,
      text: combined,
      weight: visualWeight(combined),
      start,
      end,
      isSpace: false,
      isEmotion: isEmo,
      endsWithSpace,
      endsHardPunct: trimmed.length > 0 && HARD_BREAK_PUNCT_RE.test(trimmed[trimmed.length - 1]),
    });
    i = j;
  }
  return chunks;
}

/**
 * 在一段原子块切片 [lo..hi] 内，根据语义虚词/空格/换气评估最佳自然断点。
 */
function scoreNaturalBreak(chunks, ci, totalWeight, hasCjk) {
  const ch = chunks[ci];
  const next = chunks[ci + 1];
  let score = 0;
  if (!ch.isSpace && ch.endsHardPunct) {
    score += 120;
  } else if ((ch.isSpace || ch.endsWithSpace) && hasCjk) {
    score += 100;
  } else if (!ch.isSpace && next && !next.isSpace && ch.end > 0 && next.start > ch.end) {
    const pauseMs = next.start - ch.end;
    if (pauseMs >= 160) score += 68 + Math.min(30, (pauseMs - 160) / 14);
  }
  if (hasCjk && !ch.isSpace && next && !next.isSpace) {
    const lastChar = ch.text.trim().slice(-1);
    const nextFirst = next.text.trim().slice(0, 1);
    if (CJK_BREAK_AFTER_RE.test(lastChar)) score += 28;
    if (CJK_BREAK_BEFORE_RE.test(nextFirst)) score += 26;
    if (CJK_ADV_PREFIX_RE.test(lastChar) && CJK_AUX_SUFFIX_RE.test(nextFirst)) score -= 38;
  } else if (!hasCjk && (ch.isSpace || ch.endsWithSpace)) {
    score += 24;
  }
  if (totalWeight > 0 && !ch.isSpace && ch.weight < 1.0 && next && !next.isSpace && next.weight < 1.0 && !hasCjk) {
    score -= 20;
  }
  return score;
}

function splitSegmentChunks(segChunks, hasCjk, maxParts) {
  const content = segChunks.filter((c) => !c.isSpace);
  const totalWeight = content.reduce((s, c) => s + c.weight, 0);
  if (maxParts <= 1 || content.length <= 2 || totalWeight <= 5.2) {
    return [segChunks];
  }
  const cands = [];
  let accW = 0;
  for (let i = 0; i < segChunks.length - 1; i++) {
    const ch = segChunks[i];
    if (!ch.isSpace) accW += ch.weight;
    const rightW = totalWeight - accW;
    if (accW < 1.8 || rightW < 1.8) continue;
    cands.push({ ci: i, leftW: accW, score: scoreNaturalBreak(segChunks, i, totalWeight, hasCjk) });
  }
  if (cands.length === 0) return [segChunks];

  /* 动态判断该长句适合拆成 2 / 3 / 4 段（告别千篇一律全两行，让 11~12 字无标点中文句也能自然舒展为 3 行） */
  let parts = 2;
  if (maxParts >= 4 && totalWeight >= 15.8 && cands.length >= 3) {
    parts = 4;
  } else if (maxParts >= 3 && totalWeight >= 10.8 && cands.length >= 2) {
    parts = 3;
  } else if (maxParts >= 3 && totalWeight >= 9.0 && cands.length >= 2) {
    const goodBreaks = cands.filter((c) => c.score >= 22);
    if (goodBreaks.length >= 2) {
      /* 确认两处强自然断点间留足每行至少约 2 字权重，不留孤立单字 */
      const sorted = [...goodBreaks].sort((a, b) => a.leftW - b.leftW);
      if (sorted[sorted.length - 1].leftW - sorted[0].leftW >= 2.6 && sorted[0].leftW >= 1.9 && totalWeight - sorted[sorted.length - 1].leftW >= 1.9) {
        parts = 3;
      }
    }
  }
  parts = Math.min(maxParts, parts);

  const breakSet = new Set();
  const pickNear = (idealW, minW, maxW) => {
    let best = null;
    let bestVal = -Infinity;
    for (const c of cands) {
      if (c.leftW < minW || c.leftW > maxW || breakSet.has(c.ci)) continue;
      const val = c.score - Math.abs(c.leftW - idealW) * 13;
      if (val > bestVal) {
        bestVal = val;
        best = c;
      }
    }
    return best;
  };

  if (parts === 2) {
    const b1 = pickNear(totalWeight * 0.45, Math.max(1.8, totalWeight * 0.25), totalWeight * 0.72);
    if (b1) breakSet.add(b1.ci);
  } else if (parts === 3) {
    const b1 = pickNear(totalWeight * 0.34, Math.max(2.0, totalWeight * 0.20), totalWeight * 0.48);
    if (b1) breakSet.add(b1.ci);
    const min2 = b1 ? b1.leftW + Math.max(2.2, totalWeight * 0.20) : totalWeight * 0.52;
    const b2 = pickNear(totalWeight * 0.69, min2, totalWeight * 0.89);
    if (b2) breakSet.add(b2.ci);
  } else {
    const b1 = pickNear(totalWeight * 0.25, Math.max(1.8, totalWeight * 0.14), totalWeight * 0.36);
    if (b1) breakSet.add(b1.ci);
    const min2 = b1 ? b1.leftW + Math.max(2.0, totalWeight * 0.16) : totalWeight * 0.38;
    const b2 = pickNear(totalWeight * 0.50, min2, totalWeight * 0.64);
    if (b2) breakSet.add(b2.ci);
    const min3 = b2 ? b2.leftW + Math.max(2.0, totalWeight * 0.16) : totalWeight * 0.64;
    const b3 = pickNear(totalWeight * 0.75, min3, totalWeight * 0.90);
    if (b3) breakSet.add(b3.ci);
  }

  if (breakSet.size === 0) return [segChunks];
  const out = [];
  let cur = [];
  for (let i = 0; i < segChunks.length; i++) {
    const ch = segChunks[i];
    if (breakSet.has(i)) {
      if (!ch.isSpace) cur.push(ch);
      if (cur.length) out.push(cur);
      cur = [];
    } else {
      cur.push(ch);
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * 纯函数：把一行歌词 token 规划为 1~4 段自然错落短句（返回每段对应的原始 token 下标数组）。
 * 优先尊重歌词自身的标点/中文空格/换气停顿（如「风起，云涌，星落，海平」→ 4 行，
 * 「向着风 拥抱彩虹 勇敢向前走」→ 3 行），无明显停顿时再依长度与语意动态决定 1/2/3/4 行。
 * @param {Array<{text: string, start?: number, end?: number, isSpace?: boolean, isEmotion?: boolean, emotionId?: string}>} tokens
 * @returns {number[][]}
 */
export function planFlyinPhrases(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return [];
  const chunks = buildAtomicChunks(tokens);
  const contentChunks = chunks.filter((c) => !c.isSpace);
  const fullText = contentChunks.map((c) => c.text).join('');
  const totalWeight = contentChunks.reduce((s, c) => s + c.weight, 0);

  /* 极短句（≤5 汉字权重或 ≤2 词）保留完整一气呵成的单行主句 */
  if (totalWeight <= 5.2 || contentChunks.length <= 2) {
    return [tokens.map((_, idx) => idx)];
  }

  const hasCjk = CJK_RE.test(fullText);
  const MAX_ROWS = 4;

  /* 阶段 1：优先切分歌词自带的明确停顿（硬标点 / CJK 空格 / ≥240ms 换气间隔） */
  const explicitSegs = [];
  let curSeg = [];
  let curW = 0;
  for (let ci = 0; ci < chunks.length; ci++) {
    const ch = chunks[ci];
    const next = chunks[ci + 1];
    if (!ch.isSpace) {
      curSeg.push(ch);
      curW += ch.weight;
    } else if (!hasCjk) {
      curSeg.push(ch);
    }

    const isHardPunctBreak = !ch.isSpace && ch.endsHardPunct && next;
    const isCjkSpaceBreak = hasCjk && (ch.isSpace || ch.endsWithSpace) && next;
    const isStrongPause = !ch.isSpace && next && !next.isSpace && ch.end > 0 && (next.start - ch.end >= 240);

    if ((isHardPunctBreak || isCjkSpaceBreak || isStrongPause) && curW >= 1.6) {
      let remW = 0;
      for (let ri = ci + 1; ri < chunks.length; ri++) {
        if (!chunks[ri].isSpace) remW += chunks[ri].weight;
      }
      if (remW >= 1.6) {
        explicitSegs.push(curSeg);
        curSeg = [];
        curW = 0;
      }
    }
  }
  if (curSeg.length > 0) explicitSegs.push(curSeg);

  /* 阶段 2：若明确停顿已产生多段，仅对仍偏长的子句再细拆（中文 ≥6.8 / 英文 ≥12.6）；否则整体动态拆 2~4 行 */
  let finalSegs = [];
  if (explicitSegs.length >= 2) {
    let remainingSlots = MAX_ROWS - explicitSegs.length;
    const subThreshold = hasCjk ? 6.8 : 12.6;
    for (const seg of explicitSegs) {
      const segW = seg.filter((c) => !c.isSpace).reduce((s, c) => s + c.weight, 0);
      if (remainingSlots > 0 && segW >= subThreshold) {
        const sub = splitSegmentChunks(seg, hasCjk, 1 + Math.min(remainingSlots, segW >= subThreshold * 1.55 ? 2 : 1));
        finalSegs.push(...sub);
        remainingSlots -= (sub.length - 1);
      } else {
        finalSegs.push(seg);
      }
    }
  } else {
    finalSegs = splitSegmentChunks(chunks, hasCjk, MAX_ROWS);
  }

  /* 阶段 3：若标点极密超过 4 行，依次合并视觉权重最小的相邻段对，保证始终 1~4 行优雅可读 */
  while (finalSegs.length > MAX_ROWS) {
    let mergeIdx = 0;
    let bestCost = Infinity;
    for (let i = 0; i < finalSegs.length - 1; i++) {
      const wA = finalSegs[i].filter((c) => !c.isSpace).reduce((s, c) => s + c.weight, 0);
      const wB = finalSegs[i + 1].filter((c) => !c.isSpace).reduce((s, c) => s + c.weight, 0);
      if (wA + wB < bestCost) {
        bestCost = wA + wB;
        mergeIdx = i;
      }
    }
    const merged = [...finalSegs[mergeIdx]];
    if (!hasCjk) merged.push({ indices: [], text: ' ', weight: 0.35, isSpace: true });
    merged.push(...finalSegs[mergeIdx + 1]);
    finalSegs.splice(mergeIdx, 2, merged);
  }

  /* 转为原始 token 下标数组并剥除首尾多余纯空白 */
  const cleaned = [];
  for (const seg of finalSegs) {
    const idxs = [];
    for (const c of seg) {
      if (c.indices && c.indices.length) idxs.push(...c.indices);
    }
    let a = 0;
    let b = idxs.length - 1;
    while (a <= b && (Boolean(tokens[idxs[a]].isSpace) || /^\s+$/.test(String(tokens[idxs[a]].text || '')))) a++;
    while (b >= a && (Boolean(tokens[idxs[b]].isSpace) || /^\s+$/.test(String(tokens[idxs[b]].text || '')))) b--;
    if (a <= b) cleaned.push(idxs.slice(a, b + 1));
  }
  return cleaned.length > 0 ? cleaned : [tokens.map((_, idx) => idx)];
}

/**
 * 心象（Cadenza）风格 5 套确定性构图原型：
 * 返回整句 3D 微倾姿态（Z 平面倾角 + 克制 X/Y 透视景深）、入场斜飞矢量，
 * 以及各分行的横向错落偏移、字号张力与微倾角。
 * @param {number} lineIndex
 * @param {number} rowCount
 */
export function getFlyinArchetype(lineIndex = 0, rowCount = 1) {
  const idx = Math.abs(Number(lineIndex) || 0);
  if (rowCount <= 1) {
    const soloAngles = [-3.2, 2.9, -2.4, 3.4, -2.8];
    const tilt = soloAngles[idx % soloAngles.length];
    return {
      name: 'solo-poise',
      stageTilt: tilt,
      tiltX: tilt < 0 ? 2.4 : -1.8,
      tiltY: tilt < 0 ? -4.2 : 4.2,
      enterX: tilt < 0 ? -14 : 14,
      enterRot: tilt < 0 ? -4.6 : 4.6,
      rows: [{ shiftPct: 0, shiftEm: 0, scale: 1.06, rowTilt: 0, hero: true }],
    };
  }

  if (rowCount === 2) {
    const presets = [
      {
        name: 'cascade-right',
        stageTilt: -3.2,
        tiltX: 2.8,
        tiltY: -4.8,
        enterX: -16,
        enterRot: -4.8,
        rows: [
          { shiftPct: -7.5, shiftEm: -1.05, scale: 0.92, rowTilt: -0.35, hero: false },
          { shiftPct: 7.5, shiftEm: 1.05, scale: 1.07, rowTilt: 0.3, hero: true },
        ],
      },
      {
        name: 'cascade-left',
        stageTilt: 3.0,
        tiltX: 2.2,
        tiltY: 4.8,
        enterX: 16,
        enterRot: 4.6,
        rows: [
          { shiftPct: 6.5, shiftEm: 0.95, scale: 1.07, rowTilt: 0.3, hero: true },
          { shiftPct: -7.0, shiftEm: -1.05, scale: 0.93, rowTilt: -0.35, hero: false },
        ],
      },
      {
        name: 'poise-drop',
        stageTilt: -2.4,
        tiltX: 3.2,
        tiltY: -3.8,
        enterX: -12,
        enterRot: -3.8,
        rows: [
          { shiftPct: -8.5, shiftEm: -1.15, scale: 0.91, rowTilt: -0.45, hero: false },
          { shiftPct: 5.5, shiftEm: 0.85, scale: 1.08, rowTilt: 0.2, hero: true },
        ],
      },
      {
        name: 'slant-rise',
        stageTilt: 3.4,
        tiltX: 2.0,
        tiltY: 5.2,
        enterX: 14,
        enterRot: 4.8,
        rows: [
          { shiftPct: -5.2, shiftEm: -0.80, scale: 0.93, rowTilt: -0.3, hero: false },
          { shiftPct: 8.2, shiftEm: 1.15, scale: 1.06, rowTilt: 0.35, hero: true },
        ],
      },
    ];
    return presets[idx % presets.length];
  }

  if (rowCount === 3) {
    /* 3 行三套不同构图节奏：右阶梯 / 左阶梯 / 居中弧形扩张（采用 em 错位，短句也有雕塑感斜向张力） */
    const presets3 = [
      {
        name: 'triad-right',
        stageTilt: -2.8,
        tiltX: 2.6,
        tiltY: -4.4,
        enterX: -14,
        enterRot: -4.2,
        rows: [
          { shiftPct: -8.0, shiftEm: -1.55, scale: 0.92, rowTilt: -0.3, hero: false },
          { shiftPct: 0, shiftEm: 0, scale: 1.06, rowTilt: 0, hero: true },
          { shiftPct: 8.5, shiftEm: 1.55, scale: 0.94, rowTilt: 0.3, hero: false },
        ],
      },
      {
        name: 'triad-left',
        stageTilt: 2.6,
        tiltX: 2.2,
        tiltY: 4.4,
        enterX: 14,
        enterRot: 4.2,
        rows: [
          { shiftPct: 8.0, shiftEm: 1.55, scale: 0.92, rowTilt: 0.3, hero: false },
          { shiftPct: 0, shiftEm: 0, scale: 1.06, rowTilt: 0, hero: true },
          { shiftPct: -8.5, shiftEm: -1.55, scale: 0.94, rowTilt: -0.3, hero: false },
        ],
      },
      {
        name: 'triad-arc',
        stageTilt: -2.2,
        tiltX: 2.4,
        tiltY: -3.6,
        enterX: -12,
        enterRot: -3.6,
        rows: [
          { shiftPct: -5.5, shiftEm: -1.15, scale: 0.90, rowTilt: -0.25, hero: false },
          { shiftPct: 5.0, shiftEm: 1.10, scale: 1.07, rowTilt: 0.25, hero: true },
          { shiftPct: -2.5, shiftEm: -0.55, scale: 0.94, rowTilt: -0.2, hero: false },
        ],
      },
    ];
    return presets3[idx % presets3.length];
  }

  /* 4 行四段瀑布阶梯（节奏舒展、层次丰富；em 驱动明显斜瀑，长英文句按行宽自动阻尼防越界） */
  const flip4 = idx % 2 === 1;
  return {
    name: flip4 ? 'quartet-left' : 'quartet-right',
    stageTilt: flip4 ? 2.4 : -2.5,
    tiltX: flip4 ? 2.0 : 2.3,
    tiltY: flip4 ? 3.8 : -3.8,
    enterX: flip4 ? 12 : -12,
    enterRot: flip4 ? 3.6 : -3.6,
    rows: [
      { shiftPct: flip4 ? 8.5 : -8.5, shiftEm: flip4 ? 1.85 : -1.85, scale: 0.88, rowTilt: flip4 ? 0.25 : -0.25, hero: false },
      { shiftPct: flip4 ? -3.0 : 3.0, shiftEm: flip4 ? 0.55 : -0.55, scale: 0.96, rowTilt: flip4 ? -0.15 : 0.15, hero: false },
      { shiftPct: flip4 ? 4.5 : -4.5, shiftEm: flip4 ? -0.65 : 0.65, scale: 1.05, rowTilt: flip4 ? 0.2 : -0.2, hero: true },
      { shiftPct: flip4 ? -9.0 : 9.0, shiftEm: flip4 ? -1.85 : 1.85, scale: 0.90, rowTilt: flip4 ? -0.25 : 0.25, hero: false },
    ],
  };
}

/**
 * 拆掉 .flyin-row 包装（保持原有 .word 节点顺序还原）
 * @param {HTMLElement|null} lineEl
 */
export function unwrapFlyinLineDOM(lineEl) {
  if (!lineEl) return;
  const orig = lineEl.querySelector('.lrc-original, .preview-lrc-original');
  const wc = lineEl.querySelector('.words-container, .preview-words-container');
  if (wc) {
    wc.querySelectorAll('.flyin-trailing-punct').forEach((el) => el.classList.remove('flyin-trailing-punct'));
    const rows = wc.querySelectorAll(':scope > .flyin-row');
    if (rows.length > 0) {
      const frag = document.createDocumentFragment();
      for (const r of rows) {
        while (r.firstChild) frag.appendChild(r.firstChild);
      }
      wc.replaceChildren(frag);
    }
    delete wc.dataset.flyinRows;
  } else if (orig) {
    const rows = orig.querySelectorAll(':scope > .flyin-row');
    if (rows.length > 0) {
      orig.textContent = Array.from(rows, (r) => r.textContent || '').join(' ');
    }
  }
  delete lineEl.dataset.flyinComposed;
  if (orig) {
    orig.style.removeProperty('--flyin-stage-tilt');
    orig.style.removeProperty('--flyin-tilt-x');
    orig.style.removeProperty('--flyin-tilt-y');
    orig.style.removeProperty('--flyin-enter-x');
    orig.style.removeProperty('--flyin-enter-rot');
    delete orig.dataset.flyinArchetype;
    delete orig.dataset.flyinRows;
  }
}

/**
 * 从 .words-container 的直接子节点中无损提取纯文本、时间轴与情感词标记。
 * 兼容三种节点形态：
 *  1) wordWrap <span>（内含前导/尾随空白占位 span + 1~N 个 .word，每个 .word 内含 .word-highlight 与正文 span）
 *  2) 直接 .word / .preview-word 节点（如飞入 RTL 模式）
 *  3) 纯空白占位 span（word-space / white-space:pre）
 * @param {Element} el
 */
export function extractChildToken(el) {
  const isDirectWord = el.classList.contains('word') || el.classList.contains('preview-word');
  const wordNodes = isDirectWord ? [el] : Array.from(el.querySelectorAll('.word, .preview-word'));

  if (wordNodes.length === 0) {
    const raw = String(el.textContent || '');
    return {
      text: raw,
      start: 0,
      end: 0,
      isSpace: el.classList.contains('word-space') || el.classList.contains('preview-word-space') || /^\s+$/.test(raw),
      isEmotion: false,
      emotionId: '',
    };
  }

  let text = '';
  if (isDirectWord) {
    const textSpan = el.querySelector(':scope > span:last-child');
    text = textSpan ? String(textSpan.textContent || '') : String(el.textContent || '');
  } else {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3) {
        text += child.textContent || '';
      } else if (child.nodeType === 1) {
        const cEl = /** @type {Element} */ (child);
        if (cEl.classList.contains('word') || cEl.classList.contains('preview-word')) {
          const ts = cEl.querySelector(':scope > span:last-child');
          text += ts ? String(ts.textContent || '') : String(cEl.textContent || '');
        } else {
          text += String(cEl.textContent || '');
        }
      }
    }
  }

  let start = 0;
  let end = 0;
  let isEmotion = false;
  let emotionId = '';
  for (const wn of wordNodes) {
    const s = Number(wn.dataset && wn.dataset.start) || 0;
    const e = Number(wn.dataset && wn.dataset.end) || 0;
    if (s > 0 && (start === 0 || s < start)) start = s;
    if (e > end) end = e;
    if (wn.classList.contains('word-emotion')) {
      isEmotion = true;
      if (!emotionId) {
        for (const cls of wn.classList) {
          if (cls.startsWith('word-emotion-')) { emotionId = cls; break; }
        }
      }
    }
  }

  return {
    text,
    start,
    end,
    isSpace: /^\s+$/.test(text),
    isEmotion,
    emotionId,
  };
}

/**
 * 将飞白模式的歌词行非破坏性地编排为多行错落心象构图。
 * 绝不重建 .word / .word-highlight，确保外部引用缓存（wordElementsByLine 等）100% 有效。
 * @param {HTMLElement|null} lineEl
 * @param {number} [lineIndex=0]
 * @returns {{rowCount: number, archetype: string} | null}
 */
export function composeFlyinLineDOM(lineEl, lineIndex = 0) {
  if (!lineEl || typeof document === 'undefined') return null;
  const orig = lineEl.querySelector('.lrc-original, .preview-lrc-original');
  if (!orig) return null;
  if (lineEl.dataset.flyinComposed === '1') {
    return {
      rowCount: orig.querySelectorAll('.flyin-row').length || 1,
      archetype: orig.dataset.flyinArchetype || 'solo-poise',
    };
  }

  const wc = orig.querySelector('.words-container, .preview-words-container');
  if (wc) {
    const children = Array.from(wc.children).filter((el) => !el.classList.contains('flyin-row'));
    if (children.length === 0) return null;

    const tokens = children.map((el) => extractChildToken(el));

    const groups = planFlyinPhrases(tokens);
    const arch = getFlyinArchetype(lineIndex, groups.length);
    /* 根据各行视觉长度做 em 错位阻尼：短句充分展现斜瀑/弧形错落，宽英文句柔和收敛防贴边 */
    const rowWeights = groups.map((idxs) => idxs.reduce((s, ti) => s + visualWeight(tokens[ti].text), 0));
    const frag = document.createDocumentFragment();
    const trailingPunctRe = /^[，,；;、。]+$/u;

    groups.forEach((idxs, rIdx) => {
      const row = document.createElement('span');
      row.className = 'flyin-row';
      const spec = arch.rows[Math.min(rIdx, arch.rows.length - 1)];
      if (spec.hero) row.classList.add('flyin-row-hero');
      const rowW = rowWeights[rIdx] || 1;
      const widthDamp = rowW <= 5.0 ? 1.0 : Math.max(0.36, Math.min(1.0, 5.8 / rowW));
      const baseShiftEm = typeof spec.shiftEm === 'number' ? spec.shiftEm : 0;
      const shiftEm = Number((baseShiftEm * widthDamp).toFixed(2));
      row.dataset.flyinRow = String(rIdx);
      row.style.setProperty('--row-shift', `${shiftEm}em`);
      row.style.setProperty('--row-scale', String(spec.scale));
      row.style.setProperty('--row-tilt', `${spec.rowTilt}deg`);
      row.style.setProperty('--flyin-row-delay', `${rIdx * 135}ms`);
      idxs.forEach((ti, pos) => {
        const node = children[ti];
        const wordNodes = (node.classList.contains('word') || node.classList.contains('preview-word'))
          ? [node]
          : node.querySelectorAll('.word, .preview-word');
        for (let wi = 0; wi < wordNodes.length; wi++) {
          const wEl = wordNodes[wi];
          if (!wEl.dataset.ch) {
            const ch = (wEl.lastElementChild ? wEl.lastElementChild.textContent : wEl.textContent) || '';
            if (ch) wEl.dataset.ch = ch;
          }
        }
        if (rIdx < groups.length - 1 && pos === idxs.length - 1 && trailingPunctRe.test(String(tokens[ti].text || '').trim())) {
          const wEl = wordNodes[0];
          if (wEl) wEl.classList.add('flyin-trailing-punct');
        }
        row.appendChild(node);
      });
      frag.appendChild(row);
    });

    wc.replaceChildren(frag);
    wc.dataset.flyinRows = String(groups.length);
    orig.dataset.flyinRows = String(groups.length);
    orig.style.setProperty('--flyin-stage-tilt', `${arch.stageTilt}deg`);
    orig.style.setProperty('--flyin-tilt-x', `${arch.tiltX}deg`);
    orig.style.setProperty('--flyin-tilt-y', `${arch.tiltY}deg`);
    orig.style.setProperty('--flyin-enter-x', `${arch.enterX}px`);
    orig.style.setProperty('--flyin-enter-rot', `${arch.enterRot}deg`);
    orig.dataset.flyinArchetype = arch.name;
    lineEl.dataset.flyinComposed = '1';
    return { rowCount: groups.length, archetype: arch.name };
  }

  /* 兜底：纯文本 .lrc-original.no-words（无逐字数据）同样做心象分段、错峰与 3D 微倾 */
  const rawText = String(orig.textContent || '').trim();
  if (!rawText) return null;
  const rawTokens = Array.from(rawText).map((ch) => ({ text: ch, isSpace: /^\s+$/.test(ch) }));
  const groups = planFlyinPhrases(rawTokens);
  const arch = getFlyinArchetype(lineIndex, groups.length);
  if (groups.length > 1) {
    const rowWeights = groups.map((idxs) => idxs.reduce((s, ti) => s + visualWeight(rawTokens[ti].text), 0));
    const frag = document.createDocumentFragment();
    groups.forEach((idxs, rIdx) => {
      const row = document.createElement('span');
      row.className = 'flyin-row';
      const spec = arch.rows[Math.min(rIdx, arch.rows.length - 1)];
      if (spec.hero) row.classList.add('flyin-row-hero');
      const rowW = rowWeights[rIdx] || 1;
      const widthDamp = rowW <= 5.0 ? 1.0 : Math.max(0.36, Math.min(1.0, 5.8 / rowW));
      const baseShiftEm = typeof spec.shiftEm === 'number' ? spec.shiftEm : 0;
      const shiftEm = Number((baseShiftEm * widthDamp).toFixed(2));
      row.dataset.flyinRow = String(rIdx);
      row.style.setProperty('--row-shift', `${shiftEm}em`);
      row.style.setProperty('--row-scale', String(spec.scale));
      row.style.setProperty('--row-tilt', `${spec.rowTilt}deg`);
      row.style.setProperty('--flyin-row-delay', `${rIdx * 135}ms`);
      row.textContent = idxs.map((ti) => rawTokens[ti].text).join('');
      frag.appendChild(row);
    });
    orig.replaceChildren(frag);
  }
  orig.dataset.flyinRows = String(groups.length);
  orig.style.setProperty('--flyin-stage-tilt', `${arch.stageTilt}deg`);
  orig.style.setProperty('--flyin-tilt-x', `${arch.tiltX}deg`);
  orig.style.setProperty('--flyin-tilt-y', `${arch.tiltY}deg`);
  orig.style.setProperty('--flyin-enter-x', `${arch.enterX}px`);
  orig.style.setProperty('--flyin-enter-rot', `${arch.enterRot}deg`);
  orig.dataset.flyinArchetype = arch.name;
  lineEl.dataset.flyinComposed = '1';
  return { rowCount: groups.length, archetype: arch.name };
}
