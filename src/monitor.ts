// Two weighting filters per channel. The comparison gain belongs to playback only.
// Short term energy is an estimate, not integrated programme loudness.
import {weighting} from './meter'
export class ListenerMatch {
  private coeff:number[]
  private z=new Float64Array(16)
  private smooth:number
  private attack:number
  private dryPower=0
  private wetPower=0
  private dryTarget=1
  private wetTarget=1
  private count=0
  dry=1
  wet=1
  constructor(sr:number){
    this.coeff=weighting(sr)
    this.smooth=1-Math.exp(-1/(sr*.075))
    this.attack=1-Math.exp(-1/(sr*.4))
  }
  reset(){
    this.z.fill(0);this.count=0
    this.dryPower=this.wetPower=0
    this.dryTarget=this.wetTarget=this.dry=this.wet=1
  }
  private power(x:number,i:number){
    const c=this.coeff,z=this.z
    const v=c[0]*x+z[i]
    z[i]=c[1]*x-c[3]*v+z[i+1];z[i+1]=c[2]*x-c[4]*v
    const y=v+z[i+2]
    z[i+2]=z[i+3]-2*v-c[5]*y;z[i+3]=v-c[6]*y
    return y*y
  }
  update(dryL:number,dryR:number,wetL:number,wetR:number,enabled:boolean){
    this.dryPower+=this.attack*(this.power(dryL,0)+this.power(dryR,4)-this.dryPower)
    this.wetPower+=this.attack*(this.power(wetL,8)+this.power(wetR,12)-this.wetPower)
    if((++this.count&255)===0){
      const ratio=enabled&&Math.min(this.dryPower,this.wetPower)>1e-7?
        Math.min(2,Math.max(.5,Math.sqrt(this.dryPower/this.wetPower))):1
      // Attenuate only. A quiet passage or muted channel must not push the other signal up.
      this.wetTarget=Math.min(1,ratio)
      this.dryTarget=Math.min(1,1/ratio)
    }
    this.dry+=this.smooth*(this.dryTarget-this.dry)
    this.wet+=this.smooth*(this.wetTarget-this.wet)
  }
}
