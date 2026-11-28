const modes: Record<string,string> = {walking:'walking','on foot':'walking',cycling:'cycling',biking:'cycling',driving:'driving','public transit':'transit','public transport':'transit',transit:'transit'};
export function extractTravelIntent(text:string) {
  if(/\b(?:not|without|except)\b/i.test(text))return null;
  const clause=/\bwithin\s+(\d+)\s*(?:minutes?|mins?)\s+(of|from|to)\s+(.+?)(?=\s+(?:under|below|up to|with|for\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)|from\s+\d{4}|tomorrow|today|starting|rated|cheapest|highest rated)\b|$)/i.exec(text);
  if(!clause)return null;
  if((text.slice(0,clause.index).match(/"/g)?.length || 0)%2)return null;
  const maxMinutes=Number(clause[1]);
  if(maxMinutes<1||maxMinutes>60)return {error:'Travel budgets must be between 1 and 60 minutes.'};
  let anchorQuery=clause[3].trim(),match='any';const selected:string[]=[];
  const split=/\s+(?:by|using|via)\s+(.+)$/i.exec(anchorQuery);
  if(split){
    const value=split[1].toLowerCase().trim().replace(/[.,!?;]+$/,''),parts=value.split(/\s+(?:or|and)\s+|\s*,\s*/);
    if(parts.some(p=>!modes[p]))return {error:'Choose walking, cycling, driving, or public transit.'};
    if(/\band\b/.test(value)&&/\bor\b/.test(value))return {error:'Use either “and” for every mode or “or” for any mode.'};
    for(const p of parts)if(!selected.includes(modes[p]))selected.push(modes[p]);
    match=/\band\b/.test(value)?'all':'any';anchorQuery=anchorQuery.slice(0,split.index).trim();
  }
  anchorQuery=anchorQuery.replace(/^"|"$/g,'').trim();
  if(anchorQuery.length<2)return {error:'Name the location you want hotels close to.'};
  if(/\bor\b/i.test(anchorQuery))return {error:'Choose one anchor location for this search.'};
  const city=/\bhotels?\s+in\s+([\p{L}\s,'-]+?)\s+within\b/iu.exec(text)?.[1]?.trim();
  if(city&&!anchorQuery.toLowerCase().includes(city.toLowerCase()))anchorQuery+=`, ${city}`;
  return {remaining:text.replace(clause[0],' ').trim(),travel:{anchorQuery,maxMinutes,modes:selected,match,direction:clause[2].toLowerCase()==='from'?'from-anchor':'to-anchor'}};
}
