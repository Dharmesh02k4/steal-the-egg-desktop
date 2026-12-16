export const shop=[
 ['Crown costume',20,'crown'],['Bunny costume',35,'bunny'],['Spin dance',25,'spin'],
 ['Hop dance',25,'hop'],['Comet trail',50,'comet'],['Aurora trail',90,'aurora']
];
export const initial={xp:0,coins:0,streak:0,bestStreak:0,best:{},badges:[],owned:[],wear:{}};
export function daily(date=new Date()){
 const day=date.toISOString().slice(0,10);
 return {day,goal:['Finish two matches','Earn 10 points','Win a match'][Math.floor(+date/86400000)%3]};
}
export function reward(profile,mode,p,date=new Date()){
 const {day,goal}=daily(date);
 const progress=profile.day===day?profile.progress:0;
 const target=goal==='Earn 10 points'?10:goal==='Win a match'?1:2;
 const next=Math.min(target,progress+(target===10?p.score:target===1?Number(p.won):1));
 const bonus=next===target&&progress<target;
 const coins=5+(p.won?5:0)+(bonus?20:0),xp=15+Math.min(60,p.score*2)+(p.won?25:0);
 const streak=p.won?profile.streak+1:0;
 const badges=new Set(profile.badges);
 if(p.won)badges.add('First win');
 if(streak>=3)badges.add('Hat trick');
 if(p.s?.passes)badges.add('Playmaker');
 if(p.s?.tags>=3)badges.add('Hunter');
 if(p.s?.deliveries>=3)badges.add('Courier');
 if(bonus)badges.add('Daily star');
 Object.assign(profile,{day,progress:next,done:next===target,xp:profile.xp+xp,coins:profile.coins+coins,
  streak,bestStreak:Math.max(profile.bestStreak,streak),badges:[...badges],
  best:{...profile.best,[mode]:Math.max(profile.best[mode]||0,p.score)}});
 return '+'+xp+' XP · +'+coins+' shells'+(bonus?' · Daily complete!':'')+' · Best '+profile.best[mode];
}
export function awards(players){
 return [['Best Thief','deliveries'],['Clutch Save','passes'],['Most Wanted','held'],['Unluckiest Player','drops'],['Top Hunter','tags']]
  .flatMap(([title,stat])=>{
   const best=players.reduce((a,b)=>a.s[stat]>=b.s[stat]?a:b);
   return best.s[stat]?[{title,name:best.name}]:[];
  });
}
