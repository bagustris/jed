// Components of the kanji whose KanjiVG file leaves strokes outside every named
// group (右 is 口 plus two loose strokes), so that the file alone can't say what
// the kanji is made of. Split by shape, not by origin; copied from the HAND table
// in kanji-drill's scripts/build-kanji-parts.py. See kanjiComponentParts() in
// app.js for all other kanji.
// Works in browser (window.Components) and Node (require, for tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Components = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // kanji:component + its stroke numbers, in writing order. Every stroke of the
  // kanji belongs to exactly one component (js/__tests__/components-test.js).
  const SPLITS = new Map(`
円:冂1-2 丨3 一4
右:ナ1-2 口3-5
左:ナ1-2 工3-5
有:ナ1-2 月3-6
布:ナ1-2 巾3-5
先:丿1 土2-4 儿5-6
年:丿1 干2-3,6 丨4 一5
本:木1-4 一5
末:一1 木2-5
未:一1 木2-5
来:一1 米2-7
夫:一1 大2-4
楽:白1-5 冫6-9 木10-13
塁:田1-5 冫6-9 土10-12
率:玄1-5 冫6-9 十10-11
渋:氵1-3 止4-7 冫8-11
摂:扌1-3 耳4-9 冫10-13
兆:儿1,4 冫2-3,5-6
戸:一1 尸2-4
声:士1-3 尸4-7
眉:尸1-4 目5-9
今:人1-2 一3 フ4
前:䒑1-3 月4-7 刂8-9
直:十1-2 目3-7 乚8
県:目1-5 乚6 小7-9
断:米1-6 乚7 斤8-11
継:糸1-6 米7-12 乚13
電:雨1-8 日9-12 乚13
竜:立1-5 日6-9 乚10
南:十1-2 冂3-4 丷5-6 干7-9
半:丷1-2 二3-4 丨5
平:一1 丷2-3 十4-5
北:匕1-3 匕4-5
万:一1 勹2-3
夜:亠1-2 亻3-4 夕5-7 丶8
央:冂1-2 大3-5
寒:宀1-3 井4-7 一8 八9-10 冫11-12
塞:宀1-3 井4-7 一8 八9-10 土11-13
具:目1-5 一6 八7-8
号:口1-3 丂4-5
汚:氵1-3 一4 丂5-6
祭:月1-4 又5-6 示7-11
事:一1 口2-4 ⺕5-7 亅8
乗:丿1 一2 艹3-5 木6-9
垂:丿1 一2 艹3-5 土6-8
世:廿1-4 乚5
昔:龷1-4 日5-8
共:龷1-4 八5-6
散:龷1-4 月5-8 攵9-12
展:尸1-3 廾4-6 衣7-10
畏:田1-5 衣6-9
旅:方1-4 𠂉5-6 从7-10
衆:血1-6 乑7-12
以:レ1-2 丶3 人4-5
印:丿1 丨2 二3-4 卩5-6
岡:冂1-2 䒑3-5 山6-8
官:宀1-3 㠯4-8
師:𠂤1-6 一7 巾8-10
帥:𠂤1-6 巾7-9
遣:中1-4 一5 㠯6-10 ⻌11-13
貴:中1-4 一5 貝6-12
観:𠂉1-2 一3 隹4-11 見12-18
権:木1-4 𠂉5-6 一7 隹8-15
勧:𠂉1-2 一3 隹4-11 力12-13
歓:𠂉1-2 一3 隹4-11 欠12-15
求:一1 氺2-6 丶7
挙:⺍1-3 一4 八5-6 手7-10
誉:⺍1-3 一4 八5-6 言7-13
候:亻1-2 丨3 ユ4-5 矢6-10
侯:亻1-2 ユ3-4 矢5-9
司:㇆1 一2 口3-5
倉:人1-2 戸3-5,7 一6 口8-10
隊:⻖1-3 丷4-5 豕6-12
遂:丷1-2 豕3-9 ⻌10-12
不:一1 丿2 丨3 丶4
民:乛1 氏2-5
無:𠂉1-2 一3 卌4-7 一8 灬9-12
舞:𠂉1-2 一3 卌4-7 一8 舛9-15
良:丶1 艮2-7
益:䒑1-3 八4-5 皿6-10
喜:吉1-6 䒑7-9 口10-12
善:羊1-6 䒑7-9 口10-12
興:𦥑1-4,11-13 同5-10 一14 八15-16
妻:一1 ⺕2-4 丨5 女6-8
象:𠂊1-2 冂3-4 丨5 豕6-12
免:𠂊1-2 口3-4,6 丨5 儿7-8
余:人1-2 二3-4 小5-7
在:一1 亻2-3 土4-6
存:一1 亻2-3 子4-6
我:手1,3-4 戈2,5-7
憲:宀1-3 龶4-7 罒8-12 心13-16
后:厂1-2 一3 口4-6
収:丩1-2 又3-4
従:彳1-3 丷4-5 疋6-10
専:一1 由2-6 寸7-9
恵:一1 由2-6 心7-10
段:丿1 丨2 三3-5 殳6-9
覧:臣1-7 𠂉8-9 一10 見11-17
監:臣1-7 𠂉8-9 一10 皿11-15
丹:冂1-2 丶3 一4
乞:𠂉1-2 乙3
亜:二1,7 口2-4 丨5 丨6
僅:亻1-2 廿3-6 口7-9 王10-13
兼:䒑1-3 ⺕4-6 丨7 丨8 八9-10
呉:口1-3 乚4 一5 八6-7
唐:广1-3 ⺕4-6 丨7 口8-10
奉:𡗗1-5 二6-7 丨8
寡:宀1-3 一4 自5-10 分11-14
帝:亠1-2 丷3-4 冖5-6 巾7-9
幻:幺1-3 ㇆4
慶:鹿1-8 心9-12 夂13-15
薦:艹1-3 廌4-16
抑:扌1-3 卬4-7
拳:丷1-2 二3-4 人5-6 手7-10
敢:丅1-2 耳3-8 攵9-12
斉:文1-4 丿5 二6-7 丨8
曹:一1 曲2-7 日8-11
為:丶1 勹2-5 灬6-9
獣:⺍1-3 田4-8 一9 口10-12 犬13-16
粛:聿1-4 米5-9 丿10 丨11
繭:艹1-3 冂4-5 丨6 糸7-12 虫13-18
膝:月1-4 木5-8 人9-10 氺11-15
華:艹1-3 一4 廾5-7 二8-9 丨10
虐:虍1-6 ⺕7-9
衰:衣1-2,7-10 口3-4,6 一5
賓:宀1-3 一4 少5-8 貝9-15
那:刀1,4 二2-3 ⻏5-7
麗:丽1-8 鹿9-19
表:土1-3 衣4-8
挿:扌1-3 千4-5,10 日6-9
斗:丶1 丶2 十3-4
至:一1 厶2-3 土4-6
行:彳1-3 亍4-6
食:人1-2 良3-9
里:田1-5 土6-7
谷:八1-2 人3-4 口5-7
風:几1-2 丿3 虫4-9
随:⻖1-3 有4-9 ⻌10-12
`.trim().split('\n').map((line) => line.split(':')));

  // '1-3,6' -> [1, 2, 3, 6]
  function strokeNumbers(spec) {
    return spec.split(',').flatMap((range) => {
      const [first, last = first] = range.split('-').map(Number);
      return Array.from({ length: last - first + 1 }, (_, i) => first + i);
    });
  }

  // [{label, strokes: [1-based stroke numbers]}], or null if not listed here.
  function splitOf(char) {
    if (!SPLITS.has(char)) return null;
    return SPLITS.get(char).split(' ').map((part) => {
      const [, label, spec] = part.match(/^(\D+)([\d,-]+)$/);
      return { label, strokes: strokeNumbers(spec) };
    });
  }

  return { splitOf, listed: () => [...SPLITS.keys()] };
});
