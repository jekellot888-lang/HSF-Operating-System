import {useState,useEffect} from 'react';
interface Prompt extends Event {prompt:()=>Promise<void>}
let pending:Prompt|null=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();pending=e as Prompt});
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>undefined);
export function Install(){
 const [show,toggle]=useState(false);
 const [installed,set]=useState(matchMedia('(display-mode: standalone)').matches);
 useEffect(()=>{const done=()=>set(true);window.addEventListener('appinstalled',done);return()=>window.removeEventListener('appinstalled',done)},[]);
 if(installed)return null;
 return <div className="install"><button aria-expanded={show} onClick={async()=>{if(pending){const p=pending;pending=null;await p.prompt()}else toggle(!show)}}>Install app</button>
 {show&&<div className="how"><strong>Install HSF Group OS</strong><p>In Chrome or Edge, open the browser menu and choose Install app. On iPhone, open Safari, tap Share, then Add to Home Screen.</p>
 {location.hostname==='localhost'&&<p>This preview runs on this PC. A phone needs the hosted HTTPS address.</p>}<button onClick={()=>toggle(false)}>Close</button></div>}</div>
}