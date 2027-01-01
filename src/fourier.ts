import FFT from 'fft.js'

// Bluestein's chirp convolution makes Apollo's non-power-of-two 20 ms
// frames compatible with the radix-4 FFT used by the rest of the studio.
export class RealDFT {
  private fft:FFT
  private chirp:Float64Array
  private kernel:Float64Array
  private a:Float64Array
  private b:Float64Array
  constructor(readonly size:number){
    let n=1
    while(n<size*2-1)n*=2
    const fft=this.fft=new FFT(n)
    const a=this.a=new Float64Array(n*2)
    this.b=new Float64Array(n*2)
    this.chirp=new Float64Array(size*2)
    for(let j=0;j<size;j++){
      const angle=Math.PI*(j*j%(2*size))/size
      this.chirp[2*j]=a[2*j]=Math.cos(angle)
      this.chirp[2*j+1]=a[2*j+1]=Math.sin(angle)
      if(j>0){a[2*(n-j)]=a[2*j];a[2*(n-j)+1]=a[2*j+1]}
    }
    this.kernel=new Float64Array(n*2)
    fft.transform(this.kernel,a)
  }
  transform(input:Float64Array,output:Float64Array,inverse=false){
    const c=this.chirp, a=this.a, b=this.b, kernel=this.kernel
    const scale=inverse?1/this.size:1
    a.fill(0)
    for(let p=0;p<c.length;p+=2){
      const x=input[p], y=inverse?-input[p+1]:input[p+1]
      a[p]=x*c[p]+y*c[p+1]
      a[p+1]=y*c[p]-x*c[p+1]
    }
    this.fft.transform(b,a)
    for(let p=0;p<b.length;p+=2){
      const x=b[p],y=b[p+1]
      b[p]=x*kernel[p]-y*kernel[p+1]
      b[p+1]=x*kernel[p+1]+y*kernel[p]
    }
    this.fft.inverseTransform(a,b)
    for(let p=0;p<c.length;p+=2){
      output[p]=(a[p]*c[p]+a[p+1]*c[p+1])*scale
      output[p+1]=(a[p+1]*c[p]-a[p]*c[p+1])*(inverse?-scale:1)
    }
  }
}
