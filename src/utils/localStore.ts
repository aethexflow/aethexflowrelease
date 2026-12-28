// Every local browser workspace is isolated by the authenticated account.
let namespace='guest';
export const setWorkspaceNamespace=(uid:string)=>{namespace=uid;};
export const localStore={
  getItem:(key:string)=>localStorage.getItem('af5:'+namespace+':'+key),
  setItem:(key:string,value:string)=>localStorage.setItem('af5:'+namespace+':'+key,value),
  removeItem:(key:string)=>localStorage.removeItem('af5:'+namespace+':'+key),
};
