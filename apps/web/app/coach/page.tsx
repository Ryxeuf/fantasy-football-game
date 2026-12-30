import { getServerApiBase, safeServerJson } from "../lib/serverApi";
export const dynamic = "force-dynamic";
const LIMIT=24;
interface DirectoryResponse {success:boolean;data:{coaches:Array<{slug:string;coachName:string;memberSince:string}>;total:number;limit:number;offset:number}}
export default async function CoachDirectoryPage({searchParams}:{searchParams:{q?:string|string[];page?:string|string[]}}) {
  const q=typeof searchParams.q==="string"?searchParams.q.trim().slice(0,100):"";
  const n=typeof searchParams.page==="string"?Number(searchParams.page):1;
  const page=Number.isInteger(n)?Math.max(1,Math.min(4167,n)):1,offset=(page-1)*LIMIT;
  const params=new URLSearchParams({search:q,limit:String(LIMIT),offset:String(offset)});
  const result=await safeServerJson<DirectoryResponse>(getServerApiBase()+"/coach/directory/list?"+params,{cache:"no-store"});
  const data=result?.success?result.data:null;
  const href=(n:number)=>"/coach?"+new URLSearchParams({q,page:String(n)});
  return <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
    <header><h1 className="text-3xl font-bold font-heading">Annuaire des coachs</h1><a href="/leaderboard" className="text-sm text-nuffle-bronze underline">Classement ELO</a><a href="/badges" className="ml-4 text-sm text-nuffle-bronze underline">Galerie des distinctions</a></header>
    <form method="get" action="/coach" className="flex items-end gap-2"><label className="flex-1 text-sm font-medium">Rechercher un coach<input name="q" defaultValue={q} maxLength={100} className="w-full block border border-gray-300 rounded-lg p-2 text-gray-900 bg-white" placeholder="Pseudo"/></label><button className="px-4 py-2 bg-nuffle-bronze text-white rounded-lg">Rechercher</button></form>
    {!data?<p role="alert">Annuaire momentanément indisponible.</p>:<>
      <p className="text-sm text-gray-600">{data.total.toLocaleString("fr-FR")} coach(s) public(s)</p>
      {data.coaches.length===0?<p>Aucun coach sur cette page.</p>:<ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{data.coaches.map(coach=><li key={coach.slug}><a href={"/coach/"+encodeURIComponent(coach.slug)} className="block bg-white border border-gray-200 rounded-xl p-4 hover:border-nuffle-bronze"><p className="font-semibold text-nuffle-anthracite break-words">{coach.coachName}</p><p className="text-xs text-gray-500">Membre depuis {new Date(coach.memberSince).getUTCFullYear()}</p></a></li>)}</ul>}
      <nav aria-label="Pagination" className="flex items-center justify-between gap-2">{page>1?<a className="underline" href={href(page-1)}>Précédent</a>:<span/>}<span>Page {page}</span>{offset+LIMIT<data.total?<a className="underline" href={href(page+1)}>Suivant</a>:<span/>}</nav>
    </>}
  </main>;
}
