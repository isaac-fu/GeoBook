import { extractTravelIntent } from './travel-intent.js';
type Filters = { amenities: string[]; minPrice?: number; maxPrice?: number; guests?: number; minRating?: number; checkIn?: string; checkOut?: string; sort?: string; sortOrder?: string };
const words = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
const count = (value: string) => /^\d+$/.test(value) ? Number(value) : words.indexOf(value.toLowerCase());
const validDate = (value: string) => { const date=new Date(value+'T00:00:00Z'); return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value; };
const addDays = (date: string, days: number) => new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const amenityPhrases: Record<string, RegExp> = {
  wifi: /\b(?:wi[ -]?fi|wireless internet|internet access)\b/ig,
  pool: /\b(?:swimming pool|pool)\b/ig,
  gym: /\b(?:fitness cent(?:er|re)|fitness room|gym)\b/ig,
  parking: /\b(?:car parking|parking)\b/ig,
  breakfast: /\b(?:breakfast included|including breakfast|breakfast)\b/ig,
  accessible: /\b(?:wheelchair accessible|wheelchair access|accessible)\b/ig,
};

type Interpretation = { q:string; filters:Filters; recognized:boolean; warnings:string[]; referenceDate:string; travel?:{anchorQuery:string;maxMinutes:number;modes:string[];match:string;direction:string} };
export function interpretSearch(text: string, referenceDate = new Date().toISOString().slice(0,10)): Interpretation {
  const travelIntent=extractTravelIntent(text);
  if(travelIntent){
    if(travelIntent.error)return {q:text,filters:{amenities:[]},recognized:true,warnings:[travelIntent.error],referenceDate};
    const rest=interpretSearch(travelIntent.remaining || 'hotels',referenceDate);
    return {...rest,q:/^hotels?$/i.test(rest.q)?'':rest.q,recognized:true,travel:travelIntent.travel,warnings:[...rest.warnings,'Select the exact anchor location before routing. Public transit requires configured schedules and a departure time.']};
  }
  const original=text.trim(), filters: Filters={amenities:[]}, warnings:string[]=[];
  let q=original, changed=false;
  const quoted:string[]=[];
  // Quoted property names are never parsed as amenities, dates or budgets.
  q=q.replace(/"([^"\n]+)"|“([^”\n]+)”/g,(_,a,b)=>{quoted.push(a||b);return `QQUOTED${quoted.length-1}QQ`;});
  const restore=(value:string)=>value.replace(/QQUOTED(\d+)QQ/g,(token,index)=>quoted[Number(index)] ?? token);
  const unsupported=(message:string)=>({q:original,filters,recognized:true,warnings:[message],referenceDate});
  if(/["“”]/.test(q))return unsupported('Close the quotation marks around the hotel name before interpreting this search.');
  if (/(?:^|[\s$])[-−]\s*\d|\b\d+\.\d+\s*(?:guests?|adults?|people|nights?)\b/i.test(q)) return unsupported('Budgets must be nonnegative, and guests and nights must be whole numbers. Correct these values manually.');
  if (/\b(?:without|except|not)\b|\bno\b(?!\s+more\s+than)/i.test(q)) return unsupported('Exclusions are not supported. Set filters manually; your original text is preserved.');
  if (/[€£₩]|\b(?:EUR|GBP|KRW|won|euros|pounds)\b/i.test(q)) return unsupported('Only nightly USD budgets are supported. No currency conversion was applied.');
  if (/\bor\b(?!\s+(?:above|higher|more|less|below))/i.test(q)) return unsupported('Alternative destinations or amenities need separate searches; “or” was not changed into “and”.');
  if (/\b(?:near|nearby|within|walking distance|minutes? from|next weekend|this weekend|next week)\b/i.test(q)) return unsupported('Proximity and ambiguous dates need your input. Choose dates manually; use Explore travel times for a location and travel budget.');
  if (/\b(?:total budget|budget total|for the (?:whole|entire) stay|total|altogether)\b/i.test(q)) return unsupported('Budgets currently apply per night, not to the whole stay. Enter a nightly limit.');
  if (/\b\d+[ -]*(?:star|stars|starred)\b/i.test(q)) return unsupported('Hotel star classifications are not guest review scores. Set a published review rating manually.');
  if (/\b(?:children|child|kids?|rooms)\b/i.test(q) && /\b(?:\d+|one|two|three|four)\b/i.test(q)) return unsupported('This search supports guests sharing one room. Child ages and multiple-room allocations need manual planning.');

  const consume=(pattern: RegExp, fn: (...args:any[])=>void)=>{q=q.replace(pattern,(...args)=>{changed=true;fn(...args);return ' ';});};
  const conflicting=new Set<string>();
  const set=(key: keyof Filters,value:any)=>{
    if(conflicting.has(key))return;
    if(filters[key]!==undefined && filters[key]!==value){delete filters[key];conflicting.add(key);warnings.push(`Conflicting ${key} values were omitted. Set this field manually.`);return;}
    (filters as any)[key]=value;
  };
  let start:string|undefined,end:string|undefined,nights:number|undefined;
  consume(/\b(?:from\s+)?(\d{4}-\d{2}-\d{2})\s*(?:to|through|until|–)\s*(\d{4}-\d{2}-\d{2})\b/ig,(_,a,b)=>{set('checkIn',a);set('checkOut',b);});
  consume(/\b(?:starting\s+|from\s+|check[ -]?in\s+)(\d{4}-\d{2}-\d{2})\b/ig,(_,date)=>set('checkIn',date));
  consume(/\b(?:from\s+|starting\s+)?(tomorrow|tonight|today)\b/ig,(_,day)=>{
    if(!validDate(referenceDate)){warnings.push('The reference date is invalid. Choose dates manually.');return;}
    set('checkIn',addDays(referenceDate,day.toLowerCase()==='tomorrow'?1:0));
  });
  consume(/\b(?:for\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+nights?\b/ig,(_,value)=>{
    const n=count(value);if(nights!==undefined && nights!==n){nights=NaN;warnings.push('Conflicting stay lengths. Choose check-out manually.');}else nights=n;
  });
  start=filters.checkIn;end=filters.checkOut;
  if(start && validDate(start)) {
    if(nights!==undefined && (!Number.isInteger(nights)||nights<1||nights>90))warnings.push('Stay length must be between 1 and 90 nights.');
    else if(nights!==undefined && end && addDays(start,nights)!==end){delete filters.checkOut;warnings.push('Dates and stay length disagree. Choose check-out manually.');}
    else if(!end && !conflicting.has('checkOut') && !conflicting.has('checkIn')){
      filters.checkOut=addDays(start,nights??1);
      if(nights===undefined)warnings.push('Assumed a one-night stay. Review check-out before searching.');
    }
  } else if(nights!==undefined) warnings.push('A stay length needs a check-in date. Choose dates manually.');
  if(filters.checkIn && (!validDate(filters.checkIn) || (filters.checkOut && (!validDate(filters.checkOut)||filters.checkOut<=filters.checkIn)))){
    delete filters.checkIn;delete filters.checkOut;warnings.push('The dates are invalid or reversed. Select check-in and check-out manually.');
  }
  if(filters.checkIn && filters.checkOut && Date.parse(filters.checkOut)-Date.parse(filters.checkIn)>90*86400000){delete filters.checkIn;delete filters.checkOut;warnings.push('Stays are limited to 90 nights.');}

  const money='(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
  const amount=(s:string)=>Number(s.replaceAll(',',''));
  consume(new RegExp('\\b(?:between|from(?=\\s*\\$))\\s*\\$?\\s*'+money+'\\s*(?:and|to|-)\\s*\\$?\\s*'+money+'\\s*(?:usd|dollars)?\\b(?![-\\d])','ig'),(_,a,b)=>{set('minPrice',amount(a));set('maxPrice',amount(b));});
  consume(new RegExp('\\b(?:under|below|up to|at most|no more than|less than|max(?:imum)?(?: budget)?|budget(?: of)?)\\s*\\$?\\s*'+money+'\\s*(?:usd|dollars)?\\b(?![-\\d])','ig'),(_,a)=>set('maxPrice',amount(a)));
  consume(new RegExp('\\b(?:over|above|at least|min(?:imum)?)\\s*\\$\\s*'+money+'\\b','ig'),(_,a)=>set('minPrice',amount(a)));
  consume(new RegExp('\\$\\s*'+money+'\\s*(?:or less|or below|maximum)\\b','ig'),(_,a)=>set('maxPrice',amount(a)));
  consume(/\b(?:for\s+|party of\s+)?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:guests?|people|adults?|travell?ers?)\b/ig,(_,value)=>set('guests',count(value)));
  consume(/\b(?:rated|rating|review score)\s*(?:at least\s*)?(\d+(?:\.\d+)?)(?:\s*\/\s*(5|10))?\s*(?:\+|or above|and above|or higher)?/ig,(_,score,scale)=>set('minRating',Number(score)*(scale==='5'?2:1)));
  consume(/\b(?:sort(?:ed)? by\s+)?(cheapest(?: first)?|lowest price|price low to high|most expensive(?: first)?|highest price|price high to low|best rated|highest rated|top rated|lowest rated|name a[–-]z|name z[–-]a)\b/ig,(_,phrase)=>{
    const value=phrase.toLowerCase();set('sort',/rated/.test(value)?'rating':value.startsWith('name')?'name':'price');set('sortOrder',/cheapest|lowest price|low to high|lowest rated|name a/.test(value)?'asc':'desc');
  });
  if(/\b(?:free|complimentary)\s+(?:wi[ -]?fi|parking|breakfast|internet)/i.test(q))warnings.push('Amenity presence can be filtered, but whether it is free must be checked on the hotel profile.');
  for(const [key,pattern] of Object.entries(amenityPhrases))consume(pattern,()=>{if(!filters.amenities.includes(key))filters.amenities.push(key);});
  if(filters.minPrice!==undefined && filters.maxPrice!==undefined && filters.minPrice>filters.maxPrice){delete filters.minPrice;delete filters.maxPrice;warnings.push('The price range is reversed. Set the budget manually.');}
  if(filters.guests!==undefined && (filters.guests<1||filters.guests>30)){delete filters.guests;warnings.push('Guest count must be between 1 and 30.');}
  if(filters.minRating!==undefined && filters.minRating>10){delete filters.minRating;warnings.push('Review scores must be within their stated scale.');}

  // Strip request framing, not articles inside names such as The Hague or Hotel California.
  q=q.replace(/\b(?:per night|a night|nightly)\b/ig,' ').replace(/\s+/g,' ').trim();
  q=q.replace(/\b(with|and|including)\s+(?:a|an)\b/ig,'$1');
  q=q.replace(/^(?:please\s+)?(?:(?:can you\s+)?(?:find|show|recommend)(?:\s+me)?\s+|i(?:'m| am) looking for\s+)?(?:(?:a|an|some)\s+)?(?:hotels?|stays?|rooms?)\s+(?:in|at)\s+/i,'');
  q=q.replace(/^(?:please\s+)?(?:can you\s+)?(?:find|show|recommend)(?:\s+me)?\s+/i,'');
  q=q.replace(/^(?:hotels?|stays?)\s+(?=QQUOTED)/i,'');
  q=q.replace(/^(?:with|in|and|for)\s+/i,'').replace(/(?:\s+(?:with|and|for|from|please|including|free|complimentary)|[,;])+$/ig,'').trim();
  for(let i=0;i<10;i++){const previous=q;q=q.replace(/[\s,;]+$/,'').replace(/\s+\b(?:with|and|for|from|please|including|free|complimentary)$/i,'').trim();if(previous===q)break;}
  q=restore(q);
  // A plain property name must remain literal; quoted names are explicitly unquoted for search.
  if(!changed)q=quoted.length?restore(q):original;
  const recognized=changed || warnings.length>0 || quoted.length>0;
  warnings.push('Review these filters before searching. Prices are nightly USD; dates are shown explicitly.');
  return {q,filters,warnings,recognized,referenceDate};
}
