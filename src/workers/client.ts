import type {Request} from './protocol';
export type BridgeRequest=Omit<Request,'id'> & Record<string,unknown>;
export type BridgeMessage={type:'ready'}|{type:'fatal';error:string}|
  {type:'progress';id:number;kind:string;progress:number}|
  {type:'result'|'error';id:number;revision:number;kind:string;workerMs?:number;value?:unknown;error?:string};
export function createWorker(receive:(m:BridgeMessage)=>void) {
  const worker=new Worker(new URL('./lab.worker.ts',import.meta.url),{type:'module'});
  let seq=0;
  worker.onmessage=(message:MessageEvent<BridgeMessage>)=>receive(message.data);
  worker.onerror=(e)=>receive({type:'fatal',error:e.message||'Worker initialization failed.'});
  return {
    send(request:BridgeRequest){const id=++seq;worker.postMessage({...request,id});return id;},
    stop(){worker.terminate();}
  };
}
