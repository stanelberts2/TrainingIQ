import {Decoder,Stream} from "npm:@garmin/fitsdk@21.217.0";
import {unzipSync} from "npm:fflate@0.8.2";
export function decodeFitArchive(bytes:Uint8Array,maxSize:number){
 let fit=bytes;
 if(bytes[0]===0x50&&bytes[1]===0x4b){
  let selected=0,total=0;
  const files=unzipSync(bytes,{filter:file=>{
   if(!/\.fit$/i.test(file.name))return false;
   selected++;total+=file.originalSize;
   if(selected>1||total>maxSize)throw Error("too_large");
   return true;
  }});
  const entries=Object.values(files);
  if(entries.length!==1)throw Error("invalid_fit");fit=entries[0];
 }
 if(fit.byteLength>maxSize)throw Error("too_large");
 const decoder=new Decoder(Stream.fromArrayBuffer(fit.slice().buffer));
 if(!decoder.isFIT()||!decoder.checkIntegrity())throw Error("invalid_fit");
 const {messages,errors}=decoder.read({mergeHeartRates:false,includeUnknownData:false});
 if(errors.length)throw Error("invalid_fit");
 return {laps:messages.lapMesgs??[],records:messages.recordMesgs??[],events:messages.eventMesgs??[]};
}
