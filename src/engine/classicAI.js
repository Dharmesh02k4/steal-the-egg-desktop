// Both the solo loop and room host use this decision. The Crow stays on the cross.
export function chooseGuardTarget(crow, runners, caller, lines, ends, level, tick) {
  const axis = crow.axis;
  if (crow.center > 34) return {axis, value:1.58*Math.sign(crow[axis] || 1)};
  if (caller?.ping > 35 && !caller.crow) {
    const lure = Math.abs(caller.x)>Math.abs(caller.z) ? 'x' : 'z';
    return {axis:lure,value:Math.sign(caller[lure] || 1)*2.7, lure:true};
  }
  let pick = null, best = 2.1;
  if (tick > [145,105,75][level]) {
    for (const p of runners) {
      if (p.secured) continue;
      // Pick the arm that will be closest when the runner gets there.
      const lead=[.06,.18,.27][level], x=p.x+p.vx*lead, z=p.z+p.vz*lead;
      const route=Math.abs(x)>Math.abs(z)?'x':'z';
      const cost=Math.hypot(x,z)+(route===axis?0:.14)-(p.egg>=0?.32:0);
      if (cost>=best) continue;
      best=cost;
      pick={axis:route,value:Math.max(-1.8,Math.min(1.8,route==='x'?x:z)),near:true};
    }
  }
  if (pick) return pick;
  // In a quiet spell, finish a patrol instead of wandering short of each beacon.
  if (ends.some((end,i)=>end && !lines[i])) return {axis,value:0};
  const arms=['z','z','x','x'], signs=[1,-1,1,-1];
  let route=-1, cost=Infinity;
  for (let i=0;i<4;i++) {
    if (lines[i]) continue;
    const travel=arms[i]===axis ? Math.abs(signs[i]*3.8-crow[axis]) : Math.abs(crow[axis])+3.8;
    if (travel<cost) {route=i;cost=travel;}
  }
  return route<0 ? {axis,value:0} : {axis:arms[route],value:3.8*signs[route]};
}

export function shouldDodge(runner, crow, runners) {
  if (runner.jumpCD || runner.y || runner.grab || runner.hold) return false;
  const gap=Math.hypot(runner.x-crow.x, runner.z-crow.z);
  if (!crow.recover && crow.center<48 && gap<1.25 && (crow.wind || runner.egg>=0)) return true;
  return runners.some(other=>other!==runner && other.charge>5 && other.charge<=14 &&
    Math.hypot(other.x-runner.x,other.z-runner.z)<1.45);
}
