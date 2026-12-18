// 무기 · 스토리 · 계급 데이터

// rpm: 분당 발사수, dmg: 몸통 피해, head: 헤드샷 배율, range: 유효사거리(m)
// recoil: 반동(도), spread: 탄퍼짐(도), ads: 정조준 배율, scope: 스코프 사용
export const WEAPONS = {
  m4:   { name: 'M4A1', cls: '돌격소총', slot: 1, sfx: 'rifle', model: 'rifle', rpm: 800, dmg: 30, head: 2.2, range: 45, mag: 30, reserve: 180,
          reload: 2.2, recoil: 0.55, spread: 1.1, ads: 1.6, modes: ['AUTO', 'SEMI'], unlock: 0 },
  ak:   { name: 'AK-47', cls: '돌격소총', slot: 1, sfx: 'ak', model: 'ak', rpm: 600, dmg: 38, head: 2.2, range: 50, mag: 30, reserve: 150,
          reload: 2.5, recoil: 0.95, spread: 1.4, ads: 1.6, modes: ['AUTO', 'SEMI'], unlock: 0 },
  mp5:  { name: 'MP5', cls: '기관단총', slot: 1, sfx: 'smg', model: 'smg', rpm: 900, dmg: 22, head: 2, range: 25, mag: 30, reserve: 210,
          reload: 1.9, recoil: 0.35, spread: 1.6, ads: 1.4, modes: ['AUTO', 'SEMI'], unlock: 1 },
  m870: { name: 'M870', cls: '산탄총', slot: 1, sfx: 'shotgun', model: 'shotgun', rpm: 70, dmg: 15, pellets: 9, head: 1.5, range: 12, mag: 7, reserve: 42,
          reload: 0.5, perShell: true, recoil: 3.2, spread: 5, ads: 1.3, modes: ['PUMP'], unlock: 1 },
  l115: { name: 'L115 저격소총', cls: '저격소총', slot: 1, sfx: 'sniper', model: 'sniper', rpm: 42, dmg: 110, head: 3, range: 150, mag: 5, reserve: 30,
          reload: 3.2, recoil: 4.5, spread: 6, adsSpread: 0, ads: 4, scope: true, modes: ['BOLT'], unlock: 2 },
  m249: { name: 'M249', cls: '경기관총', slot: 1, sfx: 'lmg', model: 'lmg', rpm: 750, dmg: 32, head: 2, range: 50, mag: 100, reserve: 200,
          reload: 4.6, recoil: 0.7, spread: 2, ads: 1.5, modes: ['AUTO'], unlock: 3 },
  p226: { name: 'P226', cls: '권총', slot: 2, sfx: 'pistol', model: 'pistol', rpm: 400, dmg: 28, head: 2, range: 20, mag: 15, reserve: 75,
          reload: 1.5, recoil: 1.2, spread: 1.2, ads: 1.25, modes: ['SEMI'], unlock: 0 },
  deag: { name: '데저트 이글', cls: '권총', slot: 2, sfx: 'sniper', model: 'deagle', rpm: 180, dmg: 58, head: 2.2, range: 30, mag: 7, reserve: 35,
          reload: 1.9, recoil: 3.4, spread: 1.6, ads: 1.3, modes: ['SEMI'], unlock: 2 },
};

export const RANKS = ['이병', '일병', '상병', '병장', '하사', '중사', '상사', '원사', '소위', '중위', '대위', '소령', '중령', '대령', '준장', '소장', '중장', '대장'];
export const rankOf = xp => RANKS[Math.min(RANKS.length - 1, Math.floor(Math.sqrt(xp / 400)))];

// 적 유형: hp, 장갑, 속도, 명중률, 피해, 연사
export const ENEMY = {
  dummy:   { hp: 60,  speed: 0,   acc: 0,    dmg: 0,  burst: 0, model: 'target' },
  trainee: { hp: 60,  speed: 1.1, acc: 0.12, dmg: 3,  burst: 2, model: 'soldier', gun: 'rifle' },
  grunt:   { hp: 100, speed: 1.6, acc: 0.2,  dmg: 7,  burst: 3, model: 'soldier', gun: 'rifle' },
  rusher:  { hp: 80,  speed: 3.2, acc: 0.25, dmg: 9,  burst: 4, model: 'soldier', gun: 'smg', range: 6 },
  marksman:{ hp: 90,  speed: 0.8, acc: 0.32, dmg: 18, burst: 1, model: 'soldier', gun: 'sniper', hold: true },
  drone:   { hp: 45,  speed: 4.2, acc: 0.18, dmg: 5,  burst: 3, model: 'drone', gun: 'smg', fly: true },
  kamikaze:{ hp: 30,  speed: 6,   acc: 0,    dmg: 28, burst: 0, model: 'drone', fly: true, kamikaze: true },
  heavy:   { hp: 900, speed: 0.9, acc: 0.3,  dmg: 9,  burst: 10, model: 'heavy', gun: 'lmg', armor: 0.5 },
};

export const CHAPTERS = [
  { id: 1, title: '첫 접촉', sub: '서울 외곽 · 06:40',
    art: 'linear-gradient(160deg,rgba(255,90,31,.35),rgba(10,14,18,.95) 60%),repeating-linear-gradient(115deg,#1a2229 0 18px,#141b20 18px 36px)',
    brief: '2031년. 흑사단이 광학 위장 기술 "미라지"를 손에 넣었다. 맨눈에는 보이지 않지만, 우리의 AR 전술 렌즈에는 실체가 드러난다. 레이븐 1, 당신의 주변이 이미 적지다. 매복한 선발대를 정리하라.',
    obj: ['흑사단 선발대 10명 제거', '사방을 경계하라 — 레이더를 확인할 것'],
    waves: [{ grunt: 3 }, { grunt: 3, rusher: 1 }, { grunt: 2, rusher: 1 }], goal: { kills: 10 } },
  { id: 2, title: '강철 벌떼', sub: '물류 단지 · 11:15',
    art: 'linear-gradient(160deg,rgba(58,160,255,.35),rgba(10,14,18,.95) 60%),radial-gradient(circle at 70% 30%,#24303a,#0c1014)',
    brief: '흑사단이 자율 공격 드론을 띄웠다. 붉은 표시등이 깜박이는 자폭 드론은 가까이 오기 전에 격추해야 한다. 120초를 버티고 드론 18대를 격추하라.',
    obj: ['드론 18대 격추', '자폭 드론을 최우선 제거', '120초 생존'],
    waves: [{ drone: 3 }, { drone: 3, kamikaze: 2 }, { drone: 4, kamikaze: 2 }, { drone: 2, kamikaze: 3 }], goal: { kills: 18, survive: 120 } },
  { id: 3, title: '카운트다운', sub: '지하철 환승역 · 15:50',
    art: 'linear-gradient(160deg,rgba(255,211,77,.3),rgba(10,14,18,.95) 60%),repeating-linear-gradient(0deg,#151c22 0 6px,#10161a 6px 12px)',
    brief: '흑사단이 미라지 폭탄 세 개를 설치했다. 폭탄 표식을 찾아 조준한 채 해체 버튼을 누르고 있어라. 해체 중에도 적은 멈추지 않는다.',
    obj: ['폭탄 3개 해체 (조준 + 홀드)', '방해하는 적 제거', '제한시간 4분'],
    waves: [{ grunt: 3 }, { grunt: 2, rusher: 2 }, { grunt: 3, marksman: 1 }], goal: { bombs: 3, time: 240 } },
  { id: 4, title: '긴 그림자', sub: '고층 빌딩 옥상 · 18:20',
    art: 'linear-gradient(160deg,rgba(255,70,70,.32),rgba(10,14,18,.95) 60%),linear-gradient(0deg,#1d1414,#0a0d10)',
    brief: '적 저격조가 아군 호송대를 노리고 있다. 원거리 표적이 많다 — 저격소총을 추천한다. 아군 호송대가 통과할 때까지 적 저격수와 보병 12명을 제거하라.',
    obj: ['원거리 적 12명 제거', '저격수의 레이저를 주시할 것', '추천 무기: L115'],
    waves: [{ marksman: 2, grunt: 2 }, { marksman: 3, grunt: 1 }, { marksman: 2, grunt: 2 }], far: true, goal: { kills: 12 } },
  { id: 5, title: '블랙라인', sub: '흑사단 지휘소 · 23:59',
    art: 'linear-gradient(160deg,rgba(255,90,31,.45),rgba(4,4,6,.95) 55%),radial-gradient(circle at 30% 70%,#2a1408,#050607)',
    brief: '흑사단 사령관 "바실리스크"가 중장갑 전투복을 입고 직접 나왔다. 정면 장갑은 탄을 튕겨낸다. 헬멧 바이저를 노려라. 이 싸움을 끝낸다.',
    obj: ['호위병 정리', '중장갑 사령관 "바실리스크" 처치', '헬멧 바이저가 약점'],
    waves: [{ grunt: 3, drone: 2 }, { heavy: 1, grunt: 2 }, { rusher: 2, kamikaze: 2 }], boss: true, goal: { boss: 1 } },
];

export const TEAM_SIZES = [
  { id: '1v1', label: '1:1', max: 2 }, { id: '2v2', label: '2:2', max: 4 },
  { id: '3v3', label: '3:3', max: 6 }, { id: '4v4', label: '4:4', max: 8 }, { id: 'ffa', label: '개인전 8인', max: 8 },
];
export const VS_MODES = [
  { id: 'tdm', label: '팀 데스매치' }, { id: 'elim', label: '섬멸전' },
];
export const VS_GOALS = { tdm: [10, 20, 30], elim: [3, 5, 7], ffa: [5, 10, 15] };
