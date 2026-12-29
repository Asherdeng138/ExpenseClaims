/*
 * Offline receipt OCR shared by the Android WebView and the Windows Electron app.
 * PP-OCRv6 text detection (DB) + recognition (CTC) running on ONNX Runtime (native on Windows, WASM on Android),
 * plus receipt-area detection and perspective correction for automatic cropping.
 * Images are {data: Uint8ClampedArray RGBA, width, height}. No network access.
 */
(function(root){
  'use strict';
  const DET_THRESH=0.2,BOX_THRESH=0.45,UNCLIP=1.4,MAX_CANDIDATES=3000;
  const REC_H=48;
  // detSide: longest side given to text detection. Characters are always read from the original pixels.
  const TUNING={detSide:1280,recMinW:160,rereadBelow:0.95,dropScore:0.5,smooth:4};
  const MEAN=[0.485,0.456,0.406],STD=[0.229,0.224,0.225];

  // ---------- geometry ----------
  function convexHull(pts){
    if(pts.length<3)return pts.slice();
    pts=pts.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
    const lower=[],upper=[];
    for(const p of pts){while(lower.length>=2&&cross(lower[lower.length-2],lower[lower.length-1],p)<=0)lower.pop();lower.push(p);}
    for(let i=pts.length-1;i>=0;i--){const p=pts[i];while(upper.length>=2&&cross(upper[upper.length-2],upper[upper.length-1],p)<=0)upper.pop();upper.push(p);}
    upper.pop();lower.pop();return lower.concat(upper);
  }
  // Minimum-area rectangle around points (rotating calipers over the hull).
  function minAreaRect(pts){
    const hull=convexHull(pts);
    if(hull.length===1)return {center:hull[0],w:0,h:0,angle:0};
    let best=null;
    for(let i=0;i<hull.length;i++){
      const a=hull[i],b=hull[(i+1)%hull.length],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);if(!len)continue;
      const ux=dx/len,uy=dy/len;let minU=Infinity,maxU=-Infinity,minV=Infinity,maxV=-Infinity;
      for(const p of hull){const u=p[0]*ux+p[1]*uy,v=-p[0]*uy+p[1]*ux;if(u<minU)minU=u;if(u>maxU)maxU=u;if(v<minV)minV=v;if(v>maxV)maxV=v;}
      const area=(maxU-minU)*(maxV-minV);
      if(!best||area<best.area){const cu=(minU+maxU)/2,cv=(minV+maxV)/2;best={area,center:[cu*ux-cv*uy,cu*uy+cv*ux],w:maxU-minU,h:maxV-minV,ux,uy};}
    }
    if(!best){const xs=hull.map(p=>p[0]),ys=hull.map(p=>p[1]);return {center:[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2],w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys),ux:1,uy:0};}
    return best;
  }
  function rectPoints(r,grow=0){
    const w=r.w/2+grow,h=r.h/2+grow,ux=r.ux??1,uy=r.uy??0,[cx,cy]=r.center;
    return [[-w,-h],[w,-h],[w,h],[-w,h]].map(([u,v])=>[cx+u*ux-v*uy,cy+u*uy+v*ux]);
  }
  // PaddleOCR get_mini_boxes ordering: tl, tr, br, bl.
  function orderMini(points){
    const p=points.slice().sort((a,b)=>a[0]-b[0]);
    const [i1,i4]=p[1][1]>p[0][1]?[0,1]:[1,0],[i2,i3]=p[3][1]>p[2][1]?[2,3]:[3,2];
    return [p[i1],p[i2],p[i3],p[i4]];
  }
  function orderClockwise(pts){
    const s=pts.map(p=>p[0]+p[1]),d=pts.map(p=>p[1]-p[0]);
    const tl=pts[s.indexOf(Math.min(...s))],br=pts[s.indexOf(Math.max(...s))];
    const rest=pts.filter(p=>p!==tl&&p!==br);if(rest.length!==2)return pts;
    const [tr,bl]=rest[0][1]-rest[0][0]<rest[1][1]-rest[1][0]?[rest[0],rest[1]]:[rest[1],rest[0]];
    return [tl,tr,br,bl];
  }
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  // Homography mapping unit-square-like dst rectangle corners to src quad.
  function homography(src,dst){
    // Solve H such that dst -> src (8 unknowns).
    const A=[],B=[];
    for(let i=0;i<4;i++){const [x,y]=dst[i],[u,v]=src[i];
      A.push([x,y,1,0,0,0,-u*x,-u*y]);B.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);B.push(v);}
    const n=8;for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;
      [A[c],A[p]]=[A[p],A[c]];[B[c],B[p]]=[B[p],B[c]];const piv=A[c][c]||1e-12;
      for(let r=0;r<n;r++){if(r===c)continue;const f=A[r][c]/piv;if(!f)continue;for(let k=c;k<n;k++)A[r][k]-=f*A[c][k];B[r]-=f*B[c];}}
    const h=B.map((b,i)=>b/(A[i][i]||1e-12));return [...h,1];
  }
  function sampler(img){
    const {data,width:W,height:H}=img;
    return (x,y,out)=>{
      x=Math.min(Math.max(x,0),W-1);y=Math.min(Math.max(y,0),H-1);
      const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,W-1),y1=Math.min(y0+1,H-1),fx=x-x0,fy=y-y0;
      const i00=(y0*W+x0)*4,i10=(y0*W+x1)*4,i01=(y1*W+x0)*4,i11=(y1*W+x1)*4;
      for(let c=0;c<3;c++)out[c]=(data[i00+c]*(1-fx)+data[i10+c]*fx)*(1-fy)+(data[i01+c]*(1-fx)+data[i11+c]*fx)*fy;
    };
  }
  // Warp quad [tl,tr,br,bl] of img into an upright W x H RGBA image.
  function warpQuad(img,quad,W,H){
    W=Math.max(1,Math.round(W));H=Math.max(1,Math.round(H));
    const h=homography(quad,[[0,0],[W-1,0],[W-1,H-1],[0,H-1]]),s=sampler(img),out=new Uint8ClampedArray(W*H*4),px=[0,0,0];
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const z=h[6]*x+h[7]*y+h[8];s((h[0]*x+h[1]*y+h[2])/z,(h[3]*x+h[4]*y+h[5])/z,px);const i=(y*W+x)*4;out[i]=px[0];out[i+1]=px[1];out[i+2]=px[2];out[i+3]=255;}
    return {data:out,width:W,height:H};
  }
  function quadSize(q){return {w:Math.max(dist(q[0],q[1]),dist(q[3],q[2])),h:Math.max(dist(q[0],q[3]),dist(q[1],q[2]))};}

  // ---------- detection ----------
  // Bilinear resize; averages neighbouring samples when shrinking, so thin and dot-matrix strokes survive.
  function detInput(img,maxSide,smooth){
    const {data,width:w,height:h}=img,ratio=Math.min(maxSide/Math.max(w,h),Math.max(1,736/Math.min(w,h)));
    const rw=Math.max(32,Math.round(w*ratio/32)*32),rh=Math.max(32,Math.round(h*ratio/32)*32),plane=rw*rh,t=new Float32Array(3*plane);
    const axis=(n,size)=>{const step=size/n,k=Math.min(smooth,Math.max(1,Math.round(step))),lo=new Int32Array(n*k),hi=new Int32Array(n*k),f=new Float32Array(n*k);
      for(let i=0;i<n;i++)for(let j=0;j<k;j++){const v=Math.min(size-1,Math.max(0,(i+(j+0.5)/k)*step-0.5)),a=Math.floor(v),q=i*k+j;lo[q]=a;hi[q]=Math.min(a+1,size-1);f[q]=v-a;}
      return {k,lo,hi,f};};
    const X=axis(rw,w),Y=axis(rh,h),n=X.k*Y.k,row=new Float32Array(3*rw);
    for(let y=0;y<rh;y++){
      row.fill(0);
      for(let j=0;j<Y.k;j++){const q=y*Y.k+j,a=Y.lo[q]*w,b=Y.hi[q]*w,fy=Y.f[q],gy=1-fy;
        for(let x=0,p=0;x<rw;x++)for(let i=0;i<X.k;i++,p++){const l=X.lo[p],r=X.hi[p],fx=X.f[p],w00=(1-fx)*gy,w10=fx*gy,w01=(1-fx)*fy,w11=fx*fy,i00=(a+l)*4,i10=(a+r)*4,i01=(b+l)*4,i11=(b+r)*4;
          row[x]+=data[i00]*w00+data[i10]*w10+data[i01]*w01+data[i11]*w11;
          row[rw+x]+=data[i00+1]*w00+data[i10+1]*w10+data[i01+1]*w01+data[i11+1]*w11;
          row[2*rw+x]+=data[i00+2]*w00+data[i10+2]*w10+data[i01+2]*w01+data[i11+2]*w11;}}
      // Model expects BGR channel order.
      const o=y*rw;for(let x=0;x<rw;x++){t[o+x]=(row[2*rw+x]/n/255-MEAN[0])/STD[0];t[plane+o+x]=(row[rw+x]/n/255-MEAN[1])/STD[1];t[2*plane+o+x]=(row[x]/n/255-MEAN[2])/STD[2];}
    }
    return {tensor:t,rw,rh};
  }
  function boxesFromMap(prob,mw,mh,dw,dh){
    const n=mw*mh,label=new Int32Array(n),boxes=[];let next=0;const stack=new Int32Array(n);
    for(let start=0;start<n&&next<MAX_CANDIDATES;start++){
      if(label[start]||prob[start]<=DET_THRESH)continue;
      next++;let sp=0;stack[sp++]=start;label[start]=next;const rows=new Map();
      while(sp){const p=stack[--sp],x=p%mw,y=(p-x)/mw;const r=rows.get(y);if(r){if(x<r[0])r[0]=x;if(x>r[1])r[1]=x;}else rows.set(y,[x,x]);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=mw||ny>=mh)continue;const q=ny*mw+nx;if(!label[q]&&prob[q]>DET_THRESH){label[q]=next;stack[sp++]=q;}}}
      const pts=[];for(const [y,[a,b]] of rows){pts.push([a,y]);if(b!==a)pts.push([b,y]);}
      const r=minAreaRect(pts);if(Math.min(r.w,r.h)<3)continue;
      const quad=rectPoints(r);
      // Mean probability inside the box ("fast" score).
      const xs=quad.map(p=>p[0]),ys=quad.map(p=>p[1]),x0=Math.max(0,Math.floor(Math.min(...xs))),x1=Math.min(mw-1,Math.ceil(Math.max(...xs))),y0=Math.max(0,Math.floor(Math.min(...ys))),y1=Math.min(mh-1,Math.ceil(Math.max(...ys)));
      let sum=0,cnt=0;const inside=(px,py)=>{for(let i=0;i<4;i++){const a=quad[i],b=quad[(i+1)%4];if((b[0]-a[0])*(py-a[1])-(b[1]-a[1])*(px-a[0])<-1e-6)return false;}return true;};
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(inside(x,y)){sum+=prob[y*mw+x];cnt++;}
      const score=cnt?sum/cnt:0;if(score<BOX_THRESH)continue;
      const d=r.w*r.h*UNCLIP/(2*(r.w+r.h)),grown={...r,w:r.w+2*d,h:r.h+2*d};if(Math.min(grown.w,grown.h)<5)continue;
      const box=orderMini(rectPoints(grown)).map(([x,y])=>[Math.min(dw,Math.max(0,Math.round(x/mw*dw))),Math.min(dh,Math.max(0,Math.round(y/mh*dh)))]);
      const o=orderClockwise(box);if(dist(o[0],o[1])<=3||dist(o[0],o[3])<=3)continue;
      boxes.push({points:o,score});
    }
    // Reading order: top to bottom, then left to right within ~10px.
    boxes.sort((a,b)=>a.points[0][1]-b.points[0][1]||a.points[0][0]-b.points[0][0]);
    for(let i=0;i<boxes.length-1;i++)for(let j=i;j>=0;j--){if(Math.abs(boxes[j+1].points[0][1]-boxes[j].points[0][1])<10&&boxes[j+1].points[0][0]<boxes[j].points[0][0]){[boxes[j],boxes[j+1]]=[boxes[j+1],boxes[j]];}else break;}
    return boxes;
  }
  const inQuad=(q,[x,y])=>q.every((a,i)=>{const b=q[(i+1)%4];return (b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0])>=0;});
  const centre=b=>[b.points.reduce((s,p)=>s+p[0],0)/4,b.points.reduce((s,p)=>s+p[1],0)/4];

  // ---------- recognition ----------
  // Corner order that makes text upright: 90 = page must turn clockwise, 270 = counter-clockwise.
  const TURN={0:[0,1,2,3],90:[3,0,1,2],180:[2,3,0,1],270:[1,2,3,0]};
  const turned=(q,deg)=>TURN[deg].map(i=>q[i]);
  const isTall=b=>dist(b.points[0],b.points[3])>=1.5*dist(b.points[0],b.points[1]);
  function recCrops(boxes,turn){
    // On an upright page a tall box is vertical text: rotate it like PaddleOCR (np.rot90).
    return boxes.map(b=>{const q=turned(b.points,turn||(isTall(b)?270:0)),{w,h}=quadSize(q);return {q,w:Math.max(1,w),h:Math.max(1,h)};});
  }
  function recTensor(img,c,imgW,smooth){
    const {data,width:W,height:H}=img,plane=REC_H*imgW,t=new Float32Array(3*plane);
    const rw=Math.min(imgW,Math.ceil(REC_H*c.w/c.h)),h=homography(c.q,[[0,0],[rw,0],[rw,REC_H],[0,REC_H]]),k=Math.min(smooth,Math.max(1,Math.round(c.h/REC_H))),scale=1/(k*k*127.5);
    for(let v=0;v<REC_H;v++)for(let u=0;u<rw;u++){
      let r=0,g=0,b=0;
      for(let j=0;j<k;j++)for(let i=0;i<k;i++){
        const du=u+(i+0.5)/k,dv=v+(j+0.5)/k,z=h[6]*du+h[7]*dv+1;
        let x=(h[0]*du+h[1]*dv+h[2])/z-0.5,y=(h[3]*du+h[4]*dv+h[5])/z-0.5;
        x=x<0?0:x>W-1?W-1:x;y=y<0?0:y>H-1?H-1:y;
        const x0=x|0,y0=y|0,fx=x-x0,fy=y-y0,i00=(y0*W+x0)*4,i10=x0<W-1?i00+4:i00,dn=y0<H-1?W*4:0,i01=i00+dn,i11=i10+dn,w00=(1-fx)*(1-fy),w10=fx*(1-fy),w01=(1-fx)*fy,w11=fx*fy;
        r+=data[i00]*w00+data[i10]*w10+data[i01]*w01+data[i11]*w11;g+=data[i00+1]*w00+data[i10+1]*w10+data[i01+1]*w01+data[i11+1]*w11;b+=data[i00+2]*w00+data[i10+2]*w10+data[i01+2]*w01+data[i11+2]*w11;
      }
      const o=v*imgW+u;t[o]=b*scale-1;t[o+plane]=g*scale-1;t[o+2*plane]=r*scale-1;
    }
    return t;
  }
  function ctcDecode(out,dims,chars){
    const [,T,C]=dims;let text='',conf=0,k=0,prev=-1;
    for(let t=0;t<T;t++){const off=t*C;let best=0,bv=-Infinity;for(let c=0;c<C;c++){const v=out[off+c];if(v>bv){bv=v;best=c;}}
      if(best!==0&&best!==prev){text+=chars[best]??'';conf+=bv;k++;}prev=best;}
    return {text,score:k?conf/k:0};
  }
  function joinRows(lines){
    const items=lines.map(l=>{const ys=l.points.map(p=>p[1]),xs=l.points.map(p=>p[0]);return {top:Math.min(...ys),bottom:Math.max(...ys),left:Math.min(...xs),text:l.text};})
      .sort((a,b)=>(a.top+a.bottom)/2-(b.top+b.bottom)/2),rows=[];
    for(const it of items){const c=(it.top+it.bottom)/2,h=it.bottom-it.top,last=rows[rows.length-1];
      if(last&&Math.abs(c-last.c)<Math.max(h,last.h)*0.5){last.items.push(it);last.c=(last.c*(last.items.length-1)+c)/last.items.length;}
      else rows.push({c,h,items:[it]});}
    return rows.map(r=>r.items.sort((a,b)=>a.left-b.left).map(i=>i.text).join(' ')).join('\n');
  }

  // ---------- receipt area (automatic crop) ----------
  // The receipt is where the text is: the rotated rectangle around all text
  // boxes, with a margin. Text-based bounds keep the bottom total of long
  // receipts and ignore plain table/background areas.
  function receiptQuad(boxes,width,height,img){
    if(!boxes.length)return null;
    const heights=boxes.map(b=>Math.min(dist(b.points[0],b.points[3]),dist(b.points[1],b.points[2]))).sort((a,b)=>a-b);
    const lineH=heights[Math.floor(heights.length/2)]||10;
    // Ignore isolated specks far from the rest (e.g. text on the table).
    const centers=boxes.map(b=>[b.points.reduce((s,p)=>s+p[0],0)/4,b.points.reduce((s,p)=>s+p[1],0)/4]);
    const keep=boxes.filter((b,i)=>{let near=0;for(let j=0;j<boxes.length;j++)if(j!==i&&dist(centers[i],centers[j])<lineH*12)near++;return near>=1||boxes.length<4;});
    const pts=[];for(const b of keep.length>=Math.max(2,boxes.length*0.6)?keep:boxes)pts.push(...b.points);
    const r=minAreaRect(pts);
    // Keep the receipt upright: rectangle axes aligned with the closest image axis.
    let quad=orderClockwise(rectPoints(r,lineH*1.2));
    quad=quad.map(([x,y])=>[Math.min(width-1,Math.max(0,x)),Math.min(height-1,Math.max(0,y))]);
    const area=polyArea(quad)/(width*height),touches=quad.some(([x,y])=>x<=1||y<=1||x>=width-2||y>=height-2);
    return {quad,areaRatio:area,touchesEdge:touches,lineHeight:lineH,textBoxes:boxes.length};
  }
  function polyArea(q){let a=0;for(let i=0;i<q.length;i++){const p=q[i],n=q[(i+1)%q.length];a+=p[0]*n[1]-n[0]*p[1];}return Math.abs(a)/2;}
  // Image quality hints for the user (blur / dark / glare / small text).
  function quality(img,info){
    const {data,width:W,height:H}=img,step=Math.max(1,Math.floor(Math.sqrt(W*H/250000)));let sum=0,n=0,bright=0,lap=0,ln=0;
    const g=(x,y)=>{const i=(y*W+x)*4;return 0.299*data[i]+0.587*data[i+1]+0.114*data[i+2];};
    for(let y=step;y<H-step;y+=step)for(let x=step;x<W-step;x+=step){const v=g(x,y);sum+=v;n++;if(v>250)bright++;const l=4*v-g(x-step,y)-g(x+step,y)-g(x,y-step)-g(x,y+step);lap+=l*l;ln++;}
    const mean=sum/n,sharp=lap/ln,warnings=[];
    if(mean<70)warnings.push('照片偏暗，建议在光线充足处重拍');
    if(bright/n>0.12)warnings.push('照片有反光或过曝区域，金额可能识别不全');
    if(sharp<60)warnings.push('照片可能模糊，建议对焦后重拍');
    if(info&&info.touchesEdge)warnings.push('发票可能没有拍完整（贴到照片边缘），请确认底部金额在画面内');
    if(info&&info.lineHeight&&info.lineHeight<12)warnings.push('文字较小，建议靠近一些拍摄');
    return {mean,sharpness:sharp,warnings};
  }

  // ---------- engine ----------
  async function createEngine({ort,det,rec,dict,careful,options,tuning}){
    const opts={executionProviders:['wasm'],graphOptimizationLevel:'all',...(options||{})},T={...TUNING,...(tuning||{})};
    const detS=await ort.InferenceSession.create(det,opts),reader=async(model,list)=>({session:await ort.InferenceSession.create(model,opts),chars:['blank',...list.split(/\r?\n/).filter((l,i,a)=>!(i===a.length-1&&l==='')),' ']});
    // `careful` is an optional slower, more accurate model that re-reads only the uncertain lines.
    const quick=await reader(rec,dict),second=careful?await reader(careful.rec,careful.dict):null,done=new WeakMap();
    async function detect(img){
      const {tensor,rw,rh}=detInput(img,T.detSide,T.smooth);
      const out=await detS.run({[detS.inputNames[0]]:new ort.Tensor('float32',tensor,[1,3,rh,rw])});
      const m=out[detS.outputNames[0]];return boxesFromMap(m.data,m.dims[3],m.dims[2],img.width,img.height);
    }
    // One line at a time: no padding to the longest line, less memory, and faster on a CPU than batches.
    async function readLine({session,chars},img,crop){
      const imgW=Math.max(T.recMinW,Math.ceil(REC_H*crop.w/crop.h));
      const out=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',recTensor(img,crop,imgW,T.smooth),[1,3,REC_H,imgW])});
      const o=out[session.outputNames[0]];return ctcDecode(o.data,o.dims,chars);
    }
    async function recognizeBoxes(img,boxes,turn=0){
      const crops=recCrops(boxes,turn),lines=[];
      for(let i=0;i<boxes.length;i++){
        // The lines sampled to find the page direction are not read twice.
        const known=done.get(boxes[i])||{};done.set(boxes[i],known);
        let r=known[turn];
        if(!r){
          r=await readLine(quick,img,crops[i]);
          if(second&&r.score<T.rereadBelow){const again=await readLine(second,img,crops[i]);if(again.score>=r.score-0.1)r=again;}
          known[turn]=r;
        }
        if(r.score>=T.dropScore&&r.text.trim())lines.push({points:boxes[i].points,...r});
      }
      return lines;
    }
    return {detect,recognizeBoxes,detSide:T.detSide,release:async()=>{for(const x of [detS,quick.session,second?.session])await x?.release?.();}};
  }
  const meanScore=lines=>lines.length?lines.reduce((s,l)=>s+l.score,0)/lines.length:0;
  // Which way up is the page? Reads only a few long lines in each possible direction.
  async function pageTurn(engine,img,boxes){
    if(!boxes.length)return 0;
    const sideways=boxes.filter(isTall).length>boxes.length*0.5,long=b=>Math.max(dist(b.points[0],b.points[1]),dist(b.points[0],b.points[3]));
    const sample=boxes.filter(b=>isTall(b)===sideways).sort((a,b)=>long(b)-long(a)).slice(0,6),score=async deg=>{const l=await engine.recognizeBoxes(img,sample,deg);return meanScore(l)*l.length/sample.length;};
    const [first,second]=sideways?[270,90]:[0,180],a=await score(first);
    return a>=0.85||a+0.03>=await score(second)?first:second;
  }
  // Full scan: find the text, keep what belongs to the receipt, read it from the original pixels and
  // put the rows together in the straightened receipt's coordinates. `rotate` (90/180/270 clockwise) skips
  // the automatic choice of direction.
  async function scanReceipt(engine,img,{crop=true,quad=null,rotate=0}={}){
    let info=null,source=img,boxes;
    if(crop&&quad){
      info={quad,areaRatio:polyArea(quad)/(img.width*img.height),touchesEdge:false};
      if(info.areaRatio<0.9){const {w,h}=quadSize(quad);source=warpQuad(img,quad,w,h);}else info.skipped=true;
      boxes=await engine.detect(source);
    }else{
      boxes=await engine.detect(img);
      if(crop)info=receiptQuad(boxes,img.width,img.height,img);
      if(info&&info.areaRatio<0.9){
        const {w,h}=quadSize(info.quad);
        // A receipt that fills little of the photo was detected at a low resolution: look again, closer.
        if(Math.max(w,h)<0.6*Math.max(img.width,img.height)&&Math.max(img.width,img.height)>engine.detSide){source=warpQuad(img,info.quad,w,h);boxes=await engine.detect(source);}
        else boxes=boxes.filter(b=>inQuad(info.quad,centre(b)));
      }else if(info)info.skipped=true;
    }
    const rotation=rotate||await pageTurn(engine,source,boxes),lines=await engine.recognizeBoxes(source,boxes,rotation);
    // Straighten the coordinates only; no pixels are resampled for this.
    let flat=lines;
    if(source===img&&info&&!info.skipped||rotation){
      const q=turned(source===img&&info&&!info.skipped?info.quad:[[0,0],[source.width,0],[source.width,source.height],[0,source.height]],rotation),{w,h}=quadSize(q),m=homography([[0,0],[w,0],[w,h],[0,h]],q);
      flat=lines.map(l=>({...l,points:turned(l.points,rotation).map(([x,y])=>{const z=m[6]*x+m[7]*y+1;return [(m[0]*x+m[1]*y+m[2])/z,(m[3]*x+m[4]*y+m[5])/z];})}));
    }
    return {lines:flat,boxes,text:joinRows(flat),crop:info,rotation,quality:quality(img,info)};
  }
  const api={createEngine,scanReceipt,receiptQuad,warpQuad,quadSize,quality,joinRows,minAreaRect,homography,polyArea,orderClockwise};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ReceiptOCR=api;
})(typeof window!=='undefined'?window:globalThis);
