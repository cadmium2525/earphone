/*
 * イヤホンの種類。見た目だけでなく、ケーブルの摩擦・かたさもちがう。
 * 解く場面で「いちばん上のランク」をとるたびに、新しいイヤホンが使えるようになる。
 *
 *   phys.friction  ケーブル同士の摩擦（大きいほど、結び目がきゅっと締まって抜けにくい）
 *   phys.stick     これより遅いずれは止める
 *   phys.floor     カバンの布との摩擦
 *   phys.bend      曲げのかたさ（大きいほど、まっすぐに戻ろうとする）
 *   phys.stretch   長さを保つ強さ（1 未満なら、引っぱると少し伸びる：カールコード）
 */
export const EARPHONES = [
  {
    id: 'std', name: 'しろ', desc: 'ふつうの有線イヤホン。',
    unlock: null,
    phys: { friction: 0.25, stick: 1.2, floor: 0.2, bend: 0.06, stretch: 1 },
    look: { color: '#f7f7f4', roughness: 0.38 },
  },
  {
    id: 'black', name: 'くろ', desc: '黒いイヤホン。中身はしろと同じ。',
    unlock: 'C',
    phys: { friction: 0.25, stick: 1.2, floor: 0.2, bend: 0.06, stretch: 1 },
    look: { color: '#2b2e35', roughness: 0.42 },
  },
  {
    id: 'cloth', name: '布巻き', desc: '布でくるんだケーブル。ざらざらで、結び目が締まると抜けにくい。',
    unlock: 'B',
    phys: { friction: 0.42, stick: 2.0, floor: 0.3, bend: 0.08, stretch: 1 },
    look: { color: '#c8553d', roughness: 0.95, weave: '#7a2a1f', thick: 1.18, bud: '#34363d' },
  },
  {
    id: 'flat', name: 'きしめん', desc: '平たいケーブル。つるっとして、からまりにくい。',
    unlock: 'A',
    phys: { friction: 0.12, stick: 0.6, floor: 0.16, bend: 0.15, stretch: 1 },
    look: { color: '#7fc8ff', roughness: 0.3, flat: true, bud: '#f7f7f4' },
  },
  {
    id: 'curl', name: 'カール', desc: 'くるくるのカールコード。のびて、ふにゃふにゃで、ひっかかる。',
    unlock: 'S',
    phys: { friction: 0.34, stick: 1.6, floor: 0.22, bend: 0.025, stretch: 0.55 },
    look: { color: '#ff9ec4', roughness: 0.35, curl: true, bud: '#f7f7f4' },
  },
  {
    id: 'gold', name: 'ゴールド', desc: '金ぴか。ワイヤレスを買わせた者だけが持てる。',
    unlock: 'SSS',
    phys: { friction: 0.25, stick: 1.2, floor: 0.2, bend: 0.06, stretch: 1 },
    look: { color: '#f0c247', roughness: 0.3, metalness: 0.6 },
  },
];

export function earphone(id) {
  return EARPHONES.find((e) => e.id === id) || EARPHONES[0];
}

export function earphoneIndex(id) {
  return Math.max(0, EARPHONES.findIndex((e) => e.id === id));
}
