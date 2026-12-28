import React,{createContext,useContext,useEffect,useState} from 'react';
import {api} from '../utils/api';
import {setWorkspaceNamespace} from '../utils/localStore';
export interface LocalUserProfile {uid:string;username:string;displayName:string;email?:string;photoURL?:string;role:'member'|'operator';createdAt:number}
interface AuthContextValue{
 user:LocalUserProfile|null;profile:{displayName:string;role:'member'|'operator';photoURL?:string;email?:string}|null;authReady:boolean;authBusy:boolean;authError:string|null;isLocked:boolean;isAdmin:boolean;showAuth:boolean;
 registerUser:(username:string,passkey:string,displayName:string,ownerToken?:string)=>Promise<void>;
 loginUser:(username:string,passkey:string)=>Promise<void>;openSignIn:()=>Promise<void>;closeSignIn:()=>void;signOutUser:()=>Promise<void>;lockSession:()=>void;unlockSession:(passkey:string)=>Promise<boolean>;clearAuthError:()=>void;
}
const AuthContext=createContext<AuthContextValue|null>(null);
export const AuthProvider:React.FC<{children:React.ReactNode}>=({children})=>{
 const [user,setUser]=useState<LocalUserProfile|null>(null),[authReady,setReady]=useState(false),[authBusy,setBusy]=useState(false),[authError,setError]=useState<string|null>(null),[showAuth,setShowAuth]=useState(false);
 const [lockedUsername,setLockedUsername]=useState<string|null>(null);
 const accept=(u:LocalUserProfile|null)=>{setWorkspaceNamespace(u?.uid||'guest');setUser(u);setShowAuth(false);};
 useEffect(()=>{api('/api/auth/me').then(d=>accept(d.user)).catch(e=>setError(e.message)).finally(()=>setReady(true));},[]);
 const authenticate=async(mode:string,username:string,passkey:string,displayName='',ownerToken='')=>{setBusy(true);setError(null);try{const d=await api('/api/auth/'+mode,{username,passkey,displayName,ownerToken});accept(d.user);setLockedUsername(null);}catch(e:any){setError(e.message);throw e;}finally{setBusy(false);}};
 const signOutUser=async()=>{try{await api('/api/auth/logout',{});accept(null);setLockedUsername(null);}catch(e:any){setError(e.message);}};
 const lockSession=()=>{if(!user)return;const username=user.username;void api('/api/auth/logout',{}).then(()=>{setLockedUsername(username);accept(null)}).catch(e=>setError(e.message));};
 const unlockSession=async(passkey:string)=>{if(!lockedUsername)return false;try{await authenticate('login',lockedUsername,passkey);return true}catch{return false}};
 return <AuthContext.Provider value={{user,profile:user,authReady,authBusy,authError,isLocked:!!lockedUsername,isAdmin:user?.role==='operator',showAuth,registerUser:(u,p,n,t)=>authenticate('register',u,p,n,t),loginUser:(u,p)=>authenticate('login',u,p),openSignIn:async()=>setShowAuth(true),closeSignIn:()=>setShowAuth(false),signOutUser,lockSession,unlockSession,clearAuthError:()=>setError(null)}}>{children}</AuthContext.Provider>;
};
export function useAuth(){const ctx=useContext(AuthContext);if(!ctx)throw new Error('Auth provider missing');return ctx;}
