// Portable bounded base64 conversions: no full-buffer atob/btoa.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const lookup=new Int16Array(128).fill(-1);for(let i=0;i<64;i++)lookup[alphabet.charCodeAt(i)]=i;
export function decode64(value){
 if(typeof value!=='string'||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw Error('Invalid file encoding');
 const out=new Uint8Array(value.length/4*3-(value.endsWith('==')?2:value.endsWith('=')?1:0));
 for(let i=0,j=0;i<value.length;i+=4){const n=(lookup[value.charCodeAt(i)]<<18)|(lookup[value.charCodeAt(i+1)]<<12)|((lookup[value.charCodeAt(i+2)]&63)<<6)|(lookup[value.charCodeAt(i+3)]&63);out[j++]=n>>16;if(j<out.length)out[j++]=n>>8;if(j<out.length)out[j++]=n;}
 return out;
}
export function encode64(bytes){let chunks=[],s='';for(let i=0;i<bytes.length;i+=3){const a=bytes[i],b=bytes[i+1]||0,c=bytes[i+2]||0,n=(a<<16)|(b<<8)|c;s+=alphabet[n>>18]+alphabet[(n>>12)&63]+(i+1<bytes.length?alphabet[(n>>6)&63]:'=')+(i+2<bytes.length?alphabet[n&63]:'=');if(s.length>=65536){chunks.push(s);s=''}}chunks.push(s);return chunks.join('')}
export async function boundedBytes(stream,max){const reader=stream.getReader(),parts=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error('File exceeds this operation’s processing budget. Use a smaller section.')}parts.push(value)}}finally{reader.releaseLock()}const out=new Uint8Array(size);let i=0;for(const x of parts){out.set(x,i);i+=x.length}return out;}
