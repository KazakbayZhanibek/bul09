// Run with Node and meshoptimizer 1.1.1 installed, or pass its index.js path.
// node tools/build-garment.mjs [/path/to/meshoptimizer/index.js]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readPanels, writeGarment } from './garment-glb.mjs';
const source = process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : 'meshoptimizer';
const { MeshoptDecoder, MeshoptEncoder } = await import(source);
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const directory = new URL('../assets/models/',import.meta.url);
const panels = await readPanels(new URL('threadlab-fixed.glb',directory), MeshoptDecoder);
const TAU = 2*Math.PI;
const clamp = (x,low,high) => Math.max(low,Math.min(high,x));
const smooth = (x,low,high) => { const t=clamp((x-low)/(high-low),0,1); return t*t*(3-2*t); };
const bell = x => Math.exp(-x*x);
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add = (a,b,scale=1) => a.map((v,k)=>v+scale*b[k]);
const normalize = a => {const d=Math.hypot(...a)||1;return a.map(v=>v/d);};
const distance = (a,b) => Math.hypot(...a.map((v,k)=>v-b[k]));

// The packshots show fabric suspended from the shoulders, going slack below
// the chest and stacking softly above the hem. Each tapered crease has a raised
// roll and an adjacent shallow valley. Coordinates and depth are in metres.
function crease(startX, startY, endX, endY, depth, width, bow) {
  const dx = endX - startX, dy = endY - startY;
  const length = Math.hypot(dx, dy);
  return { startX, startY, tx: dx / length, ty: dy / length, length, depth, width, bow };
}

const frontFolds = [
  crease(-.079, .285, -.042, -.094, .012, .031, .015),
  crease(-.162, .209, -.049, .125, .007, .018, -.010),
  crease(.065, .282, .034, .130, .006, .013, -.006),
  crease(.156, .208, .059, .083, .012, .023, .010),
  crease(.180, .126, .064, .042, .0055, .017, .005),
  crease(.075, .084, .027, -.170, .009, .032, .012),
  crease(-.126, .304, -.094, .166, .0065, .023, -.006),
  crease(.136, .281, .092, .056, .0095, .023, .013),
  crease(-.190, .179, -.152, -.089, .014, .025, -.009),
  crease(-.105, .061, -.174, -.208, .021, .032, -.013),
  crease(-.181, -.209, -.066, -.092, .011, .022, .006),
  crease(-.181, -.259, -.073, -.205, .012, .020, .007),
  crease(-.173, -.305, -.067, -.270, .007, .019, -.006),
  crease(.134, .150, .169, -.243, .018, .033, .019),
  crease(.184, -.218, .108, -.151, .009, .021, -.004),
  crease(.183, -.280, .053, -.226, .011, .023, .006),
  crease(-.062, -.336, .077, -.260, .0065, .030, .010),
];
const backFolds = [
  crease(-.082, .299, -.042, -.165, .020, .043, -.019),
  crease(.073, .301, .025, -.102, .015, .037, .016),
  crease(-.177, .192, -.079, .113, .008, .021, -.009),
  crease(.182, .209, .065, .131, .008, .021, .009),
  crease(.145, .078, .073, -.224, .014, .036, -.013),
  crease(-.102, .310, -.147, .230, .0055, .024, .003),
  crease(.136, .277, .160, .107, .009, .026, -.006),
  crease(-.172, .213, -.162, -.127, .013, .026, .009),
  crease(-.093, .002, -.161, -.228, .021, .033, -.009),
  crease(-.178, -.240, -.084, -.154, .0115, .022, .014),
  crease(-.175, -.309, -.067, -.214, .010, .021, -.004),
  crease(.123, .115, .159, -.206, .017, .032, .010),
  crease(.168, -.219, .095, -.110, .014, .026, -.008),
  crease(.174, -.270, .031, -.207, .014, .026, .011),
  crease(-.116, -.206, .115, -.216, .010, .026, -.013),
  crease(-.046, -.305, .142, -.277, .0095, .020, .013),
];

function foldHeight(x, y, folds) {
  let height = 0;
  for (const fold of folds) {
    const dx = x - fold.startX, dy = y - fold.startY;
    const t = (dx * fold.tx + dy * fold.ty) / fold.length;
    if (t <= 0 || t >= 1) continue;
    const taper = Math.sin(Math.PI * t);
    const across = dy * fold.tx - dx * fold.ty - fold.bow * taper;
    const q = across / (fold.width * (.65 + .35 * taper));
    if (q < -3.8 || q > 3.8) continue;
    height += fold.depth * taper * taper * (bell(q) - .56 * bell((q - 1.1) / .86));
  }
  return height;
}

// Tension travels from the underarm towards the free edge. The two sleeves
// hang at different angles, so neither side repeats the other's folds.
const sleeveFront = [
  crease(-.190,.093,-.291,.015,.010,.015,.008),
  crease(-.213,.162,-.300,.052,.007,.020,-.006),
  crease(.190,.094,.282,.029,.012,.018,-.007),
  crease(.229,.190,.316,.056,.008,.023,.008),
];
const sleeveBack = [
  crease(-.192,.102,-.295,.048,.008,.019,-.008),
  crease(.204,.140,.306,.025,.010,.019,-.009),
];
const capCenter = .242, capHeight = .100, capSlope = 2.1;
// The side join twists slightly as the suspended panels settle. Measure the
// slack across the join, so each crease continues from front to back.
function sideJoinZ(y,sign) {
  return -.018 + .012*Math.sin(6*y + .45*sign) + sign*.009*smooth(y,-.31,-.06);
}
const leftFlank = [
  crease(-.084,-.084,.061,-.182,.0095,.020,.014),
  crease(.088,-.210,-.041,-.251,.012,.016,-.012),
  crease(-.071,-.264,.056,-.312,.007,.015,.009),
];
const rightFlank = [
  crease(.076,-.073,-.035,-.166,.009,.023,-.008),
  crease(-.072,-.186,.073,-.253,.011,.021,.014),
  crease(.075,-.256,-.050,-.306,.0065,.017,-.010),
];
function shape(x, y, z) {
  const side = Math.abs(x), outer = smooth(side, .155, .305);
  const front = smooth(z, -.052, .057);
  const hem = 1 - smooth(y, -.31, .055);
  const face = Math.tanh(z / .052);
  const frontHeight = front > 0 ? foldHeight(x, y, frontFolds) : 0;
  const rearHeight = front < 1 ? foldHeight(x, y, backFolds) : 0;
  let folds = rearHeight * (1 - front) + frontHeight * front;
  // A fold takes up length in the plane of the panel as well as lifting it.
  // Relax the shoulder yarn diagonally towards the free centre of the body.
  const upperBody = smooth(y,-.20,-.03)*(1-smooth(y,.252,.302))*(1-smooth(side,.147,.193));
  const takeUp = upperBody * (frontHeight*front - rearHeight*(1-front));

  // The loose centre drops under its own weight. Folds widen toward the hem
  // and tighten where they meet an armhole or the lower side seam.
  const sag = (1 - smooth(y, -.19, .27)) * (1 - smooth(side, .16, .23));
  const track = .024 * Math.sin(4.8 * y + 8.5 * x + .5 * front);
  folds += sag * (.009 * bell((x + .052 + track) / .042)
    - .010 * bell((x - .027 + track * .3) / .057)
    + .012 * bell((x - .109 - track) / .038));

  // Follow each sleeve's downward axis. A single long fold from the cap to
  // its opening breaks up the smooth surface without bunching the elbow.
  const sleeve = smooth(side, .176, .237) * smooth(y, -.045, .035);
  const sleeveCentre = .263 - .35 * (y - .018);
  const ridge = side - sleeveCentre + (x < 0 ? .021 : -.015) + .014 * front;
  folds += sleeve * (.0105 * bell(ridge / .024) - .005 * bell((ridge + .023) / .023));
  const tuck = .092 + (x > 0 ? -.012 : .019) + .48 * (side - .225) + .012 * front;
  folds += sleeve * .0045 * bell((y - tuck) / .030);
  const capDistance = (y - capHeight - capSlope * (side - capCenter)) / Math.hypot(1,capSlope);
  const cap = smooth(side,.172,.200) * smooth(y,-.044,-.011) * (1-smooth(y,.230,.260));
  const rolledSeam = cap * (.0018 * bell(capDistance/.0032) - .0008 * bell((capDistance+.004)/.003));
  folds += front * foldHeight(x,y,sleeveFront) + (1-front) * foldHeight(x,y,sleeveBack);
  const twist = sleeve * (1-smooth(y,.026,.191)) * (x < 0 ? -.11 : .075);
  const sleeveZ = x < 0 ? -.033 : -.021;
  const radialX = side - sleeveCentre, radialZ = z - sleeveZ;
  const turnX = Math.sign(x) * (radialX*(Math.cos(twist)-1) - radialZ*Math.sin(twist));
  const turnZ = radialX*Math.sin(twist) + radialZ*(Math.cos(twist)-1);

  // The hem has a slightly stiffer turned edge and uneven settling at either
  // side. Preserve its roundness and let a fine pucker run across the stitch.
  const edge = Math.exp(-Math.pow((y + .332) / .017, 2));
  const edgePucker = edge * (.0016 * Math.sin(86*x + 5*front) + .0006 * Math.sin(141*x - 3*front));
  const hemLift = hem * (.008 * bell((x + .14) / .043)
    + .004 * bell((x - .10) / .047) - .006 * bell((x + .024) / .083) + .004 * face);
  const shoulderDrop = .043 * outer * smooth(y, -.09, .055);
  const neckOpening = .021 * bell(x / .098) * smooth(y, .241, .315) * smooth(z, -.051, .049);
  const horizontal = 1.22 + .048 * hem - .052 * outer;
  const sideWeight = smooth(side,.128,.180)*(1-smooth(y,-.055,.034));
  const acrossJoin = z-sideJoinZ(y,Math.sign(x));
  const flank = sideWeight*foldHeight(acrossJoin,y,x<0 ? leftFlank : rightFlank);
  const seamPressure = sideWeight * bell(acrossJoin/.013)
    * (.00065*Math.sin(103*y+19*z) - .0014*bell(acrossJoin/.006));
  // Doubled cloth resists sharp creases at the edge. Its loose arcs lift
  // where they meet the side seam and curl gently back towards the wearer.
  const nearEdge = 1-smooth(y,-.340,-.244);
  const seamLift = nearEdge * smooth(side,.135,.181)*bell(acrossJoin/.065)*(x<0?.006:.009);
  const edgeTurn = nearEdge * (.0028*Math.sin(31*x+2.1*front)+.0018*Math.sin(49*z-7*x));
  return [
    x * horizontal + .004 * hem * Math.sin(5.1 * y + .1)
      + Math.sign(x) * folds * .24 * (1 - Math.abs(face)) * smooth(side, .12, .20)
      + turnX + Math.sign(x)*rolledSeam*radialX/.060 + .29*takeUp + Math.sign(x)*(flank+seamPressure),
    .95 * y - shoulderDrop + hemLift - neckOpening - .40*upperBody*folds + seamLift + edgeTurn - .24*flank,
    z * (1 - .105 * hem) + face * (folds + edgePucker) + .003 * hem * Math.sin(12 * x + 4 * y)
      + turnZ + rolledSeam*radialZ/.065 + .35*Math.tanh(acrossJoin/.040)*flank,
  ];
}

// Transform normals by the cofactor of the sculpt's local Jacobian. This
// retains the source's smoothed split normals at seams and garment edges.
function shapedNormal(p,n) {
  const h=.00008;
  const derivatives=[0,1,2].map(axis=>{
    const lo=p.slice(),hi=p.slice();lo[axis]-=h;hi[axis]+=h;
    return add(shape(...hi),shape(...lo),-1);
  });
  const a=cross(derivatives[1],derivatives[2]),b=cross(derivatives[2],derivatives[0]),c=cross(derivatives[0],derivatives[1]);
  return normalize(a.map((v,i)=>n[0]*v+n[1]*b[i]+n[2]*c[i]));
}
const blank = name => ({name,points:[],normals:[],uv:[],shades:[],indices:[]});
const names=['Turned sleeve cuffs and lower hem','Front and right sleeve','Left sleeve and back side panel','Back body panel'];
// The original flat chest was aggressively decimated. Split long edges before
// shaping so a new crease bends the actual surface without angular facets.
function refine(panel) {
  for(let pass=0;pass<5;pass++){
    const next=[],edges=new Map();
    function midpoint(a,b){
      const y = (panel.points[a][1] + panel.points[b][1]) / 2;
      const sleeveEdge = y > -.035 && Math.abs(panel.points[a][0]+panel.points[b][0])*.5 > .181;
      const upperTorso = y > -.14 && y < .30;
      const edgeLimit = sleeveEdge ? .006 : upperTorso ? .009 : .0115;
      if (distance(panel.points[a],panel.points[b]) <= edgeLimit) return -1;
      const key=a<b ? a+':'+b : b+':'+a;
      if(edges.has(key))return edges.get(key);
      const m=panel.points.length;edges.set(key,m);
      panel.points.push(panel.points[a].map((v,k)=>(v+panel.points[b][k])/2));
      panel.normals.push(normalize(add(panel.normals[a],panel.normals[b])));
      return m;
    }
    for(let i=0;i<panel.indices.length;i+=3){
      const v=panel.indices.slice(i,i+3);
      const m=v.map((a,k)=>midpoint(a,v[(k+1)%3]));
      const split=m.filter(k=>k>=0).length;
      if(split===0){next.push(...v);continue;}
      if(split===3){next.push(v[0],m[0],m[2], m[0],v[1],m[1], m[2],m[1],v[2], m[0],m[1],m[2]);continue;}
      const r=m.findIndex(k=>split===1 ? k>=0 : k<0);
      const a=v[r], b=v[(r+1)%3], c=v[(r+2)%3];
      if(split===1)next.push(a,m[r],c, m[r],b,c);
      else{
        const bc=m[(r+1)%3], ca=m[(r+2)%3];
        next.push(c,ca,bc, a,b,bc, a,bc,ca);
      }
    }
    panel.indices=next;
    if(!edges.size)break;
  }
}
// Lay the repeat in garment space before the sculpt so the knit follows a
// fold. Unroll the torso and each sleeve separately, using arc length around
// their cross-sections to keep the yarn size even through the side views.
function arcLengthTable(halfWidth, halfDepth, repeats) {
  const arc = [0], segments = 256;
  for (let i = 0; i < segments; i++) {
    const angle = (i + .5) * TAU / segments - Math.PI;
    arc.push(arc[i] + Math.hypot(halfWidth * Math.cos(angle), halfDepth * Math.sin(angle)));
  }
  const total = arc[segments];
  return angle => {
    const sample = (angle / TAU + .5) * segments;
    const low = clamp(Math.floor(sample), 0, segments - 1);
    return (arc[low] + (arc[low + 1] - arc[low]) * (sample - low)) * repeats / total;
  };
}
const bodyRepeats = 28, sleeveRepeats = 10;
const bodyArc = arcLengthTable(.221, .137, bodyRepeats);
const sleeveArc = arcLengthTable(.066, .061, sleeveRepeats);

function clothUV(point, sleeve) {
  const [x, y, z] = point;
  if (!sleeve) {
    const angle = Math.atan2(x / .185, (z + .004) / .135);
    return [bodyArc(angle), y / .040];
  }
  const side = Math.abs(x), axisX = .263 - .35 * (y - .018);
  const axisZ = x < 0 ? -.033 : -.021;
  const angle = Math.atan2((side - axisX) / .055, (z - axisZ) / .068);
  const alongSleeve = .944 * y - .330 * (side - .180);
  return [sleeveArc(angle), alongSleeve / .040];
}

function grainCoordinates(source, mesh) {
  const baseChart = new Int8Array(source.points.length).fill(-1), duplicates = new Map();
  for (let offset = 0; offset < mesh.indices.length; offset += 3) {
    const indices = mesh.indices.slice(offset, offset + 3);
    const [a,b,c] = indices.map(i => source.points[i]);
    const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3;
    const sleeve = y > -.055 && Math.abs(x) > .180 + .029 * smooth(y,.020,.265);
    const repeat = sleeve ? sleeveRepeats : bodyRepeats;
    const coords = indices.map(i => clothUV(source.points[i], sleeve));
    const across = coords.map(uv => uv[0]);
    const crossesSeam = Math.max(...across) - Math.min(...across) > .5 * repeat;
    for (let k = 0; k < 3; k++) {
      const index = indices[k], uv = coords[k];
      const wrap = crossesSeam && uv[0] < .5 * repeat;
      if (wrap) uv[0] += repeat;
      const chart = Number(sleeve) * 2 + Number(wrap);
      if (baseChart[index] === -1) {
        baseChart[index] = chart;
        mesh.uv[index] = uv;
      } else if (baseChart[index] !== chart) {
        const key = index * 4 + chart;
        if (!duplicates.has(key)) {
          duplicates.set(key, mesh.points.length);
          mesh.points.push(mesh.points[index]);
          mesh.normals.push(mesh.normals[index]);
          mesh.shades.push(mesh.shades[index]);
          mesh.ink.push(mesh.ink[index]);
          mesh.uv.push(uv);
        }
        mesh.indices[offset + k] = duplicates.get(key);
      }
    }
  }
}

const built = panels.map((source, i) => {
  refine(source);
  const out = blank(names[i]);
  out.ink = [];
  out.indices = source.indices.slice();
  for (let k = 0; k < source.points.length; k++) {
    const p = source.points[k], n = source.normals[k];
    out.points.push(shape(...p));
    // Store print placement on the relaxed pattern, before folds take up
    // horizontal and vertical length. The ink will travel with these vertices.
    out.ink.push([p[0]*1.22+.5,p[1]*.95+.5]);
    out.normals.push(shapedNormal(p, n));
    out.shades.push(i === 0 ? .93 : 1);
    out.uv.push([0, 0]);
  }
  grainCoordinates(source, out);
  return out;
});

// Index high shoulder triangles in the XZ plane for conforming collar ribs
// and shoulder topstitching. Samples return the uppermost actual surface.
const cells=new Map(),step=.012;
const key=(x,z)=>Math.floor(x/step)+','+Math.floor(z/step);
for(const panel of panels)for(let i=0;i<panel.indices.length;i+=3){
  const tri=panel.indices.slice(i,i+3).map(k=>panel.points[k]);
  if(Math.max(...tri.map(p=>p[1]))<.18)continue;
  const xs=tri.map(p=>p[0]),zs=tri.map(p=>p[2]);
  for(let a=Math.floor(Math.min(...xs)/step);a<=Math.floor(Math.max(...xs)/step);a++)
    for(let b=Math.floor(Math.min(...zs)/step);b<=Math.floor(Math.max(...zs)/step);b++){
      const k=a+','+b;if(!cells.has(k))cells.set(k,[]);cells.get(k).push(tri);
    }
}
function surface(x,z) {
  let y=-Infinity;
  for(const [a,b,c] of cells.get(key(x,z))||[]){
    const dx=b[0]-a[0],dz=b[2]-a[2],ex=c[0]-a[0],ez=c[2]-a[2];
    const det=dx*ez-dz*ex;if(Math.abs(det)<1e-11)continue;
    const u=((x-a[0])*ez-(z-a[2])*ex)/det,v=(dx*(z-a[2])-dz*(x-a[0]))/det;
    if(u>=-.001&&v>=-.001&&u+v<=1.001)y=Math.max(y,a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]));
  }
  return y;
}
function vertex(mesh,p,n,shade,u,v) {
  mesh.points.push(p);mesh.normals.push(n);mesh.uv.push([u,v]);mesh.shades.push(clamp(shade,0,1));
}
function quad(mesh,a,b,c,d){mesh.indices.push(a,b,c,a,c,d);}
function recompute(mesh){
  const normals=mesh.points.map(()=>[0,0,0]);
  for(let i=0;i<mesh.indices.length;i+=3){
    const [a,b,c]=mesh.indices.slice(i,i+3);
    const face=cross(add(mesh.points[b],mesh.points[a],-1),add(mesh.points[c],mesh.points[a],-1));
    for(const k of [a,b,c])normals[k]=add(normals[k],face);
  }
  mesh.normals=normals.map(normalize);
}

const collar=blank('Rib-knit neck binding');
// Start inside the opening, turn over the lip, then lay the rib flat against
// the jersey. Values in each row are radial offset and height in metres.
const lip = [[-.0015,-.0035],[-.0021,-.0012],[-.0020,.0008],
  [-.0014,.0021],[-.0005,.0028],[.0005,.0030],[.0018,.0027]];
const bandWidth = .021;
const collarSegments = 840, faceRows = 15, bands = lip.length + faceRows;
const centerZ=-.041;
for(let i=0;i<collarSegments;i++){
  const angle=i*TAU/collarSegments,cos=Math.cos(angle),sin=Math.sin(angle);
  let inner=.034;
  while (inner < .118 && surface(inner*cos,centerZ+inner*sin) < .245) inner += .00065;
  let lower = inner - .00065;
  for (let pass = 0; pass < 6; pass++) {
    const middle = (lower + inner) * .5;
    if (surface(middle*cos, centerZ+middle*sin) >= .245) inner = middle;
    else lower = middle;
  }
  for(let j=0;j<bands;j++){
    const t = Math.max(0,j-lip.length+1)/faceRows;
    const offset = j<lip.length ? lip[j][0] : .0018+(bandWidth-.0018)*t;
    const anchor = Math.max(.0018,offset);
    const sy = surface((inner+anchor)*cos,centerZ+(inner+anchor)*sin);
    if (!Number.isFinite(sy)) throw Error('Missing neck binding surface');
    // The roll returns into the neck opening where the body has no surface.
    const rib = .5+.5*Math.cos(168*angle + .45*Math.sin(5*angle)+.52*t);
    const envelope = j<lip.length ? smooth(j,0,4) : 1-smooth(t,.79,1);
    const seat = j<lip.length ? lip[j][1] :
      .00045+.00225*(1-t)+.00042*Math.sin(Math.PI*t)-.00050*bell((t-.83)/.065);
    const lift = seat+envelope*(.00051*rib+.00022*Math.sin(13*angle+.8*t));
    const r = inner+offset;
    const point = shape(r*cos,sy+lift,centerZ+r*sin);
    const shade = .90+.072*envelope*rib-.045*(j<lip.length ? 1-smooth(j,0,4) : 0);
    vertex(collar,point,[0,1,0],shade,16*i/collarSegments,(offset+.005)/.040);
  }
}
for(let i=0;i<collarSegments;i++)for(let j=0;j<bands-1;j++){
  const a=i*bands+j,b=((i+1)%collarSegments)*bands+j;
  quad(collar,a,b,b+1,a+1);
}
recompute(collar);
// Keep the knit UV repeat continuous on the closing strip without splitting its normals.
const collarWrap = collar.points.length;
for (let j=0;j<bands;j++) vertex(collar,collar.points[j],collar.normals[j],collar.shades[j],16,collar.uv[j][1]);
for (let k=collar.indices.length-6*(bands-1);k<collar.indices.length;k++) {
  if (collar.indices[k]<bands) collar.indices[k]+=collarWrap;
}
built.push(collar);

const stitches=blank('Twin needle hems and shoulder stitching');
// Interpolated actual surface contours with short, slightly proud thread segments.
function stitchLine(points,upVectors,closed=true,thread=stitches,thickness=1) {
  let cursor=0;
  const lengths=[],segments=closed?points.length:points.length-1;
  for(let i=0;i<segments;i++){const len=distance(points[i],points[(i+1)%points.length]);lengths.push([cursor,len]);cursor+=len;}
  const count=Math.round(cursor/.00365);
  let segment=0;
  function at(s) {
    while(segment+1<segments && s>lengths[segment][0]+lengths[segment][1])segment++;
    const next=(segment+1)%points.length,t=clamp((s-lengths[segment][0])/lengths[segment][1],0,1);
    return [points[segment].map((v,k)=>v+(points[next][k]-v)*t),normalize(upVectors[segment].map((v,k)=>v+(upVectors[next][k]-v)*t))];
  }
  for(let i=0;i<count;i++){
    const [start,n]=at((i+.07)*cursor/count),[end]=at((i+.93)*cursor/count);
    const along=normalize(add(end,start,-1)),lateral=normalize(cross(n,along)),base=thread.points.length;
    for(const [t,width,height] of [[0,.00015,.00016],[.20,.00041,.00052],[.82,.00041,.00052],[1,.00015,.00016]]){
      const center=start.map((v,k)=>v+(end[k]-v)*t);
      for(let s=0;s<4;s++){
        const a=s*TAU/4,radial=lateral.map((v,k)=>v*Math.cos(a)+n[k]*Math.sin(a));
        const pos=add(add(center,n,height*thickness),radial,width*thickness);
        vertex(thread,pos,normalize(radial),.84+.12*Math.max(0,Math.sin(a)),i*.10+t*.1,s/4);
      }
    }
    for(let a=0;a<3;a++)for(let s=0;s<4;s++){
      const p=base+a*4+s,q=base+a*4+(s+1)%4;quad(thread,p,q,q+4,p+4);
    }
  }
}
const collarPath = [], collarNormals = [];
for (let i = 0; i < collarSegments; i++) {
  const k = i * bands + bands - 2, n = collar.normals[k];
  collarPath.push(add(collar.points[k], n, .00018));
  collarNormals.push(n);
}
stitchLine(collarPath, collarNormals);

function shoulderSurface(x,z) {
  const y = surface(x,z);
  return Number.isFinite(y) ? shape(x,y,z) : null;
}
for (const sign of [-1,1]) {
  const shoulder = [], up = [], h = .00035;
  for (let i = 0; i <= 80; i++) {
    const t = i / 80, x = sign * (.105 + .109*t), z = -.034 + .016*t;
    const p = shoulderSurface(x,z), dx = shoulderSurface(x+h,z), dz = shoulderSurface(x,z+h);
    if (!p || !dx || !dz) continue;
    const n = normalize(cross(add(dz,p,-1),add(dx,p,-1)));
    shoulder.push(add(p,n,.00016));
    up.push(n);
  }
  stitchLine(shoulder,up,false);
}

// Intersect the finished cloth with radial planes. The outer surface can sit
// above the folded trim at a sewing line, so intersect the body panels too.
// Fitting both rows here prevents them from vanishing inside convex folds.
function hemRows(cx, cz, tilt, segments, includesSource, maxRadius, bodyHem=false) {
  const slices = Array.from({length: segments}, (_, i) => {
    const angle = (i + .5) * TAU / segments;
    return { cos: Math.cos(angle), sin: Math.sin(angle), lines: [], edge: Infinity };
  });
  const mix = (a, b, t) => a.map((v,k) => v + t * (b[k] - v));

  for (const [panelIndex, panel] of panels.entries()) {
    const mesh = built[panelIndex];
    for (let i = 0; i < panel.indices.length; i += 3) {
      const tri = panel.indices.slice(i, i + 3);
      if (!tri.some(k => includesSource(panel.points[k]))) continue;
      const points = tri.map(k => mesh.points[k]);
      const angles = points.map(p => Math.atan2(p[2] - cz, p[0] - cx));
      for (let k = 1; k < 3; k++) {
        if (angles[k] - angles[0] > Math.PI) angles[k] -= TAU;
        if (angles[k] - angles[0] < -Math.PI) angles[k] += TAU;
      }
      const first = Math.ceil(Math.min(...angles) * segments / TAU - .5);
      const last = Math.floor(Math.max(...angles) * segments / TAU - .5);
      for (let j = first; j <= last; j++) {
        const slice = slices[(j + segments) % segments];
        const sides = points.map(p => (p[2] - cz) * slice.cos - (p[0] - cx) * slice.sin);
        const hits = [];
        for (let k = 0; k < 3; k++) {
          const next = (k + 1) % 3;
          if ((sides[k] < 0) === (sides[next] < 0)) continue;
          const t = sides[k] / (sides[k] - sides[next]);
          const p = mix(points[k], points[next], t);
          const r = (p[0] - cx) * slice.cos + (p[2] - cz) * slice.sin;
          if (r <= 0 || r > maxRadius) continue;
          hits.push({ p, n: mix(mesh.normals[tri[k]], mesh.normals[tri[next]], t),
            r, h: p[1] - tilt * (p[0] - cx) });
        }
        if (hits.length !== 2) continue;
        slice.lines.push(hits);
        if (panelIndex === 0) {
          for (const hit of hits) if (hit.h < slice.edge) {
            slice.edge = hit.h;
            slice.edgeRadius = hit.r;
          }
        }
      }
    }
  }
  function surfaceAt(slice, offset) {
    const h = slice.edge + offset, hits = [];
    for (const [a,b] of slice.lines) {
      if ((a.h<h)===(b.h<h)) continue;
      const t=(h-a.h)/(b.h-a.h);
      hits.push({r:a.r+t*(b.r-a.r),a,b,t});
    }
    if (!hits.length) throw Error('No fabric above hem edge at '+offset);
    // Keep the stitch on the outside of the wall that contains the turned
    // edge. A ray through a sleeve can also intersect the torso.
    const nearest=hits.reduce((p,q)=>Math.abs(q.r-slice.edgeRadius)<Math.abs(p.r-slice.edgeRadius)?q:p);
    const {a,b,t}=hits.filter(hit=>hit.r<=nearest.r+.0035).reduce((p,q)=>q.r>p.r?q:p);
    const point=mix(a.p,b.p,t);
    let normal=normalize(mix(a.n,b.n,t));
    if (normal[0]*slice.cos+normal[2]*slice.sin<0) normal=normal.map(v=>-v);
    return {point,normal};
  }
  for (const offset of bodyHem ? [.0155,.0195] : [.0055,.011]) {
    const path=[], up=[];
    for (const slice of slices) {
      const {point,normal}=surfaceAt(slice,offset);
      path.push(add(point,normal,.00016));
      up.push(normal);
    }
    stitchLine(path,up);
  }
  if (!bodyHem) return;

  // Turn the lower edge back inside. Fit its inner face to the actual cloth
  // at each height so the doubled fabric follows the changing silhouette.
  const facing=blank('Turned lower hem and inside facing');
  // [height above edge, radial inset]; the final row tucks into the outer skin.
  const profile=[[.020,.0036],[.018,.0040],[.010,.0035],[.003,.0029],
    [.0004,.0023],[-.00065,.0017],[-.00095,.0009],[-.00065,.0002],
    [.0001,-.00025],[.0012,-.00028],[.0025,.00032]];
  const stride=profile.length;
  for (let j=0;j<=segments;j++) {
    const slice=slices[j%segments];
    for (const [height,inset] of profile) {
      const p=height>.002 ? surfaceAt(slice,height).point :
        [cx+slice.edgeRadius*slice.cos,slice.edge+height,cz+slice.edgeRadius*slice.sin];
      const pos=[p[0]-slice.cos*inset,p[1],p[2]-slice.sin*inset];
      vertex(facing,pos,[0,-1,0],.97-.07*smooth(inset,.001,.004),28*j/segments,height/.040);
    }
    if (!j) continue;
    for (let k=0;k<stride-1;k++) {
      const a=(j-1)*stride+k;
      quad(facing,a,a+1,a+stride+1,a+stride);
    }
  }
  recompute(facing);
  for (let k=0;k<stride;k++) {
    const end=segments*stride+k;
    facing.normals[k]=facing.normals[end]=normalize(add(facing.normals[k],facing.normals[end]));
  }
  // Trace the looper on the inside of the facing. Both rails follow its
  // draped surface at the heights of the two outside needle rows.
  const rails=slices.map((_,j)=>{
    const k=j*stride;
    return [mix(facing.points[k+2],facing.points[k+1],(.0155-.010)/.008),
      mix(facing.points[k+1],facing.points[k],(.0195-.018)/.002)];
  });
  const lengths=[0];
  for (let j=0;j<segments;j++) {
    lengths.push(lengths[j]+distance(rails[j][0],rails[(j+1)%segments][0]));
  }
  const perimeter=lengths[segments], repeats=Math.round(perimeter/.00365);
  // Each loop crosses the two needle rows and hooks back through the next
  // loop. The second leg passes slightly above the first at the crossing.
  const loop=[[0,.06],[.13,0],[.59,.43],[.98,.92],[.99,1],[.80,.99],
    [.57,.69],[.29,.23],[.43,.04],[.85,.09]];
  const guides=[], guideNormals=[];
  let segment=0;
  for (let i=0;i<repeats;i++) {
    for (const [k,[along,across]] of loop.entries()) {
      const s=(i+along)*perimeter/repeats;
      // The return leg briefly travels backwards along the facing.
      while(segment+1<segments && lengths[segment+1]<s) segment++;
      while(segment>0 && lengths[segment]>s) segment--;
      const next=(segment+1)%segments, t=(s-lengths[segment])/(lengths[segment+1]-lengths[segment]);
      const a=mix(rails[segment][0],rails[segment][1],across);
      const b=mix(rails[next][0],rails[next][1],across);
      const n=normalize(mix(facing.normals[segment*stride+1],facing.normals[next*stride+1],t));
      guides.push(add(mix(a,b,t),n,k>=5 && k<=7 ? .00043 : .00023));
      guideNormals.push(n);
    }
  }
  // Round the bends where the looper turns around each needle thread.
  const yarn=[], inward=[];
  for (let i=0;i<guides.length;i++) {
    const next=(i+1)%guides.length;
    for (const t of [.22,.78]) {
      yarn.push(mix(guides[i],guides[next],t));
      inward.push(normalize(mix(guideNormals[i],guideNormals[next],t)));
    }
  }
  const thread=blank('Coverstitch looper inside lower hem'), sides=5;
  for (let j=0;j<yarn.length;j++) {
    const prev=(j+yarn.length-1)%yarn.length,next=(j+1)%yarn.length;
    const tangent=normalize(add(yarn[next],yarn[prev],-1));
    const width=normalize(cross(inward[j],tangent)), up=normalize(cross(tangent,width));
    for (let k=0;k<sides;k++) {
      const angle=TAU*k/sides, n=add(width.map(x=>x*Math.cos(angle)),up,Math.sin(angle));
      vertex(thread,add(yarn[j],n,.00024),n,.96,j*.04,k/sides);
      const a=j*sides+k,b=j*sides+(k+1)%sides;
      quad(thread,a,b,next*sides+(k+1)%sides,next*sides+k);
    }
  }
  const railNormals=slices.map((_,j)=>facing.normals[j*stride+1]);
  for (const rail of [0,1]) {
    stitchLine(rails.map(pair=>pair[rail]),railNormals,true,thread,.59);
  }
  // Author camera targets with the seam so the reverse stays in focus as
  // the viewer turns the shirt, including the deeper front and back folds.
  facing.extras={hemInspectionRing:rails.filter((_,j)=>j%10===0).map(([a,b])=>{
    const mid=mix(a,b,.5);
    return [Math.hypot(mid[0]-cx,mid[2]-cz),mid[1]].map(v=>Number(v.toFixed(5)));
  })};
  built.push(facing,thread);
}
hemRows(0,-.003,0,650,p=>p[1]<-.28,.30,true);
for (const sign of [-1,1]) {
  hemRows(sign * .308, sign < 0 ? -.033 : -.021, sign * .28, 280,
    p => p[0] * sign > .18 && p[1] > -.07 && p[1] < .105, .117);
}
built.push(stitches);
// Slice the sleeve cap in pattern space and carry the intersections onto the
// draped triangles, so the thread stays on the garment through every fold.
const sleeveThread = blank('Set-in sleeve topstitching');
const mix = (a,b,t) => a.map((v,k) => v+(b[k]-v)*t);
for (const sign of [-1,1]) {
  const centerZ = sign < 0 ? -.033 : -.021;
  const contour = [];
  for (const [index,panel] of panels.entries()) {
    const mesh = built[index];
    for (let i=0; i<panel.indices.length; i+=3) {
      const corners = panel.indices.slice(i,i+3);
      if (corners.every(k => sign*panel.points[k][0] < .15)) continue;
      const hits = [];
      for (let j=0;j<3;j++) {
        const a=corners[j], b=corners[(j+1)%3], p=panel.points[a], q=panel.points[b];
        const height = v => v[1]-capHeight-capSlope*(sign*v[0]-capCenter);
        const da=height(p), db=height(q);
        if ((da<0)===(db<0)) continue;
        const t=da/(da-db), source=mix(p,q,t);
        hits.push({x:sign*source[0]-capCenter,z:source[2]-centerZ,
          position:mix(mesh.points[a],mesh.points[b],t),normal:mix(mesh.normals[a],mesh.normals[b],t)});
      }
      if (hits.length===2) contour.push(hits);
    }
  }
  const path=[], normals=[];
  for (let i=0;i<320;i++) {
    const angle=(i+.5)*TAU/320, u=Math.cos(angle), v=Math.sin(angle);
    const hits=[];
    for (const [a,b] of contour) {
      const da=a.x*v-a.z*u, db=b.x*v-b.z*u;
      if ((da<0)===(db<0)) continue;
      const t=da/(da-db), radius=(a.x+(b.x-a.x)*t)*u+(a.z+(b.z-a.z)*t)*v;
      if (radius>0 && radius<.10) hits.push({radius,t,a,b});
    }
    hits.sort((a,b)=>a.radius-b.radius);
    if (!hits.length) throw Error('Open sleeve cap contour');
    // The folded underside may have a second skin. Stay on the sleeve wall
    // that encloses this axis, and take its outward face at the overlap.
    const {a,b,t}=hits.filter(hit=>hit.radius<hits[0].radius+.003).at(-1);
    let n=normalize(mix(a.normal,b.normal,t));
    if (n[0]*sign*u+n[2]*v<0) n=n.map(k=>-k);
    path.push(add(mix(a.position,b.position,t),n,.00030));
    normals.push(n);
  }
  stitchLine(path,normals,true,sleeveThread);
}
built.push(sleeveThread);
// Project the side join onto the same draped triangles that are rendered.
// A narrow raised allowance on one side of the groove catches the light.
const sideSeams=blank('Side panel joins and topstitching');
const sideStitchPaths=[];
for (const sign of [-1,1]) {
  const step=.012, buckets=new Map();
  for (const [index,panel] of panels.entries()) {
    for (let j=0;j<panel.indices.length;j+=3) {
      const indices=panel.indices.slice(j,j+3), triangle=indices.map(k=>panel.points[k]);
      if (triangle.every(p=>sign*p[0]<.138) || triangle.every(p=>Math.abs(p[2])>.082 && p[2]*triangle[0][2]>0)) continue;
      const ys=triangle.map(p=>p[1]), minY=Math.min(...ys), maxY=Math.max(...ys);
      if (minY>.071 || maxY<-.38) continue;
      const item={mesh:built[index],indices,triangle};
      for (let bin=Math.floor(minY/step);bin<=Math.floor(maxY/step);bin++) {
        if (!buckets.has(bin)) buckets.set(bin,[]);
        buckets.get(bin).push(item);
      }
    }
  }
  function sideSurface(y,z) {
    let outer=-Infinity, hit;
    for (const {mesh,indices,triangle:[a,b,c]} of buckets.get(Math.floor(y/step))||[]) {
      const by=b[1]-a[1], bz=b[2]-a[2], cy=c[1]-a[1], cz=c[2]-a[2];
      const det=by*cz-bz*cy;
      if (Math.abs(det)<1e-12) continue;
      const u=((y-a[1])*cz-(z-a[2])*cy)/det, v=(by*(z-a[2])-bz*(y-a[1]))/det;
      if (u<-.00001 || v<-.00001 || u+v>1.00001) continue;
      const x=(a[0]+u*(b[0]-a[0])+v*(c[0]-a[0]))*sign;
      // Above the armpit the sleeve overlaps the body when viewed in profile.
      if (x<outer || x>(sign<0?.205:.198)) continue;
      outer=x;
      const interpolate=values=>values[indices[0]].map((a,k)=>a*(1-u-v)+values[indices[1]][k]*u+values[indices[2]][k]*v);
      const n=normalize(interpolate(mesh.normals));
      hit={point:interpolate(mesh.points),normal:n[0]*sign<0?n.map(v=>-v):n};
    }
    return hit;
  }
  const profile=[[-.0036,-.00022],[-.0024,.00042],[-.00145,.00083],
    [-.00065,.00055],[0,.00008],[.00115,.00048],[.0024,-.00018]];
  const path=[], up=[];
  let first=-1;
  for (let row=0;row<203;row++) {
    const y=-.365+row*.00205, z=sideJoinZ(y,sign);
    const samples=profile.map(([offset])=>sideSurface(y,z+offset));
    if (samples.some(hit=>!hit)) {
      if (first!==-1) throw Error('Gap in side panel join at '+y);
      continue;
    }
    if (first===-1) first=row;
    const ease=smooth(row-first,0,3)*(1-smooth(y,.037,.049));
    const lineStart=sideSeams.points.length;
    for (const [k,{point,normal}] of samples.entries()) {
      const [offset,relief]=profile[k];
      const pos=add(point,normal,relief*ease);
      const [u,v]=clothUV([sign*.19,y,z+offset],false);
      vertex(sideSeams,pos,normal,1-.09*ease*bell(offset/.00075),u,v);
      if (k===2 && ease>.4) {path.push(add(pos,normal,.00012));up.push(normal);}
      if (row===first || !k) continue;
      const a=lineStart+k-profile.length-1;
      if (sign>0) quad(sideSeams,a,a+profile.length,a+profile.length+1,a+1);
      else quad(sideSeams,a,a+1,a+profile.length+1,a+profile.length);
    }
  }
  if (path.length<150) throw Error('Incomplete side seam');
  sideStitchPaths.push({path,up});
}
recompute(sideSeams);
for (const {path,up} of sideStitchPaths) stitchLine(path,up,false,sideSeams);
built.push(sideSeams);
await writeGarment(new URL('field-tee-v6.glb',directory),built,MeshoptEncoder,directory);
console.log(built.map(m=>m.name+': '+m.points.length+' vertices').join('\n'));
