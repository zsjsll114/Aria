// Original Aria graphic halftone-ink print plates & kinetic film gates
// Designed to share the exact same angled Ben-Day halftone screen, stark monochrome ink,
// and single spot-color vocabulary as FocalCut's liquid-ink metaball & physics-drafting field.
// The input is capped at 38 glyphs per illustrated sheet. Read the
// last two onsets without keeping playback state between frames.
export function samplePlateStrikes(strikes, time, ages) {
  ages[0] = ages[1] = ages[2] = 2;
  if (!strikes) return;
  for (let i = strikes.length - 1; i >= 0; i--) {
    if (strikes[i] > time) {
      ages[2] = Math.min(2, strikes[i] - time);
      continue;
    }
    ages[0] = Math.min(2, time - strikes[i]);
    if (i > 0) ages[1] = Math.min(2, time - strikes[i - 1]);
    return;
  }
}

export const PRINT_GLSL = /* glsl */ `
uniform vec3 uPrint; // subject, elapsed seconds, phrase progress
uniform vec3 uStrikes; // ages of two ripples, then time to the next impact

float brushedDisc(vec2 p, float r, float px) {
  return 1.0 - smoothstep(r - px * 1.1, r + px * 1.1, length(p));
}

float ringLine(float r, float target, float halfW, float px) {
  return 1.0 - smoothstep(halfW - px * 0.8, halfW + px * 0.8, abs(r - target));
}

float hatch(float n, float width, float aa) {
  return 1.0 - smoothstep(width - aa, width + aa, abs(fract(n) - 0.5));
}

// Shared Ben-Day halftone dot screen locked to the shot's uHalftoneAngle & CSS pixel grid
float screenDot(vec2 uv, float density) {
  if (density <= 0.02) return 0.0;
  vec2 css = uv * uResolution;
  float ca = cos(uHalftoneAngle);
  float sa = sin(uHalftoneAngle);
  vec2 rot = vec2(css.x * ca - css.y * sa, css.x * sa + css.y * ca);
  float pitch = clamp(uResolution.x * .0042, 3.8, 5.2);
  vec2 g = rot / pitch;
  vec2 loc = fract(g) - .5;
  float fw = max(.06, .66 * length(fwidth(g)) * .7071);
  float rad = sqrt(clamp(density, 0.0, 1.0)) * .45;
  return (1.0 - smoothstep(rad - fw, rad + fw, length(loc))) * smoothstep(.03, .14, density);
}

// Optical film gates: abs(x) selects gate, sign(x) selects orientation;
// y is eased shot progress, z/w is the usable aperture.
uniform vec4 uFrame;

float penDistance(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / max(1e-6, dot(d, d)), 0., 1.));
}

vec3 exposeGate(vec3 paper, vec3 ink, vec2 uv, float tooth) {
  float kind = abs(uFrame.x);
  float side = sign(uFrame.x);
  float phase = uFrame.y;
  vec2 p = vec2(uv.x - .5, (uv.y - uFrame.z) / max(0.2, uFrame.w));
  float px = 1. / max(1.0, uResolution.y);
  bool isDark = paper.g < 0.5;
  vec3 spot = mix(uAccent, vec3(.84, .24, .15), .22);
  if (isDark) spot = mix(spot, vec3(.98, .90, .82), .16);

  if (kind < 1.5) {
    // 1. 12-blade Monochrome Optical Iris with angled halftone shadow vignette
    vec2 q = p * vec2(1.06, .88);
    float r = length(q);
    float stop = .462 + .018 * phase;
    if (r < stop - px * 2.0) return paper;
    float angle = atan(q.y, q.x);
    float leaf = fract((angle + side * (.16 * phase + .78 * r)) * 1.909859);
    vec3 bladeLo = isDark ? mix(paper, vec3(.14, .145, .165), .68) : mix(paper, ink, .09);
    vec3 bladeHi = isDark ? mix(paper, vec3(.22, .22, .25), .74) : mix(paper, ink, .18);
    vec3 color = mix(bladeLo, bladeHi, smoothstep(0.0, 1.0, leaf));
    float ht = screenDot(uv, smoothstep(stop, stop + .26, r) * (.32 + .24 * leaf));
    color = mix(color, mix(ink, paper, isDark ? .62 : .28), ht * .36);
    float seam = 1.0 - smoothstep(0.004, 0.014, min(leaf, 1.0 - leaf));
    color = mix(color, isDark ? vec3(.02, .02, .025) : mix(paper, ink, .36), seam * .78);
    color = mix(color, mix(paper, ink, .54), ringLine(r, stop, px * 1.1, px));
    color = mix(color, mix(paper, ink, .26), ringLine(r, stop + .036, px * 0.7, px));
    if (abs(r - (stop + .018)) < .0045 && fract(angle * 19.09859) < .07) {
      color = mix(color, spot, .78);
    }
    if (r < stop) color = paper;
    return color;
  }

  if (kind < 2.5) {
    // 2. Slim Dark 35mm Celluloid Film Gate
    float y = abs(p.y);
    float innerEdge = .404;
    if (y < innerEdge - px * 2.0) return paper;
    vec3 filmStock = isDark ? vec3(.026, .028, .034) : vec3(.082, .080, .076);
    vec3 holeFill = isDark ? vec3(.12, .124, .136) : mix(paper, vec3(.90, .87, .81), .65);
    vec3 frameRule = isDark ? vec3(.92, .89, .82) : vec3(.88, .84, .76);
    if (y < innerEdge) {
      return mix(paper, frameRule, ringLine(y, innerEdge, px * 0.85, px) * .45);
    }
    float x = uv.x * uResolution.x / max(1.0, uResolution.y) - side * phase * .12;
    vec2 slot = vec2(abs(fract(x * 12.5) - .5) - .145, (abs(y - .456) - .015) * 14.5);
    float hole = 1.0 - smoothstep(.075, .075 + px * 14.0, length(max(slot, vec2(0.))));
    vec3 color = filmStock;
    color = mix(color, frameRule, ringLine(y, innerEdge + .005, px * 0.7, px) * .36);
    if (abs(y - .420) < .0016 && fract(x * 4.0) < .045) {
      color = mix(color, spot, .60);
    }
    return mix(color, holeFill, hole * (isDark ? .62 : .82));
  }

  // 3. Graphic Halftone Bauhaus Folding Fan (straight architectural divider + crisp halftone folds)
  float u = p.x * side;
  float edge = .168;
  if (u < edge - px * 1.5) return paper;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  float size = clamp(aspect * .80, .42, .94);
  vec2 q = vec2((u - .172) * aspect, p.y * uFrame.w + .16 * size) / size;
  float radius = length(q);
  float angle = atan(q.y, q.x);
  float rib = fract((angle + .14 * phase) * 6.5);
  float cut = .472 + .024 * smoothstep(0.0, 0.5, min(rib, 1.0 - rib)) - .010 * phase;
  vec3 panelBg = isDark ? mix(paper, vec3(.11, .115, .135), .42) : mix(paper, ink, .03);
  vec3 color = panelBg;
  // Subtle halftone diagonal shadow inside right panel
  float panelHt = screenDot(uv, smoothstep(edge, edge + .28, u) * .18);
  color = mix(color, mix(paper, ink, .32), panelHt * .45);
  if (radius < cut && angle > -.54 && angle < 1.24) {
    vec3 foldA = isDark ? mix(vec3(.16, .165, .19), spot, .10) : mix(ink, paper, .10);
    vec3 foldB = isDark ? mix(spot, vec3(.16, .14, .14), .32) : mix(spot, paper, .08);
    if (rib < .5) {
      color = mix(foldA, paper, .08 * rib);
      float ribDot = screenDot(uv, (1.0 - radius / max(.1, cut)) * .45);
      color = mix(color, paper, ribDot * .24);
    } else {
      color = mix(foldB, paper, .10 * (rib - .5));
    }
    float crease = 1.0 - smoothstep(0.008, 0.022, min(rib, 1.0 - rib));
    color = mix(color, paper, crease * .65);
    color = mix(color, paper, ringLine(radius, .395, px * 1.1, px) * .56);
    if (radius < .098) {
      color = isDark ? vec3(.13, .13, .15) : vec3(.13, .125, .12);
      color = mix(color, vec3(.93, .89, .81), ringLine(radius, .098, px * 1.2, px) * .88);
      color = mix(color, spot, ringLine(radius, .064, px * 1.0, px) * .90);
    }
    if (radius < .020) color = vec3(.93, .89, .81);
  }
  if (abs(p.y) < .465) {
    float seamLine = 1.0 - smoothstep(0.0, px * 1.5, abs(u - edge));
    color = mix(color, mix(ink, spot, .32), seamLine * .68);
  }
  return color;
}

vec3 printPlate(vec3 paper, vec3 ink, vec2 uv, float tooth) {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  float px = 1.0 / max(1.0, uResolution.y);
  float t = uPrint.y;
  float progress = uPrint.z;
  float side = step(1.18, aspect);
  bool isDark = paper.g < 0.5;
  vec3 spot = mix(uAccent, vec3(.86, .24, .15), .38);
  if (isDark) spot = mix(spot, vec3(.98, .88, .78), .14);
  vec3 inkMid = mix(paper, ink, isDark ? .34 : .28);
  vec3 inkDeep = mix(paper, ink, isDark ? .54 : .78);
  vec3 printColor = paper;
  vec2 v = uv;

  if (uPrint.x == 1. || side < .5) {
    v.y = (v.y - uFrame.z) / max(0.2, uFrame.w) + .5;
  } else {
    v.y -= uFrame.z - .5;
  }

  if (uPrint.x < 1.5) {
    // Plate 1: Graphic Fluid Interference Waves & Halftone Horizon Sun (unboxed full-bleed)
    if (v.y > .45) return paper;
    vec2 q = vec2((v.x - .84) * aspect / max(0.2, uFrame.w), v.y - .18 - .042 * progress);
    float rSun = length(q);
    float sunHt = screenDot(uv, (1.0 - smoothstep(.11, .26, rSun)) * .48);
    printColor = mix(paper, spot, sunHt * .52);
    printColor = mix(printColor, spot, brushedDisc(q, .112, px) * .94);
    printColor = mix(printColor, ink, ringLine(rSun, .152, px * 0.85, px) * .42);
    float angle = v.x * 5.6 + t * .40;
    for (int i = 0; i < 3; i++) {
      float j = float(i);
      float ridge = .198 - .062 * j + (.028 + .016 * uAudio) * sin(angle + j * 1.6) + .020 * cos(angle * 1.5 - t * .30 + j);
      float d = ridge - v.y;
      float fillM = smoothstep(-px * 1.2, px * 1.2, d);
      if (fillM > 0.001) {
        float depth = clamp(d * 6.5, 0.0, 1.0);
        float ht = screenDot(uv, (1.0 - depth * .65) * (.58 - .14 * j));
        vec3 baseW = i == 0 ? paper : i == 1 ? mix(paper, inkMid, .36) : mix(paper, inkDeep, .55);
        vec3 dotW = i == 2 ? ink : mix(inkDeep, spot, i == 0 ? .18 : 0.0);
        vec3 waveCol = mix(baseW, dotW, ht * .78);
        printColor = mix(printColor, waveCol, fillM);
      }
      float crest = 1.0 - smoothstep(0.0, px * 1.6, abs(d));
      printColor = mix(printColor, i == 0 ? spot : ink, crest * .68);
    }
    return printColor;
  }

  // Sculptural Unboxed Side Compositions (bleeding organically into paper via halftone & vector arcs)
  vec2 p = vec2((v.x - .205) * aspect, v.y - .50);
  float scale = min(.94, aspect / 1.70);
  if (uPrint.x == 3. || uPrint.x == 5. || uPrint.x == 7.) p.x = (.795 - v.x) * aspect;
  if (uPrint.x > 9.5) scale *= .84;
  if (side < .5) {
    p = vec2((v.x - .5) * aspect / max(0.2, uFrame.w), v.y - .205);
    px /= max(0.2, uFrame.w);
    scale = min(.40, aspect * 1.10 / max(0.2, uFrame.w));
  }
  p /= max(0.1, scale);
  px /= max(0.1, scale);
  if (length(p) > .42) return paper;

  if (uPrint.x < 2.5) {
    // Plate 2: Topographic Ink Ridges & Solar Halftone Corona (unboxed avant-garde print)
    vec2 sun = p - vec2(.02, .10 + .05 * progress);
    float r = length(sun);
    float coronaHt = screenDot(uv, (1.0 - smoothstep(.14, .34, r)) * .52);
    printColor = mix(paper, spot, coronaHt * .52);
    printColor = mix(printColor, spot, brushedDisc(sun, .148, px) * .94);
    printColor = mix(printColor, ink, ringLine(r, .195, px * 0.85, px) * .45);
    float shore = -.115;
    float wMask = 1.0 - smoothstep(.24, .32, abs(p.x));
    if (p.y > shore && wMask > .01) {
      for (int i = 0; i < 3; i++) {
        float j = float(i);
        float x = p.x * 5.2 + 2.1 * j + progress * (.10 + .08 * j);
        float h = .12 - .070 * j - .092 * abs(sin(x + .65)) + .040 * (fcNoise(vec2(x * 1.8, j)) - .5);
        float mMask = smoothstep(-px * 1.2, px * 1.2, h - p.y) * wMask;
        float shade = screenDot(uv, clamp((h - p.y) * 5.0 + .15, 0.0, 1.0) * (.45 + .22 * j));
        vec3 ridgeCol = i == 2 ? mix(inkDeep, ink, .45) : mix(paper, ink, shade * (.55 + .2 * j));
        printColor = mix(printColor, ridgeCol, mMask);
        printColor = mix(printColor, ink, (1.0 - smoothstep(0.0, px * 1.5, abs(h - p.y))) * wMask * .65);
      }
    } else if (p.y <= shore && p.y > -.34 && wMask > .01) {
      float fade = smoothstep(-.34, shore, p.y) * wMask;
      float htRef = screenDot(uv, fade * .48);
      vec3 rCol = abs(p.x - .02) < .075 * fade ? spot : ink;
      printColor = mix(printColor, rCol, htRef * .68);
    }
    printColor = mix(printColor, ink, (1.0 - smoothstep(0.0, px * 1.3, abs(p.y - shore))) * wMask * .62);
    return printColor;
  }

  if (uPrint.x < 3.5) {
    // Plate 3: Graphic Acoustic Disc with Halftone Shadow Crescent & Phase Axis
    float r = length(p);
    float a = atan(p.y, p.x) - t * .68;
    // Outer halftone acoustic aura
    float auraHt = screenDot(uv, (1.0 - smoothstep(.28, .38, r)) * smoothstep(.26, .31, r) * .56);
    printColor = mix(paper, ink, auraHt * .48);
    vec3 vinyl = isDark ? vec3(.14, .145, .165) : vec3(.10, .10, .11);
    float glint = pow(abs(sin(a + .42)), 8.0);
    vec3 rimCol = mix(vinyl, vec3(.95, .92, .85), .06 + .16 * glint);
    float groove = hatch(r * 130.0, .09, px * 85.0);
    rimCol = mix(rimCol, isDark ? vec3(.28, .29, .32) : vec3(.24, .24, .26), groove * .38);
    // Bold diagonal halftone crescent across half the record
    float cresHt = screenDot(uv, smoothstep(-.05, .24, p.x * .7 + p.y * .7) * .52);
    rimCol = mix(rimCol, vec3(.95, .92, .85), cresHt * .16);
    printColor = mix(printColor, rimCol, brushedDisc(p, .302, px));
    printColor = mix(printColor, ink, ringLine(r, .338, px * 0.8, px) * .36);
    // Piercing vermilion core
    printColor = mix(printColor, spot, brushedDisc(p, .108, px));
    printColor = mix(printColor, paper, ringLine(r, .090, px * 0.9, px) * .68);
    printColor = mix(printColor, paper, brushedDisc(p, .016, px));
    if (r > .044 && r < .070 && cos(a) > .55) printColor = mix(printColor, vinyl, .78);
    // Radial vector needle
    vec2 tip = vec2(cos(.58), sin(.58)) * .345;
    printColor = mix(printColor, spot, (1.0 - smoothstep(0.0, px * 1.4, penDistance(p, tip * .32, tip))) * .78);
    return printColor;
  }

  if (uPrint.x < 4.5) {
    // Plate 4: Constructivist Halftone Monoliths & Lunar Reticle (unboxed avant-garde silhouette)
    float radMask = 1.0 - smoothstep(.30, .37, length(p));
    // Sweeping angled halftone twilight mist
    float mistHt = screenDot(uv, radMask * smoothstep(-.28, .22, p.y) * .46);
    printColor = mix(paper, inkMid, mistHt * .72);
    // Bold vermilion lunar disc + fine orbital crosshair
    vec2 moonP = p - vec2(.10, .14);
    printColor = mix(printColor, spot, brushedDisc(moonP, .068, px) * .95);
    printColor = mix(printColor, ink, ringLine(length(moonP), .098, px * 0.85, px) * .48);
    float waterY = -.115;
    float wMask = 1.0 - smoothstep(.23, .30, abs(p.x));
    float yEff = p.y < waterY ? (2.0 * waterY - p.y) : p.y;
    if (wMask > .01) {
      for (int i = 0; i < 2; i++) {
        float j = float(i);
        float cols = i == 0 ? 10.0 : 6.5;
        float x = (p.x + .28 + progress * (.018 + .035 * j)) * cols;
        float id = floor(x);
        float fx = fract(x);
        float h = .02 + fcHash21(vec2(id, 7.0 + j * 13.0)) * (.21 - .04 * j) - .06 * j;
        if (yEff < h && fx > .12 && fx < .92) {
          vec3 bldg = i == 0 ? mix(paper, ink, .48) : ink;
          if (i == 0) {
            float bHt = screenDot(uv, .55);
            bldg = mix(paper, ink, .24 + .52 * bHt);
          }
          if (i == 1 && yEff < h - .024 && yEff > waterY + .018) {
            float wy = fract((h - yEff) * 22.0);
            float wx = fract((fx - .12) / .80 * 3.0);
            float rowId = floor((h - yEff) * 22.0);
            float lit = fcHash21(vec2(id * 5.0 + floor((fx - .12) * 3.75), rowId * 3.0));
            if (lit > .76 && wx > .28 && wx < .72 && wy > .36 && wy < .66) {
              bldg = lit > .91 ? spot : paper;
            }
          }
          printColor = mix(printColor, bldg, wMask);
        }
      }
      if (p.y < waterY) {
        float fade = smoothstep(-.32, waterY, p.y) * wMask;
        float rHt = screenDot(uv, fade * .54);
        printColor = mix(paper, printColor, rHt * .82 * step(-.32, p.y));
      }
      printColor = mix(printColor, spot, (1.0 - smoothstep(0.0, px * 1.6, abs(p.y - waterY))) * wMask * .88);
    }
    return printColor;
  }

  if (uPrint.x < 5.5) {
    // Plate 5: Kinetic Lissajous Harmonic Field & Halftone Crescent Ring
    float a = atan(p.y, p.x);
    float r = length(p);
    float phase = t * .48;
    // Angled halftone harmonic band
    float bandD = (1.0 - smoothstep(.02, .11, abs(r - .225))) * smoothstep(-.2, .8, sin(a * 2.0 + phase));
    printColor = mix(paper, ink, screenDot(uv, bandD * .58) * .56);
    float envA = .205 + .048 * sin(a * 5.0 + phase) + .024 * cos(a * 3.0 - phase);
    float envB = .185 + .042 * sin(a * 7.0 - phase) + .016 * uAudio;
    float n = (r - envA) * 58.0;
    float m = (r - envB) * 54.0;
    float fineA = hatch(n, .085, px * 48.0) * (1.0 - smoothstep(3.0, 3.6, abs(n)));
    float fineB = hatch(m, .095, px * 48.0) * (1.0 - smoothstep(3.0, 3.6, abs(m)));
    printColor = mix(printColor, ink, fineA * .78);
    printColor = mix(printColor, spot, fineB * .82);
    printColor = mix(printColor, ink, ringLine(r, .308, px * 0.9, px) * .56);
    printColor = mix(printColor, ink, ringLine(r, .056, px * 0.9, px) * .62);
    vec2 orb = vec2(cos(phase), sin(phase)) * .308;
    printColor = mix(printColor, spot, brushedDisc(p - orb, .018, px));
    printColor = mix(printColor, spot, brushedDisc(p, .020 + .007 * uAudio, px));
    return printColor;
  }

  if (uPrint.x < 6.5) {
    // Plate 6: Celestial Syzygy Eclipse with Sweeping Halftone Umbra
    float r = length(p);
    float a = atan(p.y, p.x);
    float phase = .42 + progress * .78;
    // Halftone umbra shadow disc (tight, graphic corona with clean edge)
    vec2 umbraP = p - vec2(-.025, -.025);
    float umbraHt = screenDot(uv, (1.0 - smoothstep(.18, .31, length(umbraP))) * smoothstep(.13, .20, length(umbraP)) * .64);
    printColor = mix(paper, ink, umbraHt * .56);
    // Fine engraved orbital rings & meridian ticks
    printColor = mix(printColor, ink, ringLine(r, .295, px * 1.0, px) * .62);
    printColor = mix(printColor, ink, ringLine(r, .225, px * 0.85, px) * .42);
    if (r > .225 && r < .248 && fract(a * 11.459) < .10) printColor = mix(printColor, ink, .66);
    // High-contrast stark eclipse crescent
    float lunar = brushedDisc(p, .178, px);
    vec2 shadow = p - vec2(.072 - .038 * progress, .046);
    vec3 moon = spot;
    moon = mix(moon, paper, brushedDisc(shadow, .148, px));
    printColor = mix(printColor, moon, lunar);
    printColor = mix(printColor, ink, ringLine(r, .178, px * 1.2, px) * .76);
    vec2 orb = vec2(cos(phase), sin(phase)) * .295;
    printColor = mix(printColor, spot, brushedDisc(p - orb, .022, px));
    return printColor;
  }

  if (uPrint.x < 7.5) {
    // Plate 7: Ballistic Origami Glider & Halftone Wind Cone
    p.x = -p.x;
    vec2 post = p - vec2(.06, .09);
    float r = length(post);
    float postHt = screenDot(uv, (1.0 - smoothstep(.10, .24, r)) * .52);
    printColor = mix(paper, spot, postHt * .58);
    printColor = mix(printColor, spot, brushedDisc(post, .112, px) * .92);
    printColor = mix(printColor, ink, ringLine(r, .148, px * 0.9, px) * .54);
    printColor = mix(printColor, ink, ringLine(r, .168, px * 0.75, px) * .32);
    vec2 tail = p - vec2(-.13, -.12);
    if (tail.y < -.01 && abs(length(tail) - .128) < px * 1.8 && fract(atan(tail.y, tail.x) * 6.0) < .48) {
      printColor = mix(printColor, ink, .72);
    }
    vec2 q = p - vec2(-.042 + .055 * progress, -.038 + .046 * progress);
    float s = .215 - q.x;
    if (s > 0. && s < .44 && q.y < .13 - .213 * s && q.y > .13 - .846 * s) {
      float slope = (.13 - q.y) / s;
      if (slope < .46) printColor = paper;
      else if (slope < .56) printColor = mix(paper, ink, screenDot(uv, .62) * .85);
      else printColor = ink;
      if (slope > .56 && s > .325) printColor = paper;
      if (slope > .46 && slope < .56 && s > .345) printColor = paper;
    }
    vec2 nose = vec2(.215, .13);
    float edge = min(penDistance(q, nose, vec2(-.225, .036)), penDistance(q, nose, vec2(-.118, -.148)));
    edge = min(edge, penDistance(q, nose, vec2(-.136, -.032)));
    edge = min(edge, penDistance(q, vec2(-.225, .036), vec2(-.136, -.032)));
    printColor = mix(printColor, ink, (1.0 - smoothstep(0.0, px * 1.6, edge)) * .88);
    return printColor;
  }

  if (uPrint.x > 8.5 && uPrint.x < 9.5) {
    // Rain study. A slanted screen of scratches, one hanging ink drop,
    // then the two most recent syllables expanding across the same pool.
    vec2 q = p - vec2(0., -.145);
    float rim = length(q * vec2(1., 3.9));
    float envelope = 1. - smoothstep(.26, .36, length(p));
    float lane = (p.x - p.y * .28) * 32.;
    float k = fcHash21(vec2(floor(lane), 2.));
    float streak = fract((p.y + .24 * t) * (1.75 + k) + k * 7.);
    float shafts = hatch(lane, .038, px * 22.) * smoothstep(.28, .76, streak);
    shafts *= envelope * smoothstep(-.12, .08, p.y);
    printColor = mix(paper, ink, shafts * (.36 + k * .46));
    float pool = (1. - smoothstep(.27, .34, rim)) * .68;
    printColor = mix(printColor, ink, screenDot(uv, pool) * .72);
    for (int i = 0; i < 2; i++) {
      float age = uStrikes[i];
      float r = .022 + age * .316;
      float ring = ringLine(rim, r, .005, px * 2.);
      float echo = ringLine(rim, r * .75, .002, px * 2.);
      printColor = mix(printColor, i == 0 ? spot : ink,
        (max(ring, .52 * echo)) * (1. - smoothstep(.46, .98, age)));
    }
    float fall = 1. - smoothstep(.0, .32, uStrikes.z);
    float centre = .086 + .024 * sin(t * 1.12);
    vec2 d = p - vec2(0., centre - .023 * sin(fall * 3.14159));
    float dist = length(vec2(d.x * (1. + 4. * max(d.y, 0.)), d.y * .85));
    float neck = penDistance(d, vec2(0., .028), vec2(0., .192));
    float field = exp(-dist * dist * 147.) + .59 * exp(-neck * neck * 1350.) * (1. - smoothstep(.06, .2, d.y));
    // A satellite separates from the ink neck and reaches the surface
    // on the syllable. A long silence leaves the parent drop suspended.
    vec2 bead = p - vec2(0., mix(centre - .048, -.145, fall * fall));
    bead.y *= .76 + .24 * fall;
    field += exp(-dot(bead, bead) * 1190.);
    printColor = mix(printColor, spot, smoothstep(.46 - px * 6., .46 + px * 6., field));
    float highlight = penDistance(d, vec2(-.046, .005), vec2(-.036, .036));
    printColor = mix(printColor, paper, 1. - smoothstep(.002, .002 + px * 1.6, highlight));
    printColor = mix(printColor, ink, brushedDisc(d - vec2(0., .212), .012, px));
    printColor = mix(printColor, spot, brushedDisc(vec2(q.x, q.y * 3.), .077, px));
    return printColor;
  }

  if (uPrint.x > 9.5) {
    // Pulse study. Two fixed registration pins and a fan of standing
    // waves, excited by the sung phrase, with an independent slow phase.
    float amp = .0;
    for (int i = 0; i < 2; i++) {
      float age = uStrikes[i];
      amp += smoothstep(.0, .07, age) * exp(-age * 4.);
    }
    float aperture = 1. - smoothstep(.30, .35, abs(p.x));
    float env = (.156 + .066 * amp) * (1. - smoothstep(.0, .333, abs(p.x)));
    float cloud = 1. - smoothstep(.16, .28, length(p - vec2(.0, .054)));
    printColor = mix(paper, spot, screenDot(uv, cloud * .54) * .58);
    float base = penDistance(p, vec2(-.337, 0.), vec2(.337, 0.));
    printColor = mix(printColor, ink, (1. - smoothstep(.0, px * 1.25, base)) * .6);
    for (int j = -7; j <= 7; j++) {
      float f = float(j) / 7.;
      float a = 22. * p.x + f * 1.4 + sin(t * .92) * .48;
      float y = env * (sin(a) + .25 * sin(2. * a + t * .61));
      float d = abs(p.y - y) / length(vec2(1., env * 22. * (cos(a) + .5 * cos(2. * a + t * .61))));
      float pen = 1. - smoothstep(.0, px * 1.45 + (j == 0 ? .003 : .0), d);
      pen *= 1. - smoothstep(.3, .33, abs(p.x));
      printColor = mix(printColor, j == 0 ? spot : ink, pen * aperture * (j == 0 ? 1. : .74));
    }
    vec2 pin = vec2(abs(p.x) - .31, p.y);
    printColor = mix(printColor, spot, brushedDisc(pin, .017, px));
    printColor = mix(printColor, ink, ringLine(length(pin), .035 + .014 * amp, px * .67, px));
    return printColor;
  }

  // Plate 8: Kinetic Horology Escapement Dial with Animated Halftone Sweep Sector
  float r = length(p);
  float angle = atan(p.y, p.x);
  float ticks = angle * 9.549297;
  // Animated halftone sweep wedge trailing the second hand
  float secAng = 1.570796 - t * .61;
  float relA = fract((secAng - angle) / 6.2831853);
  float sweepMask = (1.0 - smoothstep(.0, .30, relA)) * brushedDisc(p, .298, px);
  float sweepHt = screenDot(uv, sweepMask * .66);
  printColor = mix(paper, mix(ink, spot, .36), sweepHt * .72);
  printColor = mix(printColor, ink, ringLine(r, .326, px * 1.5, px) * .90);
  printColor = mix(printColor, ink, ringLine(r, .302, px * 0.9, px) * .54);
  printColor = mix(printColor, ink, ringLine(r, .240, px * 0.8, px) * .36);
  if (r > .262 && r < .292 && fract(ticks) < .10) printColor = mix(printColor, ink, .82);
  if (r > .244 && r < .294 && fract(ticks * .2) < .055) printColor = mix(printColor, spot, .96);
  vec2 sub = p + vec2(.078, .068);
  printColor = mix(printColor, ink, ringLine(length(sub), .076, px * 0.95, px) * .64);
  float hand = .92 + .52 * progress;
  float minute = -2.36 + .76 * progress;
  vec2 pivot = vec2(0., 0.);
  float hMask = 1.0 - smoothstep(.009, .009 + px * 1.5, penDistance(p, pivot, vec2(sin(hand), cos(hand)) * .152));
  float mMask = 1.0 - smoothstep(.006, .006 + px * 1.4, penDistance(p, pivot, vec2(sin(minute), cos(minute)) * .230));
  printColor = mix(printColor, ink, max(hMask, mMask));
  vec2 sec = vec2(sin(t * .61), cos(t * .61));
  float sMask = 1.0 - smoothstep(.0026, .0026 + px * 1.2, penDistance(p, -sec * .065, sec * .275));
  printColor = mix(printColor, spot, max(sMask, brushedDisc(p, .020, px)));
  printColor = mix(printColor, paper, brushedDisc(p, .008, px));
  return printColor;
}
`;
