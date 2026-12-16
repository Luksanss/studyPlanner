import{A as e,E as t,F as n,J as r,T as i,Y as a,Z as o}from"./insights-C6Blvt_n.js";var s=r(`x`,[[`path`,{d:`M18 6 6 18`,key:`1bl5f8`}],[`path`,{d:`m6 6 12 12`,key:`d8bk6v`}]]),c=`B0B01LAGA|Lineární algebra|7|winter|4|2|0
B0B01MA1A|Matematická analýza 1|6|winter|4|2|0
BAB31AF1|Základy anatomie a fyziologie I.|4|winter|2|0|2
B0B01DRN|Diferenciální rovnice a numerika|4|summer|2|2|0
B0B01MA2|Matematická analýza 2|7|both|4|2|0
B3B02FY1A|Fyzika 1|7|summer|4|2|1
BAB31AF2|Základy anatomie a fyziologie II.|4|summer|2|0|2
B2B31ZEOA|Základy elektrických obvodů|5|summer|2|0|2
BAB36PRGA|Programování v C|6|summer|2|2|0
B0B01KAN|Komplexní analýza|5|winter|2|2|0
B3B02FY2|Fyzika 2|6|winter|3|2|1
BAB02CHE|Chemie pro bioinženýrství|3|winter|2|0|1
BAB17EMP|Elektromagnetické pole|5|winter|2|2|0
BAB31ZZS|Základy zpracování signálů|4|winter|2|2|0
B2B38EMBA|Elektrická měření|5|winter|2|0|2
B0B01STP|Statistika a pravděpodobnost|5|summer|2|2|0
BAB02BFY|Biofyzika|4|summer|2|0|2
B2B31EO1|Elektronické obvody 1|4|summer|2|0|2
B4M33DZO|Digitální obraz|6|both|2|2|0
B2B37SAS|Signály a soustavy|5|summer|2|2|0
BBPROJ4|Projekt bakalářský|4|both|0|0|0
BAB31GEN|Genetika|3|winter|2|0|0
B0B33OPT|Optimalizace|7|both|4|2|0
B4B33RPZ|Rozpoznávání a strojové učení|6|winter|2|2|0
BAB34BMS|Biomedicínské senzory|4|winter|2|0|2`,l=`2241050|Biomechanika pro bakaláře|4|unknown|0|0|0
B3B33KUI|Kybernetika a umělá inteligence|6|summer|2|2|0
B3B33LAR|Laboratoře robotiky|4|summer|0|0|4
B3B33ROB|Robotika|5|winter|2|2|0
BAB34BSP|Biomedicínské sensory prakticky|4|winter|0|0|4
BAB34MNS|Mikro a nanosystémy pro biomedicínu|4|winter|2|0|2
B4B36ZUI|Základy umělé inteligence|6|summer|2|2|0
B4B01NUM|Numerické metody|6|winter|2|2|0
B2B34MIK|Mikrokontroléry|4|winter|2|0|2
B0B36DBS|Databázové systémy|6|summer|2|2|0
BAB37APO|Aplikovaná optika|4|summer|2|0|2
B3B38LPE|Laboratoře průmyslové elektroniky a senzorů|4|summer|0|0|4
B4B38NVS|Návrh vestavných systémů|6|winter|2|0|2
B0B01LGR|Logika a grafy|5|both|2|2|0
B0B02UAK|Úvod do akustiky|4|summer|2|2|0
B2B17TBK|Technika bezdrátové komunikace|4|summer|2|2|0
B2B31EO2|Elektronické obvody 2|4|winter|2|0|2
B4B33ALG|Algoritmizace|6|winter|2|2|0`;function u(e,t,n){return e.split(`
`).map(e=>{let[r,i,a,o,s,c,l]=e.split(`|`);return{code:r,name:i,credits:Number(a),role:t,group:n,season:o,lectures:Number(s),practices:Number(c),labs:Number(l),selfStudy:null,hoursKnown:!0,kosLink:`https://kos.cvut.cz/course-syllabus/${r}`,surveyLink:``}})}var d=[...u(c,`P`,`core`),...u(l,`PV`,`electiveCore`),...u(`BBAP20|Bakalářská práce|20|both|0|0|0`,`P`,`thesis`),...u(`B0B04B1K|Anglický jazyk B1 - klasifikovaný zápočet|0|both|0|0|0
B0B04B2Z|Anglický jazyk B2 - zkouška|0|both|0|0|0`,`P`,`english`),...u(`BAB37ZPR|Základy programování|6|winter|2|2|0
B3B33ALP|Algoritmy a programování|6|winter|2|2|0`,`PV`,`programming`),...u(`BAB31UBI|Úvod do bioinženýrství|4|winter|2|0|2
B2B15UELA|Úvod do elektrotechniky|4|winter|2|0|1`,`PV`,`introduction`)];for(let e of d)e.group===`electiveCore`&&(e.lectures=0,e.practices=0,e.labs=0,e.hoursKnown=!1),e.code===`BBPROJ4`&&(e.hoursKnown=!1);function f(){return{schemaVersion:2,courses:structuredClone(d),enrollments:[],plans:[{id:`main`,name:`Můj plán`,placements:{}}],activePlanId:`main`,settings:{name:`Moje studium`,workHours:20,weekBudget:null,lessonMinutes:45,targetCredits:180,confirmedProgramme:!1},official:{credits:null,average:null,weightedAverage:null,importedAt:null,source:``},migrations:[`limit-unset`,`anketa-nova`],updatedAt:new Date().toISOString()}}var p=`30018325`,m=40,h=[[/_BBIOBAP$/,`thesis`],[/_BBIOPV$/,`electiveCore`],[/_BBIOPROG$/,`programming`],[/_BBIOMP$/,`introduction`],[/_BZAJ$/,`english`],[/_BBIOP$/,`core`]];function g(e){return`https://kos.cvut.cz/course-syllabus/${encodeURIComponent(e)}`}function _(e,t){let n=e?.groups.find(e=>e.courseCodes.includes(t));return n?{role:n.role,group:h.find(([e])=>e.test(n.code))?.[1]??`other`}:null}function v(t,r){let{plan:i,existing:a,syncedAt:o}=r,s=_(i,t.code),c=a??{code:t.code,name:t.name,credits:t.credits,role:`V`,group:`other`,season:`unknown`,lectures:0,practices:0,labs:0,selfStudy:null,hoursKnown:!1,kosLink:g(t.code),surveyLink:``},l=t.extent.known?{lectures:t.extent.lectures,practices:t.extent.practices,labs:t.extent.labs,hoursKnown:!0,hoursSource:void 0}:a?.hoursSource===`user`?{lectures:c.lectures,practices:c.practices,labs:c.labs,hoursKnown:c.hoursKnown!==!1,hoursSource:`user`}:{lectures:c.lectures,practices:c.practices,labs:c.labs,hoursKnown:!1,hoursSource:void 0};return{...c,...l,name:t.name||c.name,nameEn:t.nameEn||void 0,credits:t.credits,role:s?.role??c.role,group:s?.group??c.group,season:t.season===`unknown`?c.season:t.season,range:t.extent.raw||void 0,completion:t.completion||void 0,webLink:t.webUrl||void 0,bkLink:t.bkUrl||void 0,requisites:t.requisites.length?t.requisites.slice(0,10):void 0,recommendedSemester:i?.recommendedSemester[t.code],offered:t.semesters.length?t.semesters.slice(0,6):void 0,kosLink:c.kosLink||g(t.code),surveyLink:!c.surveyLink||n(c.surveyLink)?e(t.code,t.semesters):c.surveyLink,syncedAt:o}}var y={name:`název`,credits:`kredity`,role:`role`,group:`skupina`,season:`období`,completion:`zakončení`,range:`rozsah`,lectures:`přednášky`,practices:`cvičení`,labs:`laboratoře`,hoursKnown:`ověření rozsahu`};function b(e,t){return t===`hoursKnown`?e.hoursKnown!==!1:e[t]??``}function x(e,t){return t===`completion`||t===`range`?!e[t]:t===`season`?e.season===`unknown`:t===`lectures`||t===`practices`||t===`labs`||t===`hoursKnown`?e.hoursKnown===!1:!1}function S(e,t,n,r){let i=new Map(t.courses.map(e=>[e.code,e]));for(let e of n)i.has(e.code)||i.set(e.code,e);let a=[],o=e.courses.map(e=>{let n=i.get(e.code);if(!n)return e;let o=v(n,{plan:t,existing:e,syncedAt:r.syncedAt}),s=Object.keys(y).filter(t=>b(e,t)!==b(o,t));if(s.length){let t=s.every(t=>x(e,t))?`filled`:`updated`;a.push({code:e.code,name:o.name,kind:t,fields:s.map(e=>y[e])})}return o}),s=new Set(o.map(e=>e.code));for(let e of t.courses){let n=_(t,e.code);s.has(e.code)||!n||n.role===`V`||(o.push(v(e,{plan:t,syncedAt:r.syncedAt})),a.push({code:e.code,name:e.name,kind:`added`,fields:[]}))}return{state:{...e,courses:o,catalogue:{source:`bilakniha`,planId:t.id,syncedAt:r.syncedAt,generatedAt:r.generatedAt}},changes:a}}function C(e,t=Date.now()){let n=e.catalogue;if(!n||n.planId!==`30018325`)return!0;let r=Date.parse(n.syncedAt);return!Number.isFinite(r)||t-r>864e5}function w(e){let t=t=>e.filter(e=>e.kind===t).length,n=[[t(`updated`),`upraveno`],[t(`filled`),`doplněno`],[t(`added`),`přidáno`]].filter(([e])=>e).map(([e,t])=>`${e} ${t}`);return n.length?n.join(`, `):`beze změn`}var T=class extends Error{};async function E(e){let t;try{t=await fetch(e,{headers:{Accept:`application/json`}})}catch{throw new T(`Katalog není dostupný. Jsi online?`)}let n=await t.json().catch(()=>null);if(!n)throw new T(`Katalogové API na této adrese neběží.`);if(!t.ok)throw new T(n.error||`Katalog vrátil chybu ${t.status}.`);return n}var D=null;function O(e=p,n=!1){if(!n&&D?.id===e)return D.value;let r=E(t(`api/plan?id=${encodeURIComponent(e)}`));return D={id:e,value:r},r.catch(()=>{D?.value===r&&(D=null)}),r}function k(e){return E(t(`api/course?code=${encodeURIComponent(e)}`))}async function A(e){let t=await O().catch(()=>null),n=new Date().toISOString(),r=t?.data.courses.find(t=>t.code===e);return r?{course:v(r,{plan:t.data,syncedAt:n}),inPlan:!!_(t.data,e)}:{course:v((await k(e)).data,{plan:t?.data,syncedAt:n}),inPlan:!1}}async function j(e,t,n){let r=[];for(let i=0;i<e.length;i+=t)r.push(...await Promise.allSettled(e.slice(i,i+t).map(n)));return r}async function M(e,t=!1){let n=await O(p,t),r=new Set(n.data.courses.map(e=>e.code)),i=(await j(e.courses.map(e=>e.code).filter(e=>!r.has(e)).slice(0,m),4,k)).flatMap(e=>e.status===`fulfilled`?[e.value.data]:[]);return{plan:n.data,extra:i,generatedAt:n.generatedAt}}async function N(e){return(await E(t(`api/search?q=${encodeURIComponent(e)}`))).results}var P=o(a(),1),F=i();function I({label:e,onClose:t,children:n,variant:r=`dialog`,wide:i=!1}){let a=(0,P.useRef)(null);return(0,P.useEffect)(()=>{let e=a.current;e&&!e.open&&e.showModal();let t=document.body.style.overflow;return document.body.style.overflow=`hidden`,()=>{document.body.style.overflow=t,e?.close()}},[]),(0,F.jsx)(`dialog`,{ref:a,"aria-label":e,className:r===`panel`?`panel`:`dialog ${i?`wide`:``}`,onCancel:e=>{e.preventDefault(),t()},onClick:e=>{if(e.target!==a.current)return;let n=a.current.getBoundingClientRect();(e.clientX<n.left||e.clientX>n.right||e.clientY<n.top||e.clientY>n.bottom)&&t()},children:n})}export{g as a,S as c,s as d,M as i,d as l,C as n,A as o,w as r,N as s,I as t,f as u};