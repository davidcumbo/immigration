import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
const root=process.cwd();
const mocks={
 AuthContext:'export const useAuth=()=>({session:{user:{id:"viewer"}}});',
 ToastContext:'export const useToast=()=>({addToast:()=>{}});',
 LanguageContext:'const labels={accompany:"Acompanhar",accompanying:"Acompanhando",stopAccompanying:"Deixar de acompanhar",communitySuggestionJoin:"Entrar",members:"membros"};export const useLanguage=()=>({language:"pt",t:key=>labels[key]||"Sugest?o para ti"});',
 useAccompanyRelationship:'export const useAccompanyRelationship=id=>({isAccompanying:id==="following",busy:false,accompany:async()=>{},unaccompany:async()=>{}});',
 signals:'export const recordImpressions=()=>{};export const recordRecEvent=()=>{};'
};
const source=`
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { SuggestedPersonCard } from './src/components/PeopleSuggestions';
import { SuggestedCommunityCard } from './src/components/CommunitySuggestions';
const people=[{id:'new',name:'Grace Anatole NZOUZI Kounounga',reason:'recent'}, {id:'following',name:'Alexandre Manuel Rodrigues dos Santos',reason:'recent'}];
const community={flag:String.fromCodePoint(0x1f1e6,0x1f1f4),id:'community',name:'Comunidade Internacional de Empreendedores',description:'Pessoas que partilham interesses',members:123456,reason:'recent'};
export function markup(){return renderToStaticMarkup(<MemoryRouter>{[false,true].map(compact=><section key={String(compact)} data-layout={compact?'rows':'rail'}><ul className={compact?'min-w-0':'suggestion-rail flex gap-3 overflow-x-auto pb-3'}>{people.map(person=><SuggestedPersonCard key={person.id} person={person} compact={compact} onDismiss={()=>{}}/>)}<SuggestedCommunityCard community={community} compact={compact} onDismiss={()=>{}} onJoin={()=>{}} busy={false}/></ul></section>)}</MemoryRouter>);}
`;
const bundled=await build({stdin:{contents:source,sourcefile:'suggestion-preview.tsx',loader:'tsx',resolveDir:root},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,define:{'import.meta.env':'{}'},plugins:[{name:'preview-contexts',setup(b){b.onResolve({filter:/\/(AuthContext|LanguageContext|ToastContext|useAccompanyRelationship|signals)$/},args=>{const name=args.path.split('/').at(-1);return mocks[name]?{path:name,namespace:'preview'}:undefined;});b.onLoad({filter:/.*/,namespace:'preview'},args=>({contents:mocks[args.path],loader:'js'}));}}]});
const bundlePath=path.join(root,'audit/suggestion-responsive-render.cjs');fs.writeFileSync(bundlePath,bundled.outputFiles[0].contents);
const {markup}=createRequire(import.meta.url)(bundlePath);
const css=fs.readdirSync('dist/assets').find(n=>/^socialMain-.*\.css$/.test(n));
if(!css)throw new Error('Missing production CSS');
const cssPath=path.join(root,'dist/assets',css);
const cssText=fs.readdirSync('dist/assets').filter(n=>/^(main|socialMain)-.*\.css$/.test(n)).sort().map(n=>fs.readFileSync(path.join(root,'dist/assets',n),'utf8')).join('\n').replace(/url\((["']?)([^)"']+)\1\)/g,(match,quote,asset)=>/^(data:|https?:|\/\/)/.test(asset)?match:'url("'+pathToFileURL(asset.startsWith('/')?path.join(root,'dist',asset.slice(1)):path.resolve(path.dirname(cssPath),asset)).href+'")');
const previewCss=path.join(root,'audit/suggestion-responsive-preview.css');fs.writeFileSync(previewCss,cssText);
const cssUrl=pathToFileURL(previewCss).href;
const frame='<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="'+cssUrl+'"><style>html,body{margin:0;min-width:0}body{padding:12px}section+section{margin-top:16px}</style></head><body><div id="root"><main class="ui-page">'+markup()+'</main></div></body></html>';
const html=`<!doctype html><html><head><meta charset="utf-8"><title>Responsive suggestion preview</title></head><body><pre id="results">pending</pre><div id="frames"></div><script>
const widths=[320,360,375,390,414,430,640,1024];
for(const width of widths){const frame=document.createElement('iframe');frame.width=width;frame.height=640;frame.style.border='0';frame.dataset.width=width;frame.srcdoc=${JSON.stringify(frame)};document.getElementById('frames').append(frame);}
window.addEventListener('load',async()=>{await Promise.all([...document.querySelectorAll('iframe')].map(frame=>frame.contentDocument.fonts.ready));setTimeout(()=>{try{
const results=[...document.querySelectorAll('iframe')].map(frame=>{const doc=frame.contentDocument;const win=frame.contentWindow;const rail=doc.querySelector('.suggestion-rail');const scrollStyle=win.getComputedStyle(rail);const barStyle=win.getComputedStyle(rail,'::-webkit-scrollbar');return {width:win.innerWidth,scrollbarCorrect:scrollStyle.overflowX==='auto'&&(win.innerWidth<=767?scrollStyle.scrollbarWidth==='none'&&barStyle.display==='none':barStyle.height==='3px'),pageFits:doc.documentElement.scrollWidth<=doc.documentElement.clientWidth+1,cards:[...doc.querySelectorAll('li')].map(card=>{const button=card.querySelector('button');const name=card.querySelector('p[title]');const label=button.querySelector('span');const box=card.getBoundingClientRect();const action=button.getBoundingClientRect();return {layout:card.closest('section').dataset.layout,label:label.textContent,nameFont:parseFloat(win.getComputedStyle(name).fontSize),buttonFont:parseFloat(win.getComputedStyle(button).fontSize),fontFamily:win.getComputedStyle(name).fontFamily,buttonWidth:action.width,buttonHeight:action.height,bottomInset:box.bottom-action.bottom,borderWidth:parseFloat(win.getComputedStyle(button).borderTopWidth),buttonFits:action.left>=box.left-1&&action.right<=box.right+1&&action.top>=box.top&&action.bottom<=box.bottom-4,labelFits:label.scrollWidth<=label.clientWidth+1,nameSingleLine:win.getComputedStyle(name).whiteSpace==='nowrap'&&name.getBoundingClientRect().height<=parseFloat(win.getComputedStyle(name).lineHeight)+1,cardFits:card.scrollWidth<=card.clientWidth+1&&card.scrollHeight<=card.clientHeight+1};})};});
document.getElementById('results').textContent=JSON.stringify({results});
}catch(error){document.getElementById('results').textContent=JSON.stringify({error:String(error)});}},250);});
</script></body></html>`;
const htmlPath=path.join(root,'audit/suggestion-responsive-preview.html');fs.writeFileSync(htmlPath,html);
const profile=fs.mkdtempSync(path.join(root,'audit/suggestion-edge-'));
const browser=spawnSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--allow-file-access-from-files','--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','--window-size=1500,2100','--screenshot='+path.join(root,'audit/suggestion-containment-preview.png'),pathToFileURL(htmlPath).href],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:8000000});
fs.writeFileSync('audit/suggestion-responsive-browser.log',browser.stderr||'');
fs.writeFileSync('audit/suggestion-responsive-dom.html',browser.stdout||'');
if(browser.error)throw browser.error;
const raw=browser.stdout.match(/<pre id="results">([\s\S]*?)<\/pre>/)?.[1];
if(!raw||raw==='pending')throw new Error('Browser did not finish measuring the cards');
const result=JSON.parse(raw.replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>'));
fs.writeFileSync('audit/suggestion-responsive-measurements.json',JSON.stringify(result,null,2));
if(result.error)throw new Error(result.error);
console.log(JSON.stringify(result));
if(result.results.some(view=>!view.pageFits||!view.scrollbarCorrect||view.cards.some(card=>!card.buttonFits||!card.cardFits||!card.labelFits||!card.nameSingleLine)))throw new Error('Responsive card overflow detected');
const small=result.results.find(view=>view.width===320).cards,big=result.results.find(view=>view.width===430).cards;
if(!(small[0].nameFont<big[0].nameFont&&small[0].buttonFont<big[0].buttonFont))throw new Error('Typography did not adapt to the mobile width');
console.log('Responsive browser checks passed.');
