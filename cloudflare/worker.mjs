import {catalogs,schedules,today,canonicalCity} from '../server/providers.js';
import snapshot from './seed.json';
let catalog,until=0,pending;
async function getCatalog(){
 if(catalog&&Date.now()<until)return {...catalog,today:today()};
 if(pending)return pending;
 pending=(async()=>{
  const sources=await Promise.all(Object.entries(catalogs).map(async([provider,load])=>{try{return {provider,value:await load(),status:'ok',updatedAt:new Date().toISOString()};}catch{return {provider,value:provider==='multikino'?snapshot.cinemas:[],status:provider==='multikino'?'stale':'error',updatedAt:provider==='multikino'?snapshot.updatedAt:null};}}));
  const priority={helios:0,multikino:1,'cinema-city':2,klaps:3};
  catalog={cinemas:sources.flatMap(s=>s.value).map(c=>({...c,city:canonicalCity(c.city)})).sort((a,b)=>a.city.localeCompare(b.city,'pl')||Number(b.hasSchedule)-Number(a.hasSchedule)||priority[a.provider]-priority[b.provider]||a.name.localeCompare(b.name,'pl')),sources:sources.map(({provider,status,updatedAt})=>({provider,status,updatedAt})),today:today()};
  until=Date.now()+3600000;return catalog;
 })().finally(()=>pending=null);
 return pending;
}
export default {async fetch(request,env,ctx){
 const url=new URL(request.url);
 if(url.pathname==='/api/health')return Response.json({ok:true,hosting:'cloudflare'});
 if(url.pathname.startsWith('/api/')){
  if(request.method!=='GET')return Response.json({error:'Dozwolona metoda GET.'},{status:405});
  const cache=caches.default,old=await cache.match(request);if(old)return old;
  try{
   let result;
   if(url.pathname==='/api/cinemas')result=await getCatalog();
   else if(url.pathname==='/api/schedule'){
    const id=url.searchParams.get('cinema'),date=url.searchParams.get('date');
    if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)return Response.json({error:'Niepoprawna data lub kino.'},{status:400});
    const c=(await getCatalog()).cinemas.find(c=>c.id===id);if(!c)return Response.json({error:'Nie znaleziono kina.'},{status:404});
    result={cinema:c,date,films:(await schedules[c.provider](c,date)).map(f=>({...f,sessions:f.sessions.sort((a,b)=>a.time.localeCompare(b.time))})),updatedAt:new Date().toISOString(),stale:false};
   }else return Response.json({error:'Not found'},{status:404});
   const response=Response.json(result,{headers:{'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}});ctx.waitUntil(cache.put(request,response.clone()));return response;
  }catch{return Response.json({error:'Źródło jest chwilowo niedostępne. Spróbuj ponownie lub przejdź na stronę kina.'},{status:502});}
 }
 return env.ASSETS.fetch(request);
}};
