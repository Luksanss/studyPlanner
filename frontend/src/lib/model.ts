export type Role = 'P' | 'PV' | 'V'
export type Season = 'winter' | 'summer' | 'both' | 'unknown'
export type Group = 'core' | 'thesis' | 'english' | 'electiveCore' | 'programming' | 'introduction' | 'other'
export interface Course {code:string;name:string;credits:number;role:Role;season:Season;group:Group;lectures:number;practices:number;labs:number;selfStudy:number|null;hoursKnown?:boolean;range?:string;kosLink:string;surveyLink:string;note?:string;completion?:string;nameEn?:string;webLink?:string;bkLink?:string;requisites?:string[];recommendedSemester?:number;offered?:string[];syncedAt?:string;/** 'user' when the teaching hours were typed by hand (KOS gives none). */hoursSource?:'user';/** "Vybrané": a candidate the user starred, shown in the pool while unplaced. */starred?:boolean}
export interface Enrollment {id:string;code:string;semester:string;credits:number;role:Role;completion:string;assessment:string;grade:string;date:string;teacher:string;source:string}
export interface Plan {id:string;name:string;placements:Record<string,string|null>}
export interface StudyState {schemaVersion:2;courses:Course[];enrollments:Enrollment[];plans:Plan[];activePlanId:string;settings:{name:string;workHours:number;/** Work + school hours a week the user set; null = not set. */weekBudget:number|null;lessonMinutes:number;targetCredits:number;confirmedProgramme:boolean};official:{credits:number|null;average:number|null;weightedAverage:number|null;importedAt:string|null;source:string};catalogue?:{source:'bilakniha';planId:string;syncedAt:string;generatedAt:string|null};/** One-time data migrations already applied (storage.ts). */migrations?:string[];updatedAt:string}
export const SEMESTERS = [{id:'B261',name:'Zima 2026/27',short:'Zima 2026',index:5,season:'winter'},{id:'B262',name:'Léto 2026/27',short:'Léto 2027',index:6,season:'summer'},{id:'B271',name:'Zima 2027/28',short:'Zima 2027',index:7,season:'winter'},{id:'B272',name:'Léto 2027/28',short:'Léto 2028',index:8,season:'summer'}]
export const GROUPS: {id:Group;name:string;credits:number;count:number}[]=[{id:'core',name:'Povinné předměty',credits:126,count:25},{id:'electiveCore',name:'Odborné povinně volitelné',credits:14,count:3},{id:'programming',name:'Programování',credits:6,count:1},{id:'introduction',name:'Úvod do inženýrství',credits:4,count:1},{id:'english',name:'Angličtina',credits:0,count:2},{id:'thesis',name:'Bakalářská práce',credits:20,count:1}]
export const PLAN_URL='https://intranet.fel.cvut.cz/cz/education/bk/plany/pl30018325.html'
export function cleanCode(value:string){const v=value.trim();if(/^https?:/i.test(v)){try{const u=new URL(v);const code=u.pathname.match(/course-syllabus\/([^/]+)/i)?.[1];return code?decodeURIComponent(code).toUpperCase():v.toUpperCase()}catch{return v.toUpperCase()}}return v.toUpperCase()}
export function safeUrl(value:string){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}}
export const isPassed=(e:Enrollment)=>/^[ABCDE]$/.test(e.grade)||(['Z','KZ'].includes(e.completion)&&e.assessment==='Z'&&!e.grade)
export function completedCodes(s:StudyState){return new Set(s.enrollments.filter(isPassed).map(e=>e.code))}
export function successfulEnrollments(s:StudyState){const values=new Map<string,Enrollment>();[...s.enrollments].filter(isPassed).sort((a,b)=>a.semester.localeCompare(b.semester)||a.id.localeCompare(b.id)).forEach(e=>values.set(e.code,e));return values}
export function earnedCredits(s:StudyState){return [...successfulEnrollments(s).values()].reduce((n,e)=>n+e.credits,0)}
export function repeatingCodes(s:StudyState){const done=completedCodes(s);return new Set(s.enrollments.filter(e=>!done.has(e.code)&&(e.grade==='F'||e.assessment==='N')).map(e=>e.code))}
export const activePlan=(s:StudyState)=>s.plans.find(p=>p.id===s.activePlanId)||s.plans[0]
export function plannedCourses(s:StudyState,id?:string){const done=completedCodes(s);const p=activePlan(s);return s.courses.filter(c=>!done.has(c.code)&&p.placements[c.code]&&(id===undefined||p.placements[c.code]===id))}
export const plannedCredits=(s:StudyState)=>plannedCourses(s).reduce((n,c)=>n+c.credits,0)
export function groupProgress(s:StudyState){const done=completedCodes(s),planned=new Set(plannedCourses(s).map(c=>c.code));return GROUPS.map(g=>{const courses=s.courses.filter(c=>c.group===g.id);const passed=courses.filter(c=>done.has(c.code)),placed=courses.filter(c=>planned.has(c.code));return {...g,earned:passed.reduce((n,c)=>n+(successfulEnrollments(s).get(c.code)?.credits||0),0),passedCount:passed.length,planned:placed.reduce((n,c)=>n+c.credits,0),plannedCount:placed.length}})}
export function workload(s:StudyState,id:string){const cs=plannedCourses(s,id);const lessons=cs.reduce((n,c)=>n+(c.hoursKnown===false?0:c.lectures+c.practices+c.labs),0);const self=cs.reduce((n,c)=>n+(c.selfStudy||0),0);const unknown=cs.filter(c=>c.selfStudy===null).length;const school=lessons*s.settings.lessonMinutes/60;return {lessons,school,self,unknown,unknownContact:cs.filter(c=>c.hoursKnown===false).length,total:school+self+s.settings.workHours}}
export function moveWarnings(s:StudyState,code:string,target:string|null){const c=s.courses.find(c=>c.code===code),sem=SEMESTERS.find(v=>v.id===target);if(!c||(target!==null&&!sem))return [];const w:string[]=[];const kos=s.enrollments.find(e=>e.code===code&&e.semester!==target&&SEMESTERS.some(v=>v.id===e.semester)&&!isPassed(e)&&e.grade!=='F'&&e.assessment!=='N');if(!sem)return kos?[kosMoveWarning(kos.semester)]:[];if(c.season!=='both'&&c.season!=='unknown'&&c.season!==sem.season)w.push(`Podle katalogu se ${c.name} obvykle vyučuje jen ${c.season==='winter'?'v zimě':'v létě'}. Ověř vypsání v KOSu.`);if(c.season==='unknown')w.push('Období výuky není známé. Ověř vypsání v KOSu.');if(sem.id==='B272'&&c.group!=='thesis')w.push('Poslední semestr chceš nechat pro bakalářku a státnice. Tento předmět do něj přidá další zátěž.');if(kos)w.push(kosMoveWarning(kos.semester));const ps={...s,plans:s.plans.map(p=>p.id===s.activePlanId?{...p,placements:{...p.placements,[code]:target}}:p)};const load=workload(ps,target!);if(s.settings.weekBudget!==null&&load.total>s.settings.weekBudget)w.push(`Známá zátěž včetně práce je ${Math.round(load.total)} h týdně, nad tvým limitem ${String(s.settings.weekBudget).replace('.',',')} h.`);return w}
/** A KOS enrollment without a result in a planning semester (current or pre-enrolled) stays when the plan moves the course. */
const kosMoveWarning=(id:string)=>`Předmět je zapsaný v KOSu ${id.endsWith('1')?'v zimě':'v létě'} ${semesterLabel(id).split(' ')[1]}. Přesun mění pouze tento plán, zápis v KOSu zůstává.`
export function planWarnings(s:StudyState){const w:{code?:string;text:string}[]=[];for(const c of plannedCourses(s)){const sem=activePlan(s).placements[c.code];moveWarnings(s,c.code,sem).filter(x=>!x.startsWith('Známá')).forEach(text=>w.push({code:c.code,text}))}for(const sem of SEMESTERS){const load=workload(s,sem.id);if(s.settings.weekBudget!==null&&load.total>s.settings.weekBudget)w.push({text:`${sem.name}: známá zátěž ${Math.round(load.total)} h je nad tvým týdenním limitem.`})}return w}
export function semesterLabel(id:string){const m=id.match(/^B(\d{2})([12])$/);if(!m)return id;const y=2000+Number(m[1]);return `${m[2]==='1'?'Zima':'Léto'} ${y}/${String(y+1).slice(2)}`}
export function validateState(value:unknown):StudyState {
 const s=value as StudyState;if(!s||s.schemaVersion!==2||!Array.isArray(s.courses)||!Array.isArray(s.enrollments)||!Array.isArray(s.plans)||!s.plans.length||!s.settings||!s.official)throw new Error('Tento soubor není platná záloha Semester V2.')
 if(s.courses.length>3000||s.enrollments.length>10000||s.plans.length>30)throw new Error('Soubor obsahuje příliš mnoho záznamů.')
 if(typeof s.settings.name!=='string'||!s.settings.name.trim()||s.settings.name.length>60||typeof s.settings.confirmedProgramme!=='boolean')throw new Error('Neplatný profil studia.');for(const k of ['credits','average','weightedAverage'] as const)if(s.official[k]!==null&&(!Number.isFinite(s.official[k])||s.official[k]!<0))throw new Error('Neplatný souhrn výsledků.');if(typeof s.official.source!=='string'||(s.official.importedAt!==null&&(typeof s.official.importedAt!=='string'||!Number.isFinite(Date.parse(s.official.importedAt)))))throw new Error('Neplatný zdroj výpisu.');const codes=new Set<string>();for(const c of s.courses){if(!c||typeof c.code!=='string'||!/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(c.code)||codes.has(c.code)||typeof c.name!=='string'||!c.name.trim()||!['P','PV','V'].includes(c.role)||!['winter','summer','both','unknown'].includes(c.season)||![...GROUPS.map(g=>g.id),'other'].includes(c.group))throw new Error('Neplatný nebo duplicitní předmět v záloze.');codes.add(c.code);for(const k of ['credits','lectures','practices','labs'] as const)if(!Number.isFinite(c[k])||c[k]<0||c[k]>999)throw new Error('Neplatná číselná hodnota předmětu.');if(c.selfStudy!==null&&(!Number.isFinite(c.selfStudy)||c.selfStudy<0||c.selfStudy>168))throw new Error('Neplatný odhad samostudia.');if(c.note!==undefined&&typeof c.note!=='string')throw new Error('Neplatná poznámka předmětu.');c.kosLink=safeUrl(c.kosLink);c.surveyLink=safeUrl(c.surveyLink);validateCatalogueFields(c)}
 const ids=new Set<string>();for(const e of s.enrollments){if(!e||typeof e.id!=='string'||ids.has(e.id)||!codes.has(e.code)||!/^B\d{2}[12]$/.test(e.semester)||!Number.isFinite(e.credits)||e.credits<0||!['P','PV','V'].includes(e.role)||!['','A','B','C','D','E','F'].includes(e.grade)||!['','Z','N'].includes(e.assessment)||!['Z','KZ','ZK','Z,ZK'].includes(e.completion))throw new Error('Neplatný záznam studijního výsledku.');for(const k of ['date','teacher','source'] as const)if(typeof e[k]!=='string')throw new Error('Neplatné údaje výsledku.');ids.add(e.id)}
 const planIds=new Set<string>();for(const p of s.plans){if(!p||typeof p.id!=='string'||planIds.has(p.id)||typeof p.name!=='string'||!p.placements||typeof p.placements!=='object')throw new Error('Neplatná varianta plánu.');planIds.add(p.id);for(const [code,sem] of Object.entries(p.placements))if(!codes.has(code)||(sem!==null&&!SEMESTERS.some(t=>t.id===sem)))throw new Error('Neplatné zařazení předmětu.')}if(!planIds.has(s.activePlanId))throw new Error('Chybí aktivní plán.');for(const k of ['workHours','lessonMinutes','targetCredits'] as const)if(!Number.isFinite(s.settings[k])||s.settings[k]<0||s.settings[k]>(k==='targetCredits'?999:168))throw new Error('Neplatné nastavení studia.');if(s.settings.weekBudget!==null&&(!Number.isFinite(s.settings.weekBudget)||s.settings.weekBudget<=0||s.settings.weekBudget>168))throw new Error('Neplatný týdenní limit.');if(!s.settings.lessonMinutes||!s.settings.targetCredits)throw new Error('Délka hodiny a cílové kredity musí být kladné.');if(s.migrations!==undefined&&(!Array.isArray(s.migrations)||s.migrations.length>50||s.migrations.some(m=>typeof m!=='string')))throw new Error('Neplatný záznam migrací.');if(s.catalogue!==undefined&&(!s.catalogue||s.catalogue.source!=='bilakniha'||typeof s.catalogue.planId!=='string'||typeof s.catalogue.syncedAt!=='string'||(s.catalogue.generatedAt!==null&&typeof s.catalogue.generatedAt!=='string')))throw new Error('Neplatný záznam synchronizace katalogu.');return s
}
/** Optional fields filled from Bílá kniha (sources.ts). Older backups simply lack them. */
function validateCatalogueFields(c:Course){
 for(const k of ['completion','nameEn','range','syncedAt'] as const)if(c[k]!==undefined&&(typeof c[k]!=='string'||c[k]!.length>200))throw new Error('Neplatný katalogový údaj předmětu.')
 if(c.starred!==undefined&&typeof c.starred!=='boolean')throw new Error('Neplatné označení předmětu.')
 for(const k of ['webLink','bkLink'] as const)if(c[k]!==undefined){if(typeof c[k]!=='string')throw new Error('Neplatný odkaz předmětu.');c[k]=safeUrl(c[k]!)||undefined}
 if(c.requisites!==undefined&&(!Array.isArray(c.requisites)||c.requisites.length>20||c.requisites.some(r=>typeof r!=='string'||r.length>2000)))throw new Error('Neplatné podmínky předmětu.')
 if(c.recommendedSemester!==undefined&&(!Number.isInteger(c.recommendedSemester)||c.recommendedSemester<1||c.recommendedSemester>20))throw new Error('Neplatný doporučený semestr.')
 if(c.hoursSource!==undefined&&c.hoursSource!=='user')throw new Error('Neplatný zdroj hodin předmětu.')
 if(c.offered!==undefined&&(!Array.isArray(c.offered)||c.offered.length>20||c.offered.some(v=>typeof v!=='string'||!/^B\d{2}[12]$/.test(v))))throw new Error('Neplatné semestry vypsání.')
}

/**
 * One-time migrations, recorded in state.migrations so they never run twice. The result is
 * written with the next commit.
 * - 'limit-unset': 60 h was a default nobody confirmed (docs/handoff.md); the limit is now
 *   optional. A 60 the user types later is kept, because the marker is then present.
 */
export function migrate(state:StudyState):StudyState{
 const done=new Set(state.migrations??[])
 if(!done.has('limit-unset')){if(state.settings.weekBudget===60)state.settings={...state.settings,weekBudget:null};done.add('limit-unset')}
 // 'anketa-nova': the first Anketa links (Moodle's old form) led to "Stránka nenalezena".
 if(!done.has('anketa-nova')){state={...state,courses:state.courses.map(c=>isAutoAnketaLink(c.surveyLink)?{...c,surveyLink:anketaLink(c.code,c.offered)}:c)};done.add('anketa-nova')}
 // 'starred': the pool became "Musíš naplánovat" + "Vybrané". Electives the user added by hand and has not
 // placed stay visible as Vybrané; compulsory electives of the plan are left to the catalogue.
 if(!done.has('starred')){const passed=completedCodes(state),placements=activePlan(state).placements;state={...state,courses:state.courses.map(c=>c.role==='V'&&!passed.has(c.code)&&!placements[c.code]&&c.starred===undefined?{...c,starred:true}:c)};done.add('starred')}
 return {...state,migrations:[...done]}
}

const ANKETA='https://anketa.is.cvut.cz/html/anketa-nova/results'
/**
 * Student evaluation results of a course: the new Anketa app's course page
 * (/results/semesters/{SEM}/surveys/11/courses/{CODE}; survey 11 is FEL's). Results exist only
 * once a semester is over, so it points at the last finished semester the course was taught;
 * without one, at the results overview. Needs a ČVUT login.
 */
export function anketaLink(code:string,offered?:string[]){
 const past=(offered??[]).filter(s=>/^B\d{2}[12]$/.test(s)&&s<SEMESTERS[0].id).sort().reverse()[0]
 return past?`${ANKETA}/semesters/${past}/surveys/11/courses/${encodeURIComponent(code)}`:ANKETA
}
/** A link this app generated (old or new form), as opposed to one the user typed. */
export function isAutoAnketaLink(url:string){return /^https:\/\/anketa\.is\.cvut\.cz\/html\/anketa(-nova)?\/results(\/semesters\/[^/]*\/surveys\/11\/courses\/[^/]+\/?)?$/.test(url)}

