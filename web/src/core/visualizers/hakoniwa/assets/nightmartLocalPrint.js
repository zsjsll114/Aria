/* 桂叶路 17 号的地址牌、闭店告示与街角早餐纸。原创，不映射真实店家。 */
import { PrintSheet } from './nightmartPrint.js';

export const district = {
    lane: [0, 0, 551, 151], gate: [555, 0, 469, 151], shutter: [0, 155, 680, 187],
    bread: [0, 346, 306, 326], service: [310, 346, 285, 326], window: [599, 346, 425, 326],
    noodles: [0, 676, 512, 348], wings: [516, 676, 508, 348], curb: [684, 155, 340, 186],
};

function paint(ctx) {
    ctx.fillStyle = '#434a45';
    ctx.fillRect(0, 0, 1024, 1024);
    function background(area, color, line) {
        const [x, y, w, h] = area;
        ctx.fillStyle = line;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = color;
        ctx.fillRect(x + 7, y + 7, w - 14, h - 14);
    }
    function face(value, x, y, size, tint, width, weight = 700) {
        ctx.font = weight + ' ' + size + 'px "Segoe UI","Microsoft YaHei",sans-serif';
        ctx.fillStyle = tint;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(value, x, y, width);
    }
    background(district.lane, '#193947', '#939b91');
    face('桂叶路', 169, 63, 69, '#f1e2bd', 247);
    face('GUIYE RD.', 173, 115, 25, '#a9b7b0', 238);
    face('17', 433, 76, 94, '#efddaa', 118);
    background(district.gate, '#595e59', '#ad9e80');
    face('17 号  ·  单元入口', 789, 71, 49, '#efdfbb', 400);
    face('RESIDENTS', 789, 113, 20, '#d8c3a4', 310);
    background(district.shutter, '#544340', '#777876');
    face('桂 叶 修 理', 339, 237, 83, '#c1b4a0', 581);
    face('钥匙    /    修车    /    家电', 339, 296, 26, '#bca896', 560);
    background(district.curb, '#7c785a', '#a1936c');
    face('装 卸', 853, 224, 72, '#edd6aa', 280);
    face('KEEP CLEAR', 853, 301, 27, '#edd6aa', 236);
    background(district.bread, '#edc795', '#965538');
    face('现烤', 152, 433, 86, '#773c2c', 249);
    face('面 包', 153, 527, 62, '#773c2c', 264);
    face('6:00 AM', 153, 615, 34, '#53443b', 246);
    background(district.service, '#efdfba', '#547668');
    face('24 小时', 451, 434, 60, '#2c5649', 253);
    face('热水  ·  充电', 451, 534, 31, '#3e5647', 232);
    face('HOT WATER', 452, 609, 23, '#884f37', 225);
    background(district.window, '#ede0a7', '#a74c32');
    face('热 食 现 做', 811, 414, 52, '#8e4133', 368);
    face('卤蛋 · 饭团 · 汤', 812, 486, 31, '#2b5b4b', 366);
    face('3.50 起', 814, 577, 86, '#b14732', 353);
    face('适合雨天带走', 814, 634, 21, '#534d37', 306);
    background(district.noodles, '#d25c39', '#9d442e');
    face('汤 面', 252, 834, 122, '#ffe0ac', 394);
    face('鲜香菌菇', 253, 942, 52, '#ffe5b9', 348);
    background(district.wings, '#ece1bc', '#5b8571');
    face('饭 团', 766, 823, 116, '#304e42', 395);
    face('ROASTED SEAWEED', 768, 951, 35, '#496857', 410);
}

export function makeDistrictPrint() {
    const sheet = new PrintSheet();
    return { sheet, finish: root => sheet.finish(root, paint, 'civic_signs') };
}
