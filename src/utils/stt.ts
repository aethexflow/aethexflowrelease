import {resolveCommand} from './api';
export async function transcribeAudioBlob(audioBlob:Blob):Promise<string>{
 const form=new FormData();form.append('audio',audioBlob,'recording.webm');
 const res=await fetch('/api/stt/transcribe',{method:'POST',body:form});const initial=await res.json();
 if(!res.ok)throw new Error(initial.error);const data=await resolveCommand(initial);
 if(typeof data.text!=='string')throw new Error('No transcription returned');return data.text;
}
