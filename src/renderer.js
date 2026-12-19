import { CHUNK_SIZE } from './settings.js';
import { VERTEX_SIZE, buildChunkMesh, cubeVertices } from './mesher.js';
import { ATLAS_HEIGHT, ATLAS_WIDTH, buildAtlas } from './textures.js';
import { atmosphere } from './atmosphere.js';

/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Chunk} Chunk */
/** @typedef {import('./player.js').Player} Player */
/** @typedef {{ terrain: Chunk, opaque: WebGLBuffer|null, translucent: WebGLBuffer|null,
 * opaqueCount: number, translucentCount: number, depth: number }} RenderChunk */

const vertexSource = `
  attribute vec3 aPosition;
  attribute vec2 aUV;
  attribute float aShade;
  uniform vec3 uOffset, uRight, uUp, uForward;
  uniform vec2 uScale;
  uniform vec3 uSun;
  uniform vec2 uLighting;
  varying mediump vec2 vUV;
  varying mediump float vShade;
  varying mediump float vBlock;
  varying mediump vec2 vGround;
  void main() {
    vec3 offset = aPosition + uOffset;
    float depth = dot(offset, uForward);
    gl_Position = vec4(dot(offset, uRight) * uScale.x, dot(offset, uUp) * uScale.y,
      depth - 0.08, depth);
    vUV = aUV;
    // aShade packs light × 16 + face × 2 + shade, and light packs sky × 16 + block.
    float light = floor(aShade / 16.0 + 0.001);
    float rest = aShade - light * 16.0;
    float sky = floor(light / 16.0 + 0.001);
    float block = light - sky * 16.0;
    float side = floor(rest * 0.5);
    float shade = rest - side * 2.0;
    float facing = side < 2.0 ? uSun.x : (side < 4.0 ? uSun.y : uSun.z);
    facing *= mod(side, 2.0) < 1.0 ? 1.0 : -1.0;
    // Each level of light below 15 dims by a fifth. Sky light follows the time of day, and block light does not.
    vShade = shade * (uLighting.x + max(0.0, facing) * uLighting.y) * max(pow(0.8, 15.0 - sky), 0.04);
    vBlock = block > 0.5 ? shade * pow(0.8, 15.0 - block) : 0.0;
    vGround = offset.xz;
  }
`;

const fragmentSource = `
  precision mediump float;
  varying mediump vec2 vUV;
  varying mediump float vShade;
  varying mediump float vBlock;
  varying mediump vec2 vGround;
  uniform sampler2D uAtlas;
  uniform float uHurt;
  uniform bool uOutline;
  uniform vec2 uFog;
  uniform float uHeight;
  uniform bool uUnderwater;
  uniform vec3 uHorizon, uZenith, uTint;
  void main() {
    if (uOutline) {
      gl_FragColor = vec4(0.10, 0.13, 0.08, 1.0);
      return;
    }
    vec4 tile = texture2D(uAtlas, vUV);
    if (tile.a == 0.0) discard;
    vec3 light = vShade * uTint + vBlock * vec3(1.0, 0.84, 0.6);
    vec3 color = tile.rgb * min(light, vec3(1.15)) * mix(vec3(1.0), vec3(1.7, 0.55, 0.5), uHurt);
    vec3 sky = mix(uHorizon, uZenith, gl_FragCoord.y / uHeight);
    if (uUnderwater) sky = vec3(0.20, 0.43, 0.52);
    gl_FragColor = vec4(mix(color, sky, smoothstep(uFog.x, uFog.y, length(vGround))), tile.a);
  }
`;

const defaultLight = atmosphere(0.35);

/** @param {WebGLRenderingContext} gl @param {number} type @param {string} source */
function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL could not create a shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Shader failed.');
  return shader;
}

function buildOutline() {
  const vertices = [];
  for (let axis = 0; axis < 3; axis++) {
    for (let corner = 0; corner < 4; corner++) {
      const start = [-0.006, -0.006, -0.006];
      if (corner & 1) start[(axis + 1) % 3] += 1.012;
      if (corner & 2) start[(axis + 2) % 3] += 1.012;
      const end = [...start];
      end[axis] += 1.012;
      vertices.push(...start, 0, 0, 1, ...end, 0, 0, 1);
    }
  }
  return new Float32Array(vertices);
}

/**
 * Requests a WebGL 1 context, retrying without antialiasing and under the legacy name, which some
 * Firefox drivers accept when the first request is refused. Reports the browser's own reason.
 * @param {HTMLCanvasElement} canvas
 * @returns {WebGLRenderingContext}
 */
function createContext(canvas) {
  const reasons = new Set();
  /** @param {Event} event */
  const record = event => {
    const message = /** @type {WebGLContextEvent} */ (event).statusMessage;
    if (message) reasons.add(message);
  };
  canvas.addEventListener('webglcontextcreationerror', record);
  try {
    const attempts = /** @type {const} */ ([
      ['webgl', { alpha: true, antialias: true }],
      ['webgl', { alpha: true, antialias: false }],
      ['experimental-webgl', { alpha: true, antialias: false }],
    ]);
    for (const [name, options] of attempts) {
      const gl = /** @type {WebGLRenderingContext|null} */ (canvas.getContext(name, options));
      if (gl) return gl;
    }
  } finally {
    canvas.removeEventListener('webglcontextcreationerror', record);
  }
  const detail = [...reasons].join(' ');
  throw new Error('WebGL is unavailable.' + (detail ? ' Browser reports: ' + detail : ''));
}

export class Renderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const gl = createContext(canvas);
    this.gl = gl;
    this.canvas = canvas;
    const program = gl.createProgram();
    if (!program) throw new Error('WebGL could not create a program.');
    this.program = program;
    const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'WebGL linking failed.');
    gl.useProgram(program);
    this.attributes = ['aPosition', 'aUV', 'aShade'].map(name => gl.getAttribLocation(program, name));
    for (const location of this.attributes) gl.enableVertexAttribArray(location);
    this.uniforms = ['uOffset', 'uRight', 'uUp', 'uForward', 'uScale', 'uOutline', 'uFog', 'uHeight', 'uUnderwater',
      'uSun', 'uLighting', 'uHorizon', 'uZenith', 'uTint', 'uHurt']
      .map(name => gl.getUniformLocation(program, name));
    const atlas = gl.createTexture();
    this.atlas = atlas;
    this.outline = gl.createBuffer();
    this.crack = gl.createBuffer();
    this.crackStage = -1;
    this.creatures = gl.createBuffer();
    if (!atlas || !this.outline || !this.crack || !this.creatures) throw new Error('WebGL could not allocate terrain resources.');
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS_WIDTH, ATLAS_HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildAtlas());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, 'uAtlas'), 0);
    /** @type {Map<string, RenderChunk>} */
    this.chunks = new Map();
    this.triangles = 0;
    const outline = buildOutline();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.outline);
    gl.bufferData(gl.ARRAY_BUFFER, outline, gl.STATIC_DRAW);
    this.outlineCount = outline.length / VERTEX_SIZE;
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  dispose() {
    const { gl } = this;
    for (const mesh of this.chunks.values()) {
      gl.deleteBuffer(mesh.opaque);
      gl.deleteBuffer(mesh.translucent);
    }
    this.chunks.clear();
    gl.deleteBuffer(this.outline);
    gl.deleteBuffer(this.crack);
    gl.deleteBuffer(this.creatures);
    gl.deleteTexture(this.atlas);
    gl.useProgram(null);
    gl.deleteProgram(this.program);
  }

  /** @param {World} world */
  sync(world) {
    const { gl } = this;
    for (const [key, mesh] of this.chunks) {
      if (world.chunks.get(key) === mesh.terrain) continue;
      gl.deleteBuffer(mesh.opaque);
      gl.deleteBuffer(mesh.translucent);
      this.chunks.delete(key);
    }
    if (!world.dirtyMeshes.size) return;
    const dirty = [...world.dirtyMeshes].map(key => {
      const chunk = /** @type {Chunk} */ (world.chunks.get(key));
      const distance = (chunk.cx - world.centerX) ** 2 + (chunk.cz - world.centerZ) ** 2;
      // Build missing meshes before refreshing existing faces at the same distance.
      return { key, chunk, priority: distance * 2 + Number(this.chunks.has(key)) };
    }).sort((a, b) => a.priority - b.priority);
    for (const { key, chunk } of dirty.slice(0, world.settings.meshBudget)) {
      const { opaque, translucent } = buildChunkMesh(world, chunk);
      const mesh = this.chunks.get(key) ?? {
        terrain: chunk, opaque: null, translucent: null, opaqueCount: 0, translucentCount: 0, depth: 0,
      };
      mesh.opaque = this.upload(mesh.opaque, opaque);
      mesh.translucent = this.upload(mesh.translucent, translucent);
      mesh.opaqueCount = opaque.length / VERTEX_SIZE;
      mesh.translucentCount = translucent.length / VERTEX_SIZE;
      this.chunks.set(key, mesh);
      world.dirtyMeshes.delete(key);
    }
  }

  /** @param {WebGLBuffer|null} buffer @param {Float32Array} vertices */
  upload(buffer, vertices) {
    const { gl } = this;
    if (!vertices.length) {
      gl.deleteBuffer(buffer);
      return null;
    }
    const handle = buffer ?? gl.createBuffer();
    if (!handle) throw new Error('WebGL could not allocate a chunk buffer.');
    gl.bindBuffer(gl.ARRAY_BUFFER, handle);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    return handle;
  }

  /** @param {WebGLBuffer} buffer @param {number} mode @param {number} count */
  draw(buffer, mode, count) {
    const { gl, attributes } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(attributes[0], 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(attributes[1], 2, gl.FLOAT, false, 24, 12);
    gl.vertexAttribPointer(attributes[2], 1, gl.FLOAT, false, 24, 20);
    gl.drawArrays(mode, 0, count);
  }

  /** @param {Player} player @param {Vec3|null} selected @param {number} radius @param {boolean} underwater
   * @param {number} crackStage overlay stage on the selected block, or −1 for none
   * @param {{normal:Float32Array, hurt:Float32Array, items?:Float32Array}|null} creatures camera-relative triangles for
   * creatures, hurt creatures and dropped items */
  render(player, selected, radius, underwater, resolution = 1, fov = 72, light = defaultLight, crackStage = -1,
    creatures = null) {
    const { gl, canvas, uniforms } = this;
    const ratio = Math.min(window.devicePixelRatio || 1, 2) * resolution;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    if (underwater) gl.clearColor(0.20, 0.43, 0.52, 1);
    else gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const [offset, right, up, forward, scale, outline, fog, skyHeight, submerged, sun, lighting, horizon, zenith, tint,
      flash] = uniforms;
    gl.uniform1f(flash, 0);
    gl.uniform3fv(sun, light.sun);
    gl.uniform2f(lighting, light.ambient, light.direct);
    gl.uniform3fv(horizon, light.horizon);
    gl.uniform3fv(zenith, light.zenith);
    gl.uniform3fv(tint, light.tint);
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const pitch = Math.sin(player.pitch);
    const camera = player.eye;
    const direction = player.direction;
    const cosPitch = Math.cos(player.pitch);
    gl.uniform3f(right, cos, 0, sin);
    gl.uniform3f(up, -sin * pitch, cosPitch, cos * pitch);
    gl.uniform3fv(forward, direction);
    const focal = 1 / Math.tan(fov * Math.PI / 360);
    const horizontal = focal * height / width;
    gl.uniform2f(scale, horizontal, focal);
    const fogEnd = underwater ? 14 : radius * CHUNK_SIZE;
    gl.uniform2f(fog, fogEnd * (underwater ? 0.12 : 0.58), fogEnd);
    gl.uniform1f(skyHeight, height);
    gl.uniform1i(submerged, Number(underwater));
    gl.uniform1i(outline, 0);
    /** @type {RenderChunk[]} */
    const transparent = [];
    let vertices = 0;
    for (const mesh of this.chunks.values()) {
      const { cx, cz, topY } = mesh.terrain;
      const x = (cx + 0.5) * CHUNK_SIZE - camera[0];
      const z = (cz + 0.5) * CHUNK_SIZE - camera[2];
      const half = CHUNK_SIZE / 2;
      const nearX = Math.max(0, Math.abs(x) - half);
      const nearZ = Math.max(0, Math.abs(z) - half);
      if (nearX * nearX + nearZ * nearZ >= fogEnd * fogEnd) continue;
      const y = (topY + 1) / 2 - camera[1];
      const depth = x * direction[0] + y * direction[1] + z * direction[2];
      const depthExtent = half * (Math.abs(direction[0]) + Math.abs(direction[2])) +
        (topY + 1) / 2 * Math.abs(direction[1]);
      const side = x * cos + z * sin;
      const sideExtent = half * (Math.abs(cos) + Math.abs(sin));
      if (depth + depthExtent <= 0 || (Math.abs(side) - sideExtent) * horizontal > depth + depthExtent) continue;
      gl.uniform3f(offset, x - half, -camera[1], z - half);
      if (mesh.opaque) {
        this.draw(mesh.opaque, gl.TRIANGLES, mesh.opaqueCount);
        vertices += mesh.opaqueCount;
      }
      if (mesh.translucent) {
        mesh.depth = x * direction[0] + z * direction[2];
        transparent.push(mesh);
      }
    }
    if (creatures && this.creatures) {
      gl.uniform3f(offset, 0, 0, 0);
      // Hurt creatures flash red through a stronger red tint.
      for (const [mesh, hurt] of /** @type {[Float32Array, boolean][]} */ ([
        [creatures.normal, false], [creatures.items ?? new Float32Array(), false], [creatures.hurt, true],
      ])) {
        const count = mesh.length / VERTEX_SIZE;
        if (!count) continue;
        if (hurt) gl.uniform1f(flash, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.creatures);
        gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.DYNAMIC_DRAW);
        this.draw(this.creatures, gl.TRIANGLES, count);
        vertices += count;
        if (hurt) gl.uniform1f(flash, 0);
      }
    }
    transparent.sort(farthestFirst);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    if (underwater) gl.disable(gl.CULL_FACE);
    for (const { terrain, translucent, translucentCount } of transparent) {
      gl.uniform3f(offset, terrain.cx * CHUNK_SIZE - camera[0], -camera[1], terrain.cz * CHUNK_SIZE - camera[2]);
      if (translucent) this.draw(translucent, gl.TRIANGLES, translucentCount);
      vertices += translucentCount;
    }
    if (underwater) gl.enable(gl.CULL_FACE);
    if (selected && crackStage >= 0 && this.crack) {
      if (crackStage !== this.crackStage) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.crack);
        gl.bufferData(gl.ARRAY_BUFFER, cubeVertices('crack' + crackStage), gl.DYNAMIC_DRAW);
        this.crackStage = crackStage;
      }
      gl.uniform3f(offset, selected[0] - camera[0], selected[1] - camera[1], selected[2] - camera[2]);
      this.draw(this.crack, gl.TRIANGLES, 36);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (selected && this.outline) {
      gl.uniform3f(offset, selected[0] - camera[0], selected[1] - camera[1], selected[2] - camera[2]);
      gl.uniform1i(outline, 1);
      this.draw(this.outline, gl.LINES, this.outlineCount);
    }
    this.triangles = vertices / 3;
  }
}

/** @param {{depth:number}} a @param {{depth:number}} b */
function farthestFirst(a, b) {
  return b.depth - a.depth;
}

