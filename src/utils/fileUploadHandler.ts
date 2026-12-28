import JSZip from 'jszip';
import type {ChatAttachment} from '../types/chat';
import {parseZipBuffer} from './zipParser';
import {friendlyError} from './api';
export const MAX_ATTACHMENTS=50;
export const MAX_ATTACHMENT_BYTES=100*1024*1024;
export interface FileProcessResult{items:ChatAttachment[];errors:string[];logs:string[]}
function dataUrl(file:Blob):Promise<string>{return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(new Error('Unable to read file'));r.onload=()=>resolve(String(r.result));r.readAsDataURL(file)})}
const xml=(s:string)=>new DOMParser().parseFromString(s,'application/xml');
async function xlsx(file:File){
 const z=await JSZip.loadAsync(file),shared=z.file('xl/sharedStrings.xml');
 const strings=shared?Array.from(xml(await shared.async('string')).getElementsByTagName('si')).map(x=>Array.from(x.getElementsByTagName('t')).map(t=>t.textContent||'').join('')):[];
 const sheets=[];
 for(const name of Object.keys(z.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n))){
  const item=z.files[name];if((item as any)._data?.uncompressedSize>20*1024*1024){sheets.push({name,status:'Large sheet; use a CSV export of the relevant rows'});continue}
  const doc=xml(await item.async('string')),rows=Array.from(doc.getElementsByTagName('row')),sample=rows.slice(0,101).map(row=>{
   const result:Record<string,string>={};
   for(const c of Array.from(row.getElementsByTagName('c'))){const col=c.getAttribute('r')?.replace(/\d+/g,'')||String(Object.keys(result).length+1);const value=c.getElementsByTagName('v')[0]?.textContent||c.getElementsByTagName('t')[0]?.textContent||'';result[col]=c.getAttribute('t')==='s'?strings[Number(value)]||'':value}return result;
  });sheets.push({name,columns:sample[0]||{},sampleRows:sample.slice(1),rowCount:rows.length});
 }return {type:'spreadsheet',sheets};
}
async function upload(file:File,mime:string){const r=await fetch('/api/files/upload?'+new URLSearchParams({name:file.name,mime}),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});const d=await r.json();if(!r.ok)throw new Error(friendlyError(d.error,r.status));return d.r2_ref}
const mimeFor=(f:File)=>f.type||(/\.pdf$/i.test(f.name)?'application/pdf':/\.png$/i.test(f.name)?'image/png':/\.jpe?g$/i.test(f.name)?'image/jpeg':/\.webp$/i.test(f.name)?'image/webp':/\.mp4$/i.test(f.name)?'video/mp4':/\.wav$/i.test(f.name)?'audio/wav':/\.mp3$/i.test(f.name)?'audio/mpeg':'application/octet-stream');
export async function processLocalFiles(fileList:FileList|File[]|null,existingCount=0,providerProfile='auto'):Promise<FileProcessResult>{
 const items:ChatAttachment[]=[],errors:string[]=[],logs:string[]=[];
 if(!fileList)return {items,errors,logs};
 const remaining=Math.max(0,MAX_ATTACHMENTS-existingCount);
 if(fileList.length>remaining)errors.push('Choose fewer files or send the remaining files in another message.');
 for(const file of Array.from(fileList).slice(0,remaining)){
  const name=file.name,mimeType=mimeFor(file),lower=name.toLowerCase(),id=crypto.randomUUID();
  const item:ChatAttachment={id,name,mimeType,sizeBytes:file.size,kind:'binary',metadata:{lastModified:file.lastModified}};
  try{
   if(file.size>MAX_ATTACHMENT_BYTES)throw new Error('This file exceeds the platform upload size. Split the file or select the relevant part.');
   if(file.size>=60000||/\.(zip|xlsx)$/i.test(name))item.r2_ref=await upload(file,mimeType);
   if(lower.endsWith('.zip')){
    item.kind='zip';
    if(file.size<=24*1024*1024){
     const parsed=await parseZipBuffer(await file.arrayBuffer());let left=60000;
     item.structure={type:'zip',tree:parsed.files.map(f=>({path:f.filename,size:f.size,readable:f.isText})),entries:parsed.files.filter(f=>f.isText).flatMap(f=>{if(left<=0)return [];const text=f.content.slice(0,Math.min(8000,left));left-=text.length;return [{path:f.filename,text,truncated:text.length<f.content.length}]})};
     item.textContent=parsed.summaryText.slice(0,12000);
    }else item.metadata={...item.metadata,extraction:'Large archive stored; inspect individual smaller archive sections.'};
   }else if(lower.endsWith('.xlsx')){item.kind='text';if(file.size<=24*1024*1024)item.structure=await xlsx(file);else item.metadata={...item.metadata,extraction:'Large workbook stored; attach relevant CSV or sheet export.'};}
   else if(mimeType.startsWith('text/')||/\.(txt|md|srt|vtt|json|csv|tsv|ts|tsx|js|jsx|py|html|css|yml|yaml|xml|log|sql|go|rs|java|cs|c|cpp|h|toml|ini|sh|bat|cmd)$/i.test(name)){
    item.kind='text';item.textContent=await file.slice(0,60000).text();item.metadata={...item.metadata,previewOnly:file.size>60000};
   }else if(/^(image|audio|video)\//.test(mimeType)||mimeType==='application/pdf'){
    item.kind=mimeType.startsWith('image/')?'image':mimeType.startsWith('audio/')?'audio':mimeType==='application/pdf'?'pdf':'video';
    if(!item.r2_ref){const url=await dataUrl(file);item.dataBase64=url.split(',')[1];if(item.kind==='image')item.previewUrl=url;}
    else if(item.kind==='image')item.previewUrl=URL.createObjectURL(file);
    if(item.kind==='image'){try{const image=await createImageBitmap(file);item.metadata={...item.metadata,width:image.width,height:image.height};image.close()}catch{}}
   }else{if(!item.r2_ref)item.r2_ref=await upload(file,mimeType);}
   items.push(item);logs.push('Prepared structured attachment: '+name+(item.r2_ref?' (private stored reference)':''));
  }catch(e:any){errors.push(name+': '+(e.message||'Unable to prepare this file'))}
 }
 return {items,errors,logs};
}
