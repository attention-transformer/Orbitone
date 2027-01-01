declare const ORBIT_WORKLET:string, ORBIT_ANALYZER:string, ORBIT_RENDER:string, ORBIT_AI:string
declare const ORBIT_DEMOS:Record<string,string>
declare const ORBIT_ART:Record<string,string>
declare const ORBIT_BUILD:string
declare const ORBIT_FLAC:string, ORBIT_ZIP:string
declare const ORBIT_FALLBACK:string
interface Window {
  __orbitAssets?: Record<string,string|{size:number;parts:number;gzip:boolean;data:string}>
  webkitAudioContext?:typeof AudioContext
}
