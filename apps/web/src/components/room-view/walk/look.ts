import * as THREE from 'three';
import type { Stuff } from './make';

/**
 * What things are made of. Every pattern is drawn once by the graphics card when the walk opens, so
 * no picture is downloaded. The light of each point was worked out by `light.ts`; the sun and what
 * shiny things show are added here.
 */

/** Colours as a camera shows them: a soft roll-off with a little more contrast. */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
    vec3 c = pow( AgXToneMapping( color ), vec3( 1.0 / 2.2 ) );
    c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.38 );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    return pow( clamp( mix( vec3( l ), c, 1.14 ), 0.0, 1.0 ), vec3( 2.2 ) );
  }`,
);

/** What all surfaces of the walk share. */
export interface Shared {
  /** 0 is evening with the lamps on, 1 is day. */
  day: { value: number };
  /** The room, to find the wall a reflection comes from. */
  size: { value: THREE.Vector3 };
  litDay: { value: THREE.Texture | null };
  litEve: { value: THREE.Texture | null };
  /** How much each kind of light is turned up, as a camera would. */
  gain: { value: THREE.Vector2 };
  mirror: { value: THREE.Texture | null };
  mirrorAt: { value: THREE.Matrix4 };
  mirrorOn: { value: number };
}
export const shared = (): Shared => ({
  day: { value: 1 },
  size: { value: new THREE.Vector3(1, 1, 1) },
  litDay: { value: null },
  litEve: { value: null },
  gain: { value: new THREE.Vector2(1, 1) },
  mirror: { value: null },
  mirrorAt: { value: new THREE.Matrix4() },
  mirrorOn: { value: 0 },
});

const NOISE = /* glsl */ `
  float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  // Repeats after "r" steps, so that the picture can be laid side by side.
  float noise( vec2 p, vec2 r ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    vec2 a = mod( i, r ), b = mod( i + 1.0, r );
    return mix( mix( hash( a ), hash( vec2( b.x, a.y ) ), f.x ), mix( hash( vec2( a.x, b.y ) ), hash( b ), f.x ), f.y );
  }
  float cloud( vec2 p, vec2 r ) {
    float s = 0.0, a = 0.5;
    for ( int i = 0; i < 5; i ++ ) { s += a * noise( p + float( i ) * 7.0, r ); p *= 2.0; r *= 2.0; a *= 0.5; }
    return s;
  }`;
/** Each gives in `o`: how light it is (0.5 is the plain colour), how rough, and how high. */
const PATTERNS = {
  // 1.5 m across the grain and 3 m along it.
  wood: /* glsl */ `
    float bend = cloud( v * vec2( 3.0, 4.0 ), vec2( 3.0, 4.0 ) );
    float across = v.x * 1.5 + ( bend - 0.5 ) * 0.10;
    // Cathedral lines in the middle of a leaf of veneer, straight ones at its sides.
    float leaf = fract( v.x * 5.0 );
    float arch = pow( abs( leaf - 0.5 ) * 2.0, 2.0 );
    float lines = sin( ( arch * 5.0 + v.y * 2.0 * step( arch, 2.0 ) * 0.0 + bend * 9.0 + noise( v * vec2( 5.0, 9.0 ), vec2( 5.0, 9.0 ) ) * 2.0 ) * 6.2832 );
    float fibre = noise( v * vec2( 900.0, 30.0 ), vec2( 900.0, 30.0 ) );
    float thread = noise( v * vec2( 260.0, 12.0 ), vec2( 260.0, 12.0 ) );
    float broad = cloud( v * vec2( 24.0, 3.0 ), vec2( 24.0, 3.0 ) );
    float pore = smoothstep( 0.72, 0.95, noise( v * vec2( 1100.0, 60.0 ), vec2( 1100.0, 60.0 ) ) );
    float l = 0.5 + lines * 0.045 + ( thread - 0.5 ) * 0.16 + ( fibre - 0.5 ) * 0.07 + ( broad - 0.48 ) * 0.34 - pore * 0.07;
    o = vec3( l, 0.42 + ( fibre - 0.5 ) * 0.1 + pore * 0.15, 0.5 - pore * 0.3 + ( thread - 0.5 ) * 0.12 );`,
  // 2.4 m: four by four tiles of 60 cm, polished, with soft veins and thin joints.
  floor: /* glsl */ `
    vec2 g = v * 4.0; vec2 c = floor( g ), f = fract( g );
    float k = hash( c + 3.0 );
    vec2 q = ( k > 0.5 ? f.yx : f ) + c * 1.7 + k * 9.0;
    float warp = cloud( q * 2.0, vec2( 999.0 ) );
    float vein = 1.0 - abs( cloud( q * 1.6 + warp * 1.6, vec2( 999.0 ) ) * 2.0 - 0.97 );
    vein = pow( clamp( vein, 0.0, 1.0 ), 14.0 );
    float soft = cloud( q * 3.0 + 5.0, vec2( 999.0 ) );
    vec2 e = min( f, 1.0 - f );
    float joint = 1.0 - smoothstep( 0.0018, 0.0036, min( e.x, e.y ) );
    float l = 0.5 + ( k - 0.5 ) * 0.03 + ( soft - 0.48 ) * 0.16 - vein * 0.075;
    o = vec3( mix( l, 0.36, joint ), mix( 0.16, 0.7, joint ), 0.5 - joint * 0.4 );`,
  // 12 cm of plain weave.
  cloth: /* glsl */ `
    vec2 g = v * 64.0; vec2 f = fract( g ) - 0.5; vec2 c = floor( g );
    float over = mod( c.x + c.y, 2.0 );
    float warp = sqrt( max( 0.0, 1.0 - 3.4 * f.x * f.x ) ) * ( over > 0.5 ? 1.0 : 0.62 );
    float weft = sqrt( max( 0.0, 1.0 - 3.4 * f.y * f.y ) ) * ( over > 0.5 ? 0.62 : 1.0 );
    float t = max( warp, weft );
    float slub = noise( vec2( g.x, g.y * 0.12 ), vec2( 64.0, 7.68 ) ) + noise( vec2( g.x * 0.125, g.y ), vec2( 8.0, 64.0 ) );
    o = vec3( 0.36 + t * 0.16 + ( slub - 1.0 ) * 0.07, 0.95, t );`,
  // 80 cm of rolled wall paint.
  paint: /* glsl */ `
    float a = cloud( v * 60.0, vec2( 60.0 ) );
    float b = cloud( v * 3.0, vec2( 3.0 ) );
    o = vec3( 0.5 + ( b - 0.48 ) * 0.03, 0.88, 0.5 + ( a - 0.48 ) * 0.5 );`,
  // Two quiet prints side by side.
  art: /* glsl */ `
    float two = step( 0.5, v.x ); vec2 q = vec2( fract( v.x * 2.0 ), v.y );
    vec2 e = min( q, 1.0 - q ); float paper = step( 0.13, e.x ) * step( 0.11, e.y );
    float n = ( cloud( q * 5.0, vec2( 99.0 ) ) - 0.48 ) * 0.05;
    float a = smoothstep( 0.004, 0.0, length( ( q - vec2( 0.56, 0.62 ) ) * vec2( 0.72, 1.0 ) ) - 0.13 + n );
    float hill = smoothstep( 0.004, 0.0, q.y - 0.40 - 0.09 * sin( q.x * 5.0 + 0.6 ) + n );
    float low = smoothstep( 0.004, 0.0, q.y - 0.26 - 0.06 * sin( q.x * 7.0 + 2.6 ) - n );
    vec3 one = mix( mix( mix( vec3( 0.86, 0.78, 0.66 ), vec3( 0.70, 0.38, 0.22 ), a ), vec3( 0.52, 0.52, 0.42 ), hill ), vec3( 0.20, 0.25, 0.24 ), low );
    float r = length( ( q - vec2( 0.47, 0.5 ) ) * vec2( 0.72, 1.0 ) ) + n * 0.5;
    float arc = step( q.y, 0.5 );
    vec3 b = mix( vec3( 0.88, 0.82, 0.72 ), vec3( 0.66, 0.44, 0.28 ), smoothstep( 0.004, 0.0, abs( r - 0.2 ) - 0.035 ) );
    b = mix( b, vec3( 0.25, 0.30, 0.30 ), smoothstep( 0.004, 0.0, r - 0.115 ) * ( 1.0 - arc ) );
    b = mix( b, vec3( 0.55, 0.52, 0.40 ), smoothstep( 0.004, 0.0, r - 0.115 ) * arc );
    o = mix( vec3( 0.93, 0.91, 0.86 ), mix( one, b, two ), paper );`,
} as const;
type Pattern = keyof typeof PATTERNS;
const PIXELS: Record<Pattern, [number, number]> = {
  wood: [1024, 1024],
  floor: [2048, 2048],
  cloth: [512, 512],
  paint: [256, 256],
  art: [1024, 700],
};

export function patterns(gl: THREE.WebGLRenderer, small: boolean) {
  const scene = new THREE.Scene();
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  sheet.frustumCulled = false;
  scene.add(sheet);
  const targets: THREE.WebGLRenderTarget[] = [];
  const draw = (name: Pattern) => {
    const [w, h] = PIXELS[name].map((v) => (small && v > 512 ? v / 2 : v)) as [number, number];
    const t = new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: Math.min(8, gl.capabilities.getMaxAnisotropy()),
    });
    const m = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', // prettier-ignore
      fragmentShader: `varying vec2 v; ${NOISE} void main() { vec3 o; ${PATTERNS[name]} gl_FragColor = vec4( o, 1.0 ); }`,
      depthTest: false,
    });
    sheet.material = m;
    gl.setRenderTarget(t);
    gl.render(scene, eye);
    gl.setRenderTarget(null);
    m.dispose();
    targets.push(t);
    return t.texture;
  };
  const out = Object.fromEntries(
    (Object.keys(PATTERNS) as Pattern[]).map((k) => [k, draw(k)]),
  ) as Record<Pattern, THREE.Texture>;
  sheet.geometry.dispose();
  return { ...out, close: () => targets.forEach((t) => t.dispose()) };
}
export type Patterns = ReturnType<typeof patterns>;

/** Pattern, metres it covers, roughness, how strong it shows and how deep it is. */
const KINDS: Record<Stuff, { p?: Pattern; over?: [number, number]; rough: number; deep: number }> =
  {
    // prettier-ignore
    floor: { p: 'floor', over: [2.4, 2.4], rough: 0.16, deep: 0.35 },
    paint: { p: 'paint', over: [0.8, 0.8], rough: 0.9, deep: 0.25 },
    smooth: { rough: 0.46, deep: 0 },
    wood: { p: 'wood', over: [1.5, 3], rough: 0.42, deep: 0.25 },
    cloth: { p: 'cloth', over: [0.12, 0.12], rough: 0.95, deep: 0.8 },
    metal: { rough: 0.32, deep: 0 },
    shade: { rough: 0.95, deep: 0 },
    art: { p: 'art', over: [1, 1], rough: 0.6, deep: 0 },
    leaf: { rough: 0.5, deep: 0 },
  };

export function surface(stuff: Stuff, t: Patterns, s: Shared): THREE.MeshStandardMaterial {
  const kind = KINDS[stuff];
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: kind.rough,
    metalness: stuff === 'metal' ? 1 : 0,
    side: ['cloth', 'leaf', 'shade'].includes(stuff) ? THREE.DoubleSide : THREE.FrontSide,
    shadowSide: THREE.DoubleSide,
  });
  m.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, {
      uDay: s.day, uSize: s.size, uGain: s.gain, uLitDay: s.litDay, uLitEve: s.litEve,
      uMirror: s.mirror, uMirrorAt: s.mirrorAt, uMirrorOn: s.mirrorOn,
      uPattern: { value: kind.p ? t[kind.p] : null },
    }); // prettier-ignore
    p.vertexShader = p.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 lit; attribute vec2 patternUv; varying vec3 vAt; centroid varying vec2 vLit; varying vec2 vPat; varying vec4 vMir; uniform mat4 uMirrorAt;`) // prettier-ignore
      .replace('#include <project_vertex>', `#include <project_vertex>
        vAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vLit = lit; vPat = patternUv; vMir = uMirrorAt * vec4( vAt, 1.0 );`); // prettier-ignore
    p.fragmentShader = p.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAt; centroid varying vec2 vLit; varying vec2 vPat; varying vec4 vMir;
        uniform float uDay, uMirrorOn; uniform vec2 uGain; uniform vec3 uSize; uniform sampler2D uLitDay, uLitEve, uMirror, uPattern;
        vec3 pat = vec3( 0.5 );`) // prettier-ignore
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${kind.p ? `pat = texture2D( uPattern, vPat / vec2( ${kind.over!.map((v) => v.toFixed(3)).join()} ) ).rgb;` : ''}
        ${stuff === 'art' ? 'diffuseColor.rgb = pow( pat, vec3( 2.2 ) );' : 'diffuseColor.rgb *= pow( pat.r * 2.0, 1.7 );'}`) // prettier-ignore
      // Sun that only brushes a soft thing would show the flat pieces it is drawn with.
      .replace('#include <lights_fragment_begin>', stuff !== 'cloth' ? '#include <lights_fragment_begin>' : THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= smoothstep( 0.12, 0.5, dot( geometryNormal, directLight.direction ) );')) // prettier-ignore
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${kind.p && stuff !== 'art' && stuff !== 'cloth' ? 'pat.g' : 'roughness'};`) // prettier-ignore
      .replace('#include <normal_fragment_maps>', kind.deep ? `
        {
          // The height of the pattern tips the light; far away it fades by itself.
          vec3 sx = dFdx( vViewPosition ), sy = dFdy( vViewPosition );
          vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
          float det = dot( sx, r1 );
          vec2 dh = vec2( dFdx( pat.b ), dFdy( pat.b ) ) * ${(kind.deep * 0.001).toFixed(6)};
          vec3 g = sign( det ) * ( dh.x * r1 + dh.y * r2 );
          normal = normalize( abs( det ) * normal + g );
        }` : '') // prettier-ignore
      .replace('#include <lights_fragment_maps>', /* glsl */ `
        vec3 lit = texture2D( uLitDay, vLit ).rgb * uGain.x * uDay + texture2D( uLitEve, vLit ).rgb * uGain.y * ( 1.0 - uDay );
        ${stuff === 'shade' ? 'lit += vec3( 1.7, 1.12, 0.6 ) * ( 1.0 - uDay );' : ''}
        irradiance += lit * PI;
        #ifdef USE_ENVMAP
          // The picture of the room was taken from its middle, so the line of sight is followed to the wall it meets.
          vec3 ray = reflect( - geometryViewDir, geometryNormal );
          ray = normalize( mix( ray, geometryNormal, pow4( material.roughness ) ) );
          ray = transformDirectionByInverseViewMatrix( ray, viewMatrix );
          vec3 far = max( ( uSize - vAt ) / ray, - vAt / ray );
          vec3 hit = vAt + ray * max( 0.0, min( min( far.x, far.y ), far.z ) ) - uSize * 0.5;
          vec3 seen = textureLod( envMap, envMapRotation * hit, roughnessToMip( material.roughness ) ).rgb;
          // Dark corners do not shine.
          seen *= smoothstep( 0.0, 0.22, dot( lit, vec3( 0.333 ) ) );
          ${stuff === 'floor' ? `vec2 q = vMir.xy / vMir.w;
          vec3 clear = textureLod( uMirror, q, 1.6 ).rgb * 0.5 + textureLod( uMirror, q, 2.8 ).rgb * 0.5;
          seen = mix( seen, clear, uMirrorOn );` : ''}
          radiance += seen;
        #endif`); // prettier-ignore
  };
  m.customProgramCacheKey = () => `walk-${stuff}`;
  return m;
}

/** The world outside the window: a sky, far hills and trees, and a lawn. No picture is loaded. */
export function outside(s: Shared) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uDay: s.day },
    vertexShader: 'varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', // prettier-ignore
    fragmentShader: /* glsl */ `varying vec3 v; uniform float uDay; ${NOISE}
      void main() {
        vec3 d = normalize( v ); float a = atan( d.z, d.x ) / 6.2832 + 0.5; float y = d.y;
        vec2 free = vec2( 4096.0 );
        vec3 sky = mix( vec3( 0.80, 0.90, 1.0 ), vec3( 0.32, 0.56, 0.95 ), smoothstep( 0.0, 0.7, y ) );
        float c = smoothstep( 0.5, 0.78, cloud( vec2( a * 24.0, y * 9.0 ), free ) );
        sky = mix( sky, vec3( 1.0 ), c * 0.75 );
        float hill = 0.035 + 0.03 * noise( vec2( a * 14.0, 1.0 ), free );
        vec3 col = mix( vec3( 0.52, 0.64, 0.70 ), sky, smoothstep( hill - 0.004, hill + 0.006, y ) );
        // Two rows of trees, the nearer one taller and darker.
        for ( int i = 0; i < 2; i ++ ) {
          float n = float( i );
          float crown = 0.0 + 0.10 * cloud( vec2( a * ( 60.0 - n * 26.0 ), 3.0 + n ), free ) + 0.10 * n * pow( noise( vec2( a * 22.0, 8.0 ), free ), 2.0 );
          float leaf = cloud( vec2( a * 420.0, y * 70.0 ) * ( 1.0 - 0.35 * n ), free );
          vec3 green = mix( vec3( 0.10, 0.17, 0.07 ), vec3( 0.36, 0.46, 0.17 ), leaf * 1.1 + y * 1.8 );
          green = mix( green, vec3( 0.55, 0.66, 0.66 ), 0.36 * ( 1.0 - n ) );
          col = mix( green, col, smoothstep( -0.007, 0.007, y - crown - ( leaf - 0.5 ) * 0.035 ) );
        }
        float near = -0.055 / min( y, -0.001 );
        vec3 lawn = mix( vec3( 0.20, 0.30, 0.09 ), vec3( 0.42, 0.52, 0.20 ), cloud( vec2( a * 300.0 / near, near * 40.0 ), free ) );
        col = mix( lawn, col, smoothstep( -0.022, -0.018, y ) );
        vec3 night = mix( vec3( 0.010, 0.014, 0.030 ), vec3( 0.020, 0.032, 0.075 ), smoothstep( -0.05, 0.5, y ) ) + col * 0.012;
        gl_FragColor = vec4( mix( night, col * 2.1, uDay ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
